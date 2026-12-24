/**
 * media-lens.ts — framework-free media evidence core (dsh-media-lens).
 * Reads bounded evidence from local images, video and audio: header/ffprobe metadata,
 * sampled frames, injected describe/transcribe callbacks, and capped provider failover.
 * Every failed step stays visible in attempts/failures; no description or transcript
 * is invented without an injected callback. Node builtins only so Node type stripping
 * can import this file directly in tests.
 */
import { execFile } from "node:child_process";
import { open, realpath, stat } from "node:fs/promises";
import { extname, isAbsolute, relative, resolve, sep } from "node:path";
export type MediaKind = "image" | "video" | "audio";
export type MediaTask = "vision" | "audio";
export type ImageMime = "image/png" | "image/jpeg" | "image/gif" | "image/webp";
export const MEDIA_LIMITS = {
  imageBytes: 20 * 1024 * 1024, videoBytes: 512 * 1024 * 1024, audioBytes: 128 * 1024 * 1024,
  headerBytes: 256 * 1024, probeBytes: 1024 * 1024, frameBytes: 1_500_000,
  maxVideoFrames: 12, videoFrames: 6, processTimeoutMs: 15_000, detectionTimeoutMs: 5_000,
  providerTimeoutMs: 60_000, providerAttempts: 3,
} as const;
export type MediaErrorCode =
  | "invalid_path" | "outside_allowed_roots" | "symlink_escape" | "file_not_found" | "path_unreadable" | "not_a_file"
  | "unsupported_extension" | "file_too_large" | "aborted" | "timeout" | "metadata_unavailable"
  | "ffprobe_missing" | "ffmpeg_missing" | "ffprobe_failed" | "ffmpeg_failed" | "probe_failed" | "no_transcriber";
export type EvidenceStage = "metadata" | "frame" | "describe" | "describe_frames" | "transcribe" | "timeline" | "regions";
export type EvidenceAttempt = { stage: EvidenceStage; tool?: string; ok: boolean; code?: string; message?: string; timestampSeconds?: number; providerId?: string };
export type EvidenceFailure = { stage: EvidenceStage; code: string; message: string; timestampSeconds?: number; providerId?: string };
export class MediaLensError extends Error {
  code: MediaErrorCode; attempts?: EvidenceAttempt[];
  constructor(code: MediaErrorCode, message: string, details?: { attempts?: EvidenceAttempt[] }) {
    super(message); this.name = "MediaLensError"; this.code = code; if (details?.attempts) this.attempts = details.attempts;
  }
}
export type ProcessSpec = { command: string; args: string[]; timeoutMs: number; maxOutputBytes: number; signal?: AbortSignal; cwd?: string };
export type ProcessResult = { ok: boolean; exitCode: number | null; stdout: Uint8Array | string; stderr: Uint8Array | string; timedOut?: boolean; aborted?: boolean; errorCode?: string; error?: string };
export type ProcessRunner = (spec: ProcessSpec) => Promise<ProcessResult>;
/** Default runner: direct argv execution, no shell, hard timeout, bounded buffers. */
export const nodeProcessRunner: ProcessRunner = (spec) => new Promise((resolvePromise) => {
  let done = false, timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutMs = clampInt(spec.timeoutMs, MEDIA_LIMITS.processTimeoutMs, 10, 300_000);
  const maxBuffer = clampInt(spec.maxOutputBytes, 1024 * 1024, 1024, 64 * 1024 * 1024);
  const finish = (result: ProcessResult) => { if (done) return; done = true; if (timer) clearTimeout(timer); resolvePromise(result); };
  let child: ReturnType<typeof execFile> | undefined;
  try {
    child = execFile(spec.command, spec.args, { cwd: spec.cwd, windowsHide: true, shell: false, encoding: "buffer", maxBuffer, killSignal: "SIGKILL", signal: spec.signal }, (error, stdout, stderr) => {
      const err = error as (Error & { code?: string | number | null; killed?: boolean; signal?: NodeJS.Signals | null }) | null;
      const out = stdout ?? Buffer.alloc(0), errOut = stderr ?? Buffer.alloc(0);
      if (!err) { finish({ ok: true, exitCode: 0, stdout: out, stderr: errOut }); return; }
      const aborted = Boolean(spec.signal?.aborted);
      finish({ ok: false, exitCode: typeof err.code === "number" ? err.code : null, stdout: out, stderr: errOut, timedOut: timedOut && !aborted, aborted, errorCode: typeof err.code === "string" ? err.code : undefined, error: errorMessage(err, 500) });
    });
    timer = setTimeout(() => { timedOut = true; try { child?.kill("SIGKILL"); } catch { /* process already exited */ } }, timeoutMs);
  } catch (error) {
    finish({ ok: false, exitCode: null, stdout: Buffer.alloc(0), stderr: Buffer.alloc(0), errorCode: errnoCode(error), error: errorMessage(error, 500) });
  }
});
function errnoCode(error: unknown): string | undefined {
  const code = error && typeof error === "object" ? (error as { code?: unknown }).code : undefined;
  return typeof code === "string" ? code : undefined;
}
function errorMessage(error: unknown, max = 300): string {
  const raw = error instanceof Error ? error.message : typeof error === "string" ? error : "unknown error";
  return raw.replace(/\s+/g, " ").trim().slice(0, max);
}
function bytesOf(value: unknown): Buffer {
  if (Buffer.isBuffer(value)) return value;
  if (typeof value === "string") return Buffer.from(value, "utf8");
  return value instanceof Uint8Array ? Buffer.from(value) : Buffer.alloc(0);
}
function textOf(value: unknown, max = 1000): string { return bytesOf(value).toString("utf8").trim().slice(0, max); }
function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.floor(n))) : fallback;
}
function ensureNotAborted(signal?: AbortSignal): void { if (signal?.aborted) throw new MediaLensError("aborted", "Media operation was aborted."); }
function finiteNumber(value: unknown): number | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}
export type ImageHeaderInfo = { mime: ImageMime; width: number; height: number; format: "png" | "jpeg" | "gif" | "webp" };
/** Pure header sniffing for png/jpeg/gif/webp. Returns null when no dimensions are present. */
export function sniffImageHeader(input: Uint8Array): ImageHeaderInfo | null {
  const b = Buffer.isBuffer(input) ? input : Buffer.from(input);
  if (b.length >= 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a && b.readUInt32BE(12) === 0x49484452) {
    const width = b.readUInt32BE(16), height = b.readUInt32BE(20);
    if (width > 0 && height > 0) return { mime: "image/png", width, height, format: "png" };
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 3 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      while (i < b.length && b[i] === 0xff) i++;
      if (i >= b.length) break;
      const marker = b[i++];
      if (marker === 0xd9 || marker === 0xda) break;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
      if (i + 2 > b.length) break;
      const length = b.readUInt16BE(i);
      if (length < 2) break;
      const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (isSof) {
        if (i + 7 > b.length) break;
        const height = b.readUInt16BE(i + 3), width = b.readUInt16BE(i + 5);
        if (width > 0 && height > 0) return { mime: "image/jpeg", width, height, format: "jpeg" };
      }
      i += length;
    }
  }
  if (b.length >= 10 && (b.toString("ascii", 0, 6) === "GIF87a" || b.toString("ascii", 0, 6) === "GIF89a")) {
    const width = b.readUInt16LE(6), height = b.readUInt16LE(8);
    if (width > 0 && height > 0) return { mime: "image/gif", width, height, format: "gif" };
  }
  if (b.length >= 16 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") {
    const chunk = b.toString("ascii", 12, 16);
    if (chunk === "VP8X" && b.length >= 30) return { mime: "image/webp", width: 1 + b[24] + (b[25] << 8) + (b[26] << 16), height: 1 + b[27] + (b[28] << 8) + (b[29] << 16), format: "webp" };
    if (chunk === "VP8L" && b.length >= 25 && b[20] === 0x2f) { const bits = b.readUInt32LE(21); return { mime: "image/webp", width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1, format: "webp" }; }
    if (chunk === "VP8 " && b.length >= 30 && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) {
      const width = b.readUInt16LE(26) & 0x3fff, height = b.readUInt16LE(28) & 0x3fff;
      if (width > 0 && height > 0) return { mime: "image/webp", width, height, format: "webp" };
    }
  }
  return null;
}
const EXTENSION_MEDIA: Record<string, { kind: MediaKind; mime: string }> = {
  ".png": { kind: "image", mime: "image/png" }, ".jpg": { kind: "image", mime: "image/jpeg" }, ".jpeg": { kind: "image", mime: "image/jpeg" },
  ".gif": { kind: "image", mime: "image/gif" }, ".webp": { kind: "image", mime: "image/webp" },
  ".mp4": { kind: "video", mime: "video/mp4" }, ".m4v": { kind: "video", mime: "video/mp4" }, ".mov": { kind: "video", mime: "video/quicktime" },
  ".webm": { kind: "video", mime: "video/webm" }, ".mkv": { kind: "video", mime: "video/x-matroska" }, ".avi": { kind: "video", mime: "video/x-msvideo" },
  ".mp3": { kind: "audio", mime: "audio/mpeg" }, ".wav": { kind: "audio", mime: "audio/wav" }, ".m4a": { kind: "audio", mime: "audio/mp4" },
  ".aac": { kind: "audio", mime: "audio/aac" }, ".flac": { kind: "audio", mime: "audio/flac" }, ".ogg": { kind: "audio", mime: "audio/ogg" },
  ".opus": { kind: "audio", mime: "audio/opus" }, ".wma": { kind: "audio", mime: "audio/x-ms-wma" }, ".aif": { kind: "audio", mime: "audio/aiff" }, ".aiff": { kind: "audio", mime: "audio/aiff" },
};
function defaultLimit(kind: MediaKind): number { return kind === "image" ? MEDIA_LIMITS.imageBytes : kind === "video" ? MEDIA_LIMITS.videoBytes : MEDIA_LIMITS.audioBytes; }
function isInsideRoot(root: string, candidate: string): boolean { const rel = relative(root, candidate); return rel === "" || (rel !== ".." && !rel.startsWith(".." + sep) && !isAbsolute(rel)); }
export type PreparedMediaFile = { path: string; kind: MediaKind; mime: string; bytes: number };
/** Resolve, scope-check and size-check a local media path without reading the whole file. */
export async function prepareMediaFile(requestedPath: string, expectedKind: MediaKind, options: { allowedRoots?: string[]; maxBytes?: number; signal?: AbortSignal } = {}): Promise<PreparedMediaFile> {
  ensureNotAborted(options.signal);
  if (typeof requestedPath !== "string" || !requestedPath.trim()) throw new MediaLensError("invalid_path", "A non-empty media path is required.");
  const lexical = resolve(requestedPath);
  let roots: string[] | null = null;
  if (Array.isArray(options.allowedRoots)) {
    roots = options.allowedRoots.filter((root) => typeof root === "string" && root.trim()).map((root) => resolve(root));
    if (!roots.some((root) => isInsideRoot(root, lexical))) throw new MediaLensError("outside_allowed_roots", "Path is outside the allowed roots: " + requestedPath);
  }
  let canonical: string;
  try { canonical = await realpath(lexical); } catch (error) {
    if (errnoCode(error) === "ENOENT") throw new MediaLensError("file_not_found", "Media file does not exist: " + requestedPath);
    throw new MediaLensError("path_unreadable", "Could not resolve media path: " + requestedPath + " (" + errorMessage(error) + ")");
  }
  ensureNotAborted(options.signal);
  if (roots) {
    const canonicalRoots = await Promise.all(roots.map(async (root) => { try { return await realpath(root); } catch { return root; } }));
    if (!canonicalRoots.some((root) => isInsideRoot(root, canonical))) throw new MediaLensError("symlink_escape", "Media path resolves outside the allowed roots: " + requestedPath);
  }
  let info: Awaited<ReturnType<typeof stat>>;
  try { info = await stat(canonical); } catch (error) { throw new MediaLensError("file_not_found", "Media file is not readable: " + requestedPath + " (" + errorMessage(error) + ")"); }
  if (!info.isFile()) throw new MediaLensError("not_a_file", "Media path is not a regular file: " + requestedPath);
  const ext = extname(canonical).toLowerCase(), media = EXTENSION_MEDIA[ext];
  if (!media) throw new MediaLensError("unsupported_extension", "Unsupported media extension: " + (ext || "(none)") + ".");
  if (media.kind !== expectedKind) throw new MediaLensError("unsupported_extension", "Expected " + expectedKind + " media, got " + ext + ".");
  const limit = options.maxBytes !== undefined ? clampInt(options.maxBytes, defaultLimit(expectedKind), 1, Number.MAX_SAFE_INTEGER) : defaultLimit(expectedKind);
  if (info.size > limit) throw new MediaLensError("file_too_large", "File is " + info.size + " bytes; the " + expectedKind + " limit is " + limit + " bytes.");
  return { path: canonical, kind: media.kind, mime: media.mime, bytes: info.size };
}
async function readPrefix(filePath: string, length: number): Promise<Buffer> {
  const handle = await open(filePath, "r");
  try { const buffer = Buffer.alloc(length); const { bytesRead } = await handle.read(buffer, 0, length, 0); return buffer.subarray(0, bytesRead); } finally { await handle.close(); }
}
export type MediaToolStatus = { available: boolean; command: string; version?: string; code: "ok" | "missing" | "timeout" | "aborted" | "failed"; error?: string };
export type MediaToolOptions = { runner?: ProcessRunner; ffmpegPath?: string; ffprobePath?: string; timeoutMs?: number; signal?: AbortSignal };
export type MediaToolAvailability = { ffmpeg: MediaToolStatus; ffprobe: MediaToolStatus };
function isMissingResult(result: ProcessResult): boolean {
  return result.errorCode === "ENOENT" || /\bENOENT\b/.test(textOf(result.stderr, 500) + " " + (result.error || ""));
}
async function checkTool(label: "ffmpeg" | "ffprobe", command: string, runner: ProcessRunner, timeoutMs: number, signal?: AbortSignal): Promise<MediaToolStatus> {
  ensureNotAborted(signal);
  let result: ProcessResult;
  try { result = await runner({ command, args: ["-version"], timeoutMs, maxOutputBytes: 64 * 1024, signal }); } catch (error) {
    if (signal?.aborted) throw new MediaLensError("aborted", "Media tool detection was aborted.");
    if (errnoCode(error) === "ENOENT") return { available: false, command, code: "missing", error: label + " not found: " + command };
    return { available: false, command, code: "failed", error: label + " check failed: " + errorMessage(error) };
  }
  if (result.ok) {
    const first = textOf(result.stdout, 500).split(/\r?\n/)[0] || "";
    return first ? { available: true, command, version: first.slice(0, 200), code: "ok" } : { available: true, command, code: "ok" };
  }
  if (result.aborted || signal?.aborted) { ensureNotAborted(signal); return { available: false, command, code: "aborted", error: label + " check was aborted." }; }
  if (result.timedOut) return { available: false, command, code: "timeout", error: label + " did not answer within " + timeoutMs + "ms." };
  if (isMissingResult(result)) return { available: false, command, code: "missing", error: label + " not found: " + command };
  return { available: false, command, code: "failed", error: label + " check failed: " + (textOf(result.stderr, 250) || result.error || "exit code " + result.exitCode) };
}
/** Detect ffmpeg and ffprobe by running each with -version through the injected runner. */
export async function detectMediaTools(options: MediaToolOptions = {}): Promise<MediaToolAvailability> {
  const runner = options.runner ?? nodeProcessRunner;
  const timeoutMs = clampInt(options.timeoutMs, MEDIA_LIMITS.detectionTimeoutMs, 10, 60_000);
  ensureNotAborted(options.signal);
  const [ffmpeg, ffprobe] = await Promise.all([
    checkTool("ffmpeg", options.ffmpegPath || "ffmpeg", runner, timeoutMs, options.signal),
    checkTool("ffprobe", options.ffprobePath || "ffprobe", runner, timeoutMs, options.signal),
  ]);
  return { ffmpeg, ffprobe };
}
function requireTool(status: MediaToolStatus, label: "ffmpeg" | "ffprobe"): void {
  if (status.available) return;
  if (status.code === "aborted") throw new MediaLensError("aborted", label + " check was aborted.");
  if (status.code === "missing") throw new MediaLensError(label === "ffmpeg" ? "ffmpeg_missing" : "ffprobe_missing", label + " is not available: " + (status.error || status.command) + ".");
  throw new MediaLensError(label === "ffmpeg" ? "ffmpeg_failed" : "ffprobe_failed", status.error || label + " is unavailable.");
}
export type MediaStreamInfo = { index: number; codecType: string; codecName?: string; width?: number; height?: number; durationSeconds?: number; frameRate?: number; channels?: number; sampleRate?: number; bitRate?: number };
export type MediaMetadata = { durationSeconds: number | null; formatName?: string; bitRate?: number; sizeBytes?: number; streams: MediaStreamInfo[] };
function parseFrameRate(value: unknown): number | undefined {
  if (typeof value === "string" && value.includes("/")) {
    const parts = value.split("/"), num = Number(parts[0]), den = Number(parts[1]);
    if (Number.isFinite(num) && Number.isFinite(den) && den !== 0) { const rate = num / den; return rate > 0 ? Math.round(rate * 1000) / 1000 : undefined; }
  }
  const rate = finiteNumber(value); return rate !== undefined && rate > 0 ? rate : undefined;
}
/** Parse ffprobe -print_format json -show_format -show_streams output into normalized facts. */
export function parseFfprobeJson(raw: unknown): MediaMetadata {
  let data: unknown = raw;
  if (typeof raw === "string" || raw instanceof Uint8Array) {
    try { data = JSON.parse(bytesOf(raw).toString("utf8")); } catch { throw new MediaLensError("probe_failed", "ffprobe returned invalid JSON."); }
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new MediaLensError("probe_failed", "ffprobe returned an unexpected payload.");
  const payload = data as { streams?: unknown; format?: unknown };
  if (!Array.isArray(payload.streams)) throw new MediaLensError("probe_failed", "ffprobe payload has no streams array.");
  const streams: MediaStreamInfo[] = [];
  for (let i = 0; i < payload.streams.length; i++) {
    const entry = payload.streams[i];
    if (!entry || typeof entry !== "object") continue;
    const s = entry as Record<string, unknown>, rawIndex = finiteNumber(s.index);
    const stream: MediaStreamInfo = { index: rawIndex !== undefined ? Math.trunc(rawIndex) : i, codecType: typeof s.codec_type === "string" && s.codec_type ? s.codec_type : "unknown" };
    if (typeof s.codec_name === "string" && s.codec_name) stream.codecName = s.codec_name.slice(0, 80);
    const width = finiteNumber(s.width), height = finiteNumber(s.height), duration = finiteNumber(s.duration);
    if (width !== undefined && width > 0) stream.width = Math.trunc(width);
    if (height !== undefined && height > 0) stream.height = Math.trunc(height);
    if (duration !== undefined && duration >= 0) stream.durationSeconds = duration;
    const frameRate = parseFrameRate(s.avg_frame_rate) ?? parseFrameRate(s.r_frame_rate);
    if (frameRate !== undefined) stream.frameRate = frameRate;
    const channels = finiteNumber(s.channels), sampleRate = finiteNumber(s.sample_rate), bitRate = finiteNumber(s.bit_rate);
    if (channels !== undefined && channels > 0) stream.channels = Math.trunc(channels);
    if (sampleRate !== undefined && sampleRate > 0) stream.sampleRate = Math.trunc(sampleRate);
    if (bitRate !== undefined && bitRate > 0) stream.bitRate = Math.trunc(bitRate);
    streams.push(stream);
  }
  const format = payload.format && typeof payload.format === "object" && !Array.isArray(payload.format) ? payload.format as Record<string, unknown> : {};
  const formatDuration = finiteNumber(format.duration);
  let durationSeconds: number | null = formatDuration !== undefined && formatDuration > 0 ? formatDuration : null;
  if (durationSeconds === null) { const streamDuration = streams.map((s) => s.durationSeconds).find((d) => d !== undefined && d > 0); if (streamDuration !== undefined) durationSeconds = streamDuration; }
  const metadata: MediaMetadata = { durationSeconds, streams };
  if (typeof format.format_name === "string" && format.format_name) metadata.formatName = format.format_name.slice(0, 120);
  const bitRate = finiteNumber(format.bit_rate), size = finiteNumber(format.size);
  if (bitRate !== undefined && bitRate > 0) metadata.bitRate = Math.trunc(bitRate);
  if (size !== undefined && size > 0) metadata.sizeBytes = Math.trunc(size);
  return metadata;
}
function processFailure(result: ProcessResult, tool: "ffmpeg" | "ffprobe"): { code: string; message: string } {
  if (result.aborted) return { code: "aborted", message: tool + " was aborted." };
  if (result.timedOut) return { code: "timeout", message: tool + " timed out." };
  if (isMissingResult(result)) return { code: tool + "_missing", message: tool + " executable was not found." };
  if (result.errorCode === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") return { code: "output_limit", message: tool + " output exceeded the buffer limit." };
  const detail = textOf(result.stderr, 300) || result.error || (result.exitCode !== null ? "exit code " + result.exitCode : "unknown failure");
  return { code: tool + "_failed", message: (tool + " failed: " + detail).slice(0, 400) };
}
async function probeMedia(path: string, command: string, runner: ProcessRunner, timeoutMs: number, signal: AbortSignal | undefined, attempts: EvidenceAttempt[]): Promise<MediaMetadata> {
  ensureNotAborted(signal);
  let result: ProcessResult;
  try { result = await runner({ command, args: ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", path], timeoutMs, maxOutputBytes: MEDIA_LIMITS.probeBytes, signal }); } catch (error) {
    if (signal?.aborted) throw new MediaLensError("aborted", "ffprobe was aborted.", { attempts });
    const code = errnoCode(error) === "ENOENT" ? "ffprobe_missing" : "ffprobe_failed", message = "ffprobe failed to start: " + errorMessage(error);
    attempts.push({ stage: "metadata", tool: "ffprobe", ok: false, code, message });
    throw new MediaLensError(code === "ffprobe_missing" ? "ffprobe_missing" : "ffprobe_failed", message, { attempts });
  }
  if (!result.ok) {
    if (result.aborted || signal?.aborted) throw new MediaLensError("aborted", "ffprobe was aborted.", { attempts });
    const failure = processFailure(result, "ffprobe");
    attempts.push({ stage: "metadata", tool: "ffprobe", ok: false, code: failure.code, message: failure.message });
    const code: MediaErrorCode = failure.code === "timeout" ? "timeout" : failure.code === "ffprobe_missing" ? "ffprobe_missing" : "probe_failed";
    throw new MediaLensError(code, "ffprobe could not read " + path + ": " + failure.message, { attempts });
  }
  try {
    const metadata = parseFfprobeJson(result.stdout);
    attempts.push({ stage: "metadata", tool: "ffprobe", ok: true });
    return metadata;
  } catch (error) {
    const message = errorMessage(error, 300);
    attempts.push({ stage: "metadata", tool: "ffprobe", ok: false, code: "probe_failed", message });
    throw new MediaLensError("probe_failed", "ffprobe returned unusable metadata for " + path + ": " + message, { attempts });
  }
}
export type FrameRegion = { frameIndex?: number; timestampSeconds?: number; label?: string; description?: string; box?: number[] };
export type FrameDescriptionItem = { index?: number; timestampSeconds?: number; description?: string; text?: string; regions?: FrameRegion[] };
export type DescriptionResult = string | { text?: string; description?: string; summary?: string; frames?: FrameDescriptionItem[] };
export type ImageDescribeInput = { path: string; mime: string; width: number; height: number; bytes: number; signal?: AbortSignal };
export type ImageEvidenceOptions = { allowedRoots?: string[]; maxBytes?: number; signal?: AbortSignal; runner?: ProcessRunner; ffprobePath?: string; timeoutMs?: number; describe?: (input: ImageDescribeInput) => Promise<DescriptionResult> | DescriptionResult };
export type ImageEvidence = { kind: "image"; path: string; mime: string; width: number; height: number; bytes: number; description?: string; notes?: string[]; attempts: EvidenceAttempt[]; failures: EvidenceFailure[] };
type StageProblem = { code: string; message: string };
function descriptionText(value: unknown): string {
  if (typeof value === "string") return value.trim().slice(0, 4000);
  if (!value || typeof value !== "object" || Array.isArray(value)) return "";
  const obj = value as Record<string, unknown>;
  for (const key of ["text", "description", "summary"]) { const raw = obj[key]; if (typeof raw === "string" && raw.trim()) return raw.trim().slice(0, 4000); }
  return "";
}
async function runInjected<T>(attempts: EvidenceAttempt[], failures: EvidenceFailure[], stage: EvidenceStage, signal: AbortSignal | undefined, call: () => Promise<T> | T, check?: (value: T) => StageProblem | undefined): Promise<T | undefined> {
  try {
    const value = await call();
    ensureNotAborted(signal);
    const problem = check ? check(value) : undefined;
    if (problem) {
      attempts.push({ stage, providerId: "injected", ok: false, code: problem.code, message: problem.message });
      failures.push({ stage, providerId: "injected", code: problem.code, message: problem.message });
      return undefined;
    }
    attempts.push({ stage, providerId: "injected", ok: true });
    return value;
  } catch (error) {
    if (signal?.aborted) throw new MediaLensError("aborted", "Media " + stage + " was aborted.", { attempts });
    const classification = classifyProviderFailure(error), message = errorMessage(error, 300);
    attempts.push({ stage, providerId: "injected", ok: false, code: classification, message });
    failures.push({ stage, providerId: "injected", code: classification, message });
    return undefined;
  }
}
async function probeImageDimensions(path: string, runner: ProcessRunner, ffprobePath: string, timeoutMs: number, signal: AbortSignal | undefined, attempts: EvidenceAttempt[]): Promise<{ width: number; height: number } | null> {
  try {
    const status = await checkTool("ffprobe", ffprobePath, runner, Math.min(timeoutMs, MEDIA_LIMITS.detectionTimeoutMs), signal);
    if (!status.available) { attempts.push({ stage: "metadata", tool: "ffprobe", ok: false, code: status.code, message: status.error || "ffprobe is unavailable." }); return null; }
    let result: ProcessResult;
    try { result = await runner({ command: status.command, args: ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "json", path], timeoutMs, maxOutputBytes: 128 * 1024, signal }); } catch (error) {
      attempts.push({ stage: "metadata", tool: "ffprobe", ok: false, code: "probe_failed", message: errorMessage(error) });
      return null;
    }
    if (!result.ok) {
      if (result.aborted || signal?.aborted) throw new MediaLensError("aborted", "Image probing was aborted.", { attempts });
      const failure = processFailure(result, "ffprobe");
      attempts.push({ stage: "metadata", tool: "ffprobe", ok: false, code: failure.code, message: failure.message });
      return null;
    }
    try {
      const data = JSON.parse(bytesOf(result.stdout).toString("utf8")) as { streams?: Array<{ width?: unknown; height?: unknown }> };
      const stream = Array.isArray(data.streams) ? data.streams[0] : undefined, width = finiteNumber(stream?.width), height = finiteNumber(stream?.height);
      if (width !== undefined && height !== undefined && width > 0 && height > 0) { attempts.push({ stage: "metadata", tool: "ffprobe", ok: true }); return { width: Math.trunc(width), height: Math.trunc(height) }; }
      attempts.push({ stage: "metadata", tool: "ffprobe", ok: false, code: "no_dimensions", message: "ffprobe returned no image dimensions." });
    } catch { attempts.push({ stage: "metadata", tool: "ffprobe", ok: false, code: "invalid_json", message: "ffprobe returned invalid JSON." }); }
    return null;
  } catch (error) {
    if (error instanceof MediaLensError && error.code === "aborted") throw new MediaLensError("aborted", "Image probing was aborted.", { attempts });
    attempts.push({ stage: "metadata", tool: "ffprobe", ok: false, code: "tool_detection_failed", message: errorMessage(error) });
    return null;
  }
}
/** Read image metadata from headers, falling back to ffprobe, and optionally call the injected vision describer. */
export async function readImageEvidence(imagePath: string, options: ImageEvidenceOptions = {}): Promise<ImageEvidence> {
  const file = await prepareMediaFile(imagePath, "image", { allowedRoots: options.allowedRoots, maxBytes: options.maxBytes, signal: options.signal });
  const attempts: EvidenceAttempt[] = [], failures: EvidenceFailure[] = [];
  const runner = options.runner ?? nodeProcessRunner, timeoutMs = clampInt(options.timeoutMs, MEDIA_LIMITS.processTimeoutMs, 10, 300_000);
  let header: ImageHeaderInfo | null = null;
  try { header = sniffImageHeader(await readPrefix(file.path, MEDIA_LIMITS.headerBytes)); } catch { header = null; }
  let width: number | undefined, height: number | undefined;
  if (header) { width = header.width; height = header.height; attempts.push({ stage: "metadata", tool: "header", ok: true }); } else {
    attempts.push({ stage: "metadata", tool: "header", ok: false, code: "unrecognized_header", message: "Image header did not contain readable dimensions." });
    const probed = await probeImageDimensions(file.path, runner, options.ffprobePath || "ffprobe", timeoutMs, options.signal, attempts);
    if (probed) { width = probed.width; height = probed.height; }
  }
  if (width === undefined || height === undefined) throw new MediaLensError("metadata_unavailable", "Could not determine image dimensions for " + file.path + ".", { attempts });
  let description: string | undefined;
  ensureNotAborted(options.signal);
  const describe = options.describe;
  if (describe) {
    const value = await runInjected(attempts, failures, "describe", options.signal, () => describe({ path: file.path, mime: file.mime, width, height, bytes: file.bytes, signal: options.signal }), (v) => descriptionText(v) ? undefined : { code: "empty_description", message: "Vision describe callback returned no description text." });
    const text = value === undefined ? "" : descriptionText(value);
    if (text) description = text;
  } else {
    failures.push({ stage: "describe", code: "no_vision_provider", message: "No vision describe callback configured; no visual description was generated." });
  }
  const evidence: ImageEvidence = { kind: "image", path: file.path, mime: file.mime, width, height, bytes: file.bytes, attempts, failures };
  if (description !== undefined) evidence.description = description;
  return evidence;
}
export type TimelineSegment = { startSeconds: number; endSeconds: number; label?: string; summary?: string };
export type TimelineEvidence = { durationSeconds: number; sampledAtSeconds: number[]; summary?: string; segments?: TimelineSegment[] };
export type FrameEvidence = { index: number; timestampSeconds: number; mime: string; bytes: number; width?: number; height?: number; dataBase64?: string; description?: string };
export type FrameDescription = { frameIndex: number; timestampSeconds: number; description?: string; regions?: FrameRegion[] };
export type DescribeFramesInput = { path: string; mime: string; durationSeconds: number; frames: Array<{ index: number; timestampSeconds: number; mime: string; bytes: number; width?: number; height?: number; data: Uint8Array }>; signal?: AbortSignal };
export type VideoSummaryContext = { path: string; durationSeconds: number; metadata: MediaMetadata; frames: Array<{ index: number; timestampSeconds: number; description?: string }>; regions: FrameRegion[] };
export type TimelineSummary = { summary?: string; segments?: TimelineSegment[] };
export type VideoEvidenceOptions = { allowedRoots?: string[]; maxBytes?: number; signal?: AbortSignal; runner?: ProcessRunner; ffmpegPath?: string; ffprobePath?: string; timeoutMs?: number; detectionTimeoutMs?: number; maxFrames?: number; frameTimestampsSeconds?: number[]; maxFrameBytes?: number; includeFrameData?: boolean; describeFrames?: (input: DescribeFramesInput) => Promise<DescriptionResult> | DescriptionResult; summarizeTimeline?: (context: VideoSummaryContext) => Promise<TimelineSummary> | TimelineSummary; summarizeRegions?: (context: VideoSummaryContext) => Promise<FrameRegion[]> | FrameRegion[] };
export type VideoEvidence = { kind: "video"; path: string; mime: string; bytes: number; width?: number; height?: number; durationSeconds: number; streams: MediaStreamInfo[]; frames: FrameEvidence[]; timeline: TimelineEvidence; regions: FrameRegion[]; description?: string; frameDescriptions?: FrameDescription[]; notes?: string[]; attempts: EvidenceAttempt[]; failures: EvidenceFailure[] };
type SampledFrame = { index: number; timestampSeconds: number; mime: string; bytes: number; width: number; height: number; data: Buffer };
function normalizeRegions(raw: unknown, frameIndex?: number, timestampSeconds?: number): FrameRegion[] {
  if (!Array.isArray(raw)) return [];
  const out: FrameRegion[] = [];
  for (const item of raw.slice(0, 64)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const r = item as Record<string, unknown>, region: FrameRegion = {}, fi = finiteNumber(r.frameIndex), ts = finiteNumber(r.timestampSeconds);
    let ok = false;
    if (fi !== undefined) region.frameIndex = Math.trunc(fi); else if (frameIndex !== undefined) region.frameIndex = frameIndex;
    if (ts !== undefined) region.timestampSeconds = ts; else if (timestampSeconds !== undefined) region.timestampSeconds = timestampSeconds;
    if (typeof r.label === "string" && r.label.trim()) { region.label = r.label.trim().slice(0, 120); ok = true; }
    if (typeof r.description === "string" && r.description.trim()) { region.description = r.description.trim().slice(0, 1000); ok = true; }
    if (Array.isArray(r.box) && r.box.length === 4 && r.box.every((n) => typeof n === "number" && Number.isFinite(n))) { region.box = r.box.slice(0, 4); ok = true; }
    if (ok) out.push(region);
  }
  return out;
}
function normalizeSegments(raw: unknown): TimelineSegment[] {
  if (!Array.isArray(raw)) return [];
  const out: TimelineSegment[] = [];
  for (const item of raw.slice(0, 64)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const s = item as Record<string, unknown>, start = finiteNumber(s.startSeconds), end = finiteNumber(s.endSeconds);
    if (start === undefined || end === undefined || start < 0 || end < start) continue;
    const segment: TimelineSegment = { startSeconds: start, endSeconds: end };
    if (typeof s.label === "string" && s.label.trim()) segment.label = s.label.trim().slice(0, 120);
    if (typeof s.summary === "string" && s.summary.trim()) segment.summary = s.summary.trim().slice(0, 1000);
    out.push(segment);
  }
  return out;
}
function sampleTimestamps(durationSeconds: number, maxFrames: number, explicit?: number[]): number[] {
  const round = (v: number) => Math.round(v * 1000) / 1000;
  if (Array.isArray(explicit) && explicit.length) {
    const valid = Array.from(new Set(explicit.filter((v) => Number.isFinite(v) && v >= 0 && v <= durationSeconds).map(round))).sort((a, b) => a - b).slice(0, maxFrames);
    if (valid.length) return valid;
  }
  const n = Math.max(1, Math.min(maxFrames, Math.ceil(durationSeconds / 0.1))), out: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = round(Math.min(Math.max(durationSeconds * (i + 0.5) / n, 0), Math.max(0, durationSeconds - 0.05)));
    if (!out.includes(t)) out.push(t);
  }
  return out;
}
/** Read video metadata via ffprobe and bounded ffmpeg frame samples; frames go through the injected describe callback. */
export async function readVideoEvidence(videoPath: string, options: VideoEvidenceOptions = {}): Promise<VideoEvidence> {
  const file = await prepareMediaFile(videoPath, "video", { allowedRoots: options.allowedRoots, maxBytes: options.maxBytes, signal: options.signal });
  const signal = options.signal, runner = options.runner ?? nodeProcessRunner;
  const timeoutMs = clampInt(options.timeoutMs, MEDIA_LIMITS.processTimeoutMs, 10, 300_000);
  const tools = await detectMediaTools({ runner, ffmpegPath: options.ffmpegPath, ffprobePath: options.ffprobePath, timeoutMs: clampInt(options.detectionTimeoutMs, MEDIA_LIMITS.detectionTimeoutMs, 10, 60_000), signal });
  requireTool(tools.ffprobe, "ffprobe"); requireTool(tools.ffmpeg, "ffmpeg");
  const attempts: EvidenceAttempt[] = [], failures: EvidenceFailure[] = [];
  const metadata = await probeMedia(file.path, tools.ffprobe.command, runner, timeoutMs, signal, attempts);
  const durationSeconds = metadata.durationSeconds;
  if (durationSeconds === null || !(durationSeconds > 0)) throw new MediaLensError("probe_failed", "ffprobe returned no finite positive duration for " + file.path + ".", { attempts });
  const videoStream = metadata.streams.find((s) => s.codecType === "video" && s.width && s.height) || metadata.streams.find((s) => s.codecType === "video");
  const maxFrames = clampInt(options.maxFrames, MEDIA_LIMITS.videoFrames, 1, MEDIA_LIMITS.maxVideoFrames);
  const maxFrameBytes = clampInt(options.maxFrameBytes, MEDIA_LIMITS.frameBytes, 1024, 8 * 1024 * 1024), includeFrameData = options.includeFrameData !== false;
  const frames: FrameEvidence[] = [], sampled: SampledFrame[] = [];
  const frameFailure = (code: string, message: string, timestampSeconds: number) => {
    attempts.push({ stage: "frame", tool: "ffmpeg", ok: false, code, message, timestampSeconds });
    failures.push({ stage: "frame", code, message, timestampSeconds });
  };
  for (const timestampSeconds of sampleTimestamps(durationSeconds, maxFrames, options.frameTimestampsSeconds)) {
    ensureNotAborted(signal);
    const args = ["-hide_banner", "-loglevel", "error", "-nostdin", "-ss", String(timestampSeconds), "-i", file.path, "-frames:v", "1", "-vf", "scale=1280:720:force_original_aspect_ratio=decrease:force_divisible_by=2", "-an", "-f", "image2pipe", "-vcodec", "mjpeg", "-q:v", "4", "pipe:1"];
    let result: ProcessResult;
    try { result = await runner({ command: tools.ffmpeg.command, args, timeoutMs, maxOutputBytes: maxFrameBytes, signal }); } catch (error) {
      if (signal?.aborted) throw new MediaLensError("aborted", "Video frame sampling was aborted.", { attempts });
      frameFailure(errnoCode(error) === "ENOENT" ? "ffmpeg_missing" : "ffmpeg_failed", "ffmpeg failed to start for frame at " + timestampSeconds + "s: " + errorMessage(error, 250), timestampSeconds);
      continue;
    }
    if (!result.ok) {
      if (result.aborted || signal?.aborted) throw new MediaLensError("aborted", "Video frame sampling was aborted.", { attempts });
      const failure = processFailure(result, "ffmpeg");
      frameFailure(failure.code, failure.message, timestampSeconds);
      continue;
    }
    const buffer = bytesOf(result.stdout), header = buffer.length ? sniffImageHeader(buffer) : null;
    if (!buffer.length || buffer.length > maxFrameBytes || !header) {
      const code = !buffer.length ? "empty_frame" : buffer.length > maxFrameBytes ? "frame_too_large" : "invalid_frame";
      frameFailure(code, "ffmpeg returned no usable image for frame at " + timestampSeconds + "s (" + code + ").", timestampSeconds);
      continue;
    }
    const index = frames.length, frame: FrameEvidence = { index, timestampSeconds, mime: header.mime, bytes: buffer.length, width: header.width, height: header.height };
    if (includeFrameData) frame.dataBase64 = buffer.toString("base64");
    frames.push(frame);
    sampled.push({ index, timestampSeconds, mime: header.mime, bytes: buffer.length, width: header.width, height: header.height, data: buffer });
    attempts.push({ stage: "frame", tool: "ffmpeg", ok: true, timestampSeconds });
  }
  let description: string | undefined, frameDescriptions: FrameDescription[] | undefined;
  const regions: FrameRegion[] = [];
  const describeFrames = options.describeFrames;
  if (!describeFrames) failures.push({ stage: "describe_frames", code: "no_vision_provider", message: "No frame describe callback configured; no visual description was generated." });
  else if (!sampled.length) {
    const message = "No frames were sampled; frame description was skipped.";
    attempts.push({ stage: "describe_frames", providerId: "injected", ok: false, code: "no_frames", message });
    failures.push({ stage: "describe_frames", providerId: "injected", code: "no_frames", message });
  } else {
    const value = await runInjected(attempts, failures, "describe_frames", signal, () => describeFrames({ path: file.path, mime: file.mime, durationSeconds, frames: sampled, signal }), (v) => {
      const hasFrame = !!(v && typeof v === "object" && !Array.isArray(v) && Array.isArray(v.frames) && v.frames.some((item) => item && typeof item === "object" && (descriptionText(item) || (Array.isArray(item.regions) && item.regions.length > 0))));
      return descriptionText(v) || hasFrame ? undefined : { code: "empty_description", message: "Frame describe callback returned no description text." };
    });
    if (value !== undefined) {
      const summary = descriptionText(value);
      if (summary) description = summary;
      const normalized: FrameDescription[] = [];
      if (value && typeof value === "object" && !Array.isArray(value) && Array.isArray(value.frames)) {
        const items = value.frames.slice(0, sampled.length);
        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          if (!item || typeof item !== "object") continue;
          const rawIndex = finiteNumber(item.index), frame = rawIndex !== undefined ? sampled.find((f) => f.index === Math.trunc(rawIndex)) : sampled[i];
          if (!frame) continue;
          const text = descriptionText(item), itemRegions = normalizeRegions(item.regions, frame.index, frame.timestampSeconds);
          if (!text && !itemRegions.length) continue;
          const entry: FrameDescription = { frameIndex: frame.index, timestampSeconds: frame.timestampSeconds };
          if (text) { entry.description = text; const target = frames.find((f) => f.index === frame.index); if (target) target.description = text; }
          if (itemRegions.length) entry.regions = itemRegions;
          normalized.push(entry); regions.push(...itemRegions);
        }
      }
      if (normalized.length) frameDescriptions = normalized;
    }
  }
  const timeline: TimelineEvidence = { durationSeconds, sampledAtSeconds: frames.map((f) => f.timestampSeconds) };
  if (description !== undefined) timeline.summary = description;
  const hookContext = (): VideoSummaryContext => ({
    path: file.path, durationSeconds, metadata, regions: regions.map((r) => ({ ...r })),
    frames: frames.map((f) => { const item: { index: number; timestampSeconds: number; description?: string } = { index: f.index, timestampSeconds: f.timestampSeconds }; if (f.description !== undefined) item.description = f.description; return item; }),
  });
  const summarizeRegions = options.summarizeRegions;
  if (summarizeRegions) {
    const value = await runInjected(attempts, failures, "regions", signal, () => summarizeRegions(hookContext()), (v) => Array.isArray(v) ? undefined : { code: "invalid_result", message: "summarizeRegions callback did not return an array." });
    if (value) { regions.length = 0; regions.push(...normalizeRegions(value)); }
  }
  const summarizeTimeline = options.summarizeTimeline;
  if (summarizeTimeline) {
    const value = await runInjected(attempts, failures, "timeline", signal, () => summarizeTimeline(hookContext()), (v) => v && typeof v === "object" && !Array.isArray(v) ? undefined : { code: "invalid_result", message: "summarizeTimeline callback returned an invalid value." });
    if (value) {
      const text = typeof value.summary === "string" ? value.summary.trim().slice(0, 2000) : "";
      if (text) timeline.summary = text;
      if (Array.isArray(value.segments)) { const segments = normalizeSegments(value.segments); if (segments.length) timeline.segments = segments; }
    }
  }
  const evidence: VideoEvidence = { kind: "video", path: file.path, mime: file.mime, bytes: file.bytes, durationSeconds, streams: metadata.streams, frames, timeline, regions, attempts, failures };
  if (videoStream?.width !== undefined) evidence.width = videoStream.width;
  if (videoStream?.height !== undefined) evidence.height = videoStream.height;
  if (description !== undefined) evidence.description = description;
  if (frameDescriptions) evidence.frameDescriptions = frameDescriptions;
  return evidence;
}
export type AudioTranscriptSegment = { startSeconds: number; endSeconds?: number; text: string };
export type AudioTranscript = { text: string; segments?: AudioTranscriptSegment[]; language?: string };
export type TranscribeInput = { path: string; mime: string; bytes: number; durationSeconds: number | null; streams: MediaStreamInfo[]; signal?: AbortSignal };
export type TranscribeResult = string | { text?: string; transcript?: string; segments?: AudioTranscriptSegment[]; language?: string };
export type AudioEvidenceOptions = { allowedRoots?: string[]; maxBytes?: number; signal?: AbortSignal; runner?: ProcessRunner; ffprobePath?: string; timeoutMs?: number; detectionTimeoutMs?: number; metadataOnly?: boolean; transcribe?: (input: TranscribeInput) => Promise<TranscribeResult> | TranscribeResult };
export type AudioEvidence = { kind: "audio"; path: string; mime: string; bytes: number; durationSeconds: number | null; streams: MediaStreamInfo[]; transcript?: AudioTranscript; attempts: EvidenceAttempt[]; failures: EvidenceFailure[] };
function normalizeTranscript(value: unknown): AudioTranscript | null {
  if (typeof value === "string") return value.trim() ? { text: value.trim().slice(0, 100_000) } : null;
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const obj = value as Record<string, unknown>, rawText = typeof obj.text === "string" ? obj.text : typeof obj.transcript === "string" ? obj.transcript : "", text = rawText.trim().slice(0, 100_000), segments: AudioTranscriptSegment[] = [];
  if (Array.isArray(obj.segments)) for (const item of obj.segments.slice(0, 256)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const s = item as Record<string, unknown>, start = finiteNumber(s.startSeconds), end = finiteNumber(s.endSeconds), segText = typeof s.text === "string" ? s.text.trim().slice(0, 2000) : "";
    if (!segText || start === undefined || start < 0) continue;
    const segment: AudioTranscriptSegment = { startSeconds: start, text: segText };
    if (end !== undefined && end >= start) segment.endSeconds = end;
    segments.push(segment);
  }
  if (!text && !segments.length) return null;
  const transcript: AudioTranscript = { text: text || segments.map((s) => s.text).join(" ").slice(0, 100_000) };
  if (segments.length) transcript.segments = segments;
  if (typeof obj.language === "string" && obj.language.trim()) transcript.language = obj.language.trim().slice(0, 40);
  return transcript;
}
/** Read audio metadata via ffprobe and transcribe through an injected callback. Missing transcriber is an explicit error. */
export async function readAudioEvidence(audioPath: string, options: AudioEvidenceOptions = {}): Promise<AudioEvidence> {
  const transcribe = options.transcribe;
  if (options.metadataOnly !== true && typeof transcribe !== "function") throw new MediaLensError("no_transcriber", "No audio transcriber configured. Pass a transcribe callback in options.");
  const file = await prepareMediaFile(audioPath, "audio", { allowedRoots: options.allowedRoots, maxBytes: options.maxBytes, signal: options.signal });
  const signal = options.signal, runner = options.runner ?? nodeProcessRunner, timeoutMs = clampInt(options.timeoutMs, MEDIA_LIMITS.processTimeoutMs, 10, 300_000);
  const tools = await detectMediaTools({ runner, ffprobePath: options.ffprobePath, timeoutMs: clampInt(options.detectionTimeoutMs, MEDIA_LIMITS.detectionTimeoutMs, 10, 60_000), signal });
  requireTool(tools.ffprobe, "ffprobe");
  const attempts: EvidenceAttempt[] = [], failures: EvidenceFailure[] = [];
  const metadata = await probeMedia(file.path, tools.ffprobe.command, runner, timeoutMs, signal, attempts);
  let transcript: AudioTranscript | undefined;
  ensureNotAborted(signal);
  if (options.metadataOnly !== true) {
    const value = await runInjected(attempts, failures, "transcribe", signal, () => transcribe!({ path: file.path, mime: file.mime, bytes: file.bytes, durationSeconds: metadata.durationSeconds, streams: metadata.streams, signal }), (v) => normalizeTranscript(v) ? undefined : { code: "empty_transcript", message: "Audio transcriber returned no transcript text." });
    if (value !== undefined) transcript = normalizeTranscript(value) || undefined;
  }
  const evidence: AudioEvidence = { kind: "audio", path: file.path, mime: file.mime, bytes: file.bytes, durationSeconds: metadata.durationSeconds, streams: metadata.streams, attempts, failures };
  if (transcript) evidence.transcript = transcript;
  return evidence;
}
export type ProviderFailureClass = "unavailable" | "auth" | "rate_limit" | "timeout" | "network" | "server" | "request" | "aborted" | "unknown";
export type MediaProviderConfig = { id: string; task?: MediaTask; tasks?: MediaTask[]; baseUrl?: string; apiKey?: string; model?: string; enabled?: boolean; apiKeyOptional?: boolean; headers?: Record<string, string>; [key: string]: unknown };
export type ProviderAttempt = { index: number; providerId: string; model: string; ok: boolean; classification?: ProviderFailureClass; status?: number; message?: string };
export type ProviderRouteSuccess<T> = { ok: true; task: MediaTask; providerId: string; model: string; result: T; attempts: ProviderAttempt[] };
export type ProviderRouteFailure = { ok: false; task: MediaTask; classification: ProviderFailureClass; message: string; attempts: ProviderAttempt[] };
export type ProviderRouteResult<T> = ProviderRouteSuccess<T> | ProviderRouteFailure;
export type MediaProviderExecuteContext = { provider: MediaProviderConfig; task: MediaTask; model: string; attempt: number; signal: AbortSignal; timeoutMs: number };
export type MediaRouterOptions<T> = { task: MediaTask; providers: MediaProviderConfig[]; execute: (context: MediaProviderExecuteContext) => Promise<T> | T; maxAttempts?: number; timeoutMs?: number; signal?: AbortSignal };
type ErrorShape = { status?: unknown; statusCode?: unknown; response?: { status?: unknown }; code?: unknown; name?: unknown; message?: unknown };
function statusFromError(error: unknown): number | undefined {
  if (typeof error === "number" && Number.isFinite(error)) return Math.trunc(error);
  if (!error || typeof error !== "object") return undefined;
  const e = error as ErrorShape;
  for (const value of [e.status, e.statusCode, e.response?.status]) { const n = value === undefined || value === null || value === "" ? NaN : Number(value); if (Number.isFinite(n) && n >= 100 && n <= 599) return Math.trunc(n); }
  return undefined;
}
/** Deterministic HTTP status classification used by the media provider router. */
export function classifyMediaStatus(status: number | undefined): ProviderFailureClass {
  if (status === undefined || !Number.isFinite(status)) return "unknown";
  if (status === 401 || status === 403) return "auth";
  if (status === 429) return "rate_limit";
  if (status === 408 || status === 504) return "timeout";
  return status >= 500 ? "server" : status >= 400 ? "request" : "unknown";
}
/** Classify a thrown provider error (status, timeout code, abort, network, message fallback). */
export function classifyProviderFailure(error: unknown, flags: { timedOut?: boolean; aborted?: boolean } = {}): ProviderFailureClass {
  if (flags.aborted) return "aborted";
  if (flags.timedOut) return "timeout";
  const status = statusFromError(error);
  if (status !== undefined) return classifyMediaStatus(status);
  const e: ErrorShape = error && typeof error === "object" ? error as ErrorShape : {}, name = typeof e.name === "string" ? e.name : "", code = typeof e.code === "string" ? e.code : "", message = error instanceof Error ? error.message : typeof error === "string" ? error : typeof e.message === "string" ? e.message : "";
  if (name === "TimeoutError" || /^(ETIMEDOUT|ESOCKETTIMEDOUT|UND_ERR_CONNECT_TIMEOUT|UND_ERR_HEADERS_TIMEOUT|UND_ERR_BODY_TIMEOUT)$/.test(code) || /timeout|timed out|deadline exceeded/i.test(message)) return "timeout";
  if (name === "AbortError" || code === "ABORT_ERR") return "aborted";
  if (/rate.?limit|too many requests/i.test(message)) return "rate_limit";
  if (/unauthori[sz]ed|forbidden/i.test(message)) return "auth";
  if (/^(ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|EPIPE|EHOSTUNREACH|ENETUNREACH)$/.test(code) || /fetch failed|network error|socket hang up/i.test(message)) return "network";
  if (/^Provider .* is unavailable\b|missing (?:apiKey|baseUrl|model)\b|No enabled media provider/i.test(message)) return "unavailable";
  return "unknown";
}
function providerSupportsTask(provider: MediaProviderConfig, task: MediaTask): boolean { return Boolean(provider && typeof provider === "object") && (Array.isArray(provider.tasks) ? provider.tasks.includes(task) : typeof provider.task === "string" ? provider.task === task : provider.kind === task); }
function abortError(): Error { const error = new Error("aborted"); error.name = "AbortError"; return error; }
function providerFailureMessage(error: unknown, classification: ProviderFailureClass, providerId: string, timedOut: boolean, timeoutMs: number): string {
  return timedOut ? "Provider " + providerId + " timed out after " + timeoutMs + "ms." : ("Provider " + providerId + " failed (" + classification + "): " + errorMessage(error, 240)).slice(0, 400);
}
/** Pick enabled providers for a task, classify failures, and fail over at most 3 attempts total. */
export async function routeMediaProvider<T>(options: MediaRouterOptions<T>): Promise<ProviderRouteResult<T>> {
  const task = options.task, attempts: ProviderAttempt[] = [];
  const providers = Array.isArray(options.providers) ? options.providers.filter((p) => p && p.enabled !== false && providerSupportsTask(p, task)) : [];
  const maxAttempts = clampInt(options.maxAttempts, MEDIA_LIMITS.providerAttempts, 1, MEDIA_LIMITS.providerAttempts), timeoutMs = clampInt(options.timeoutMs, MEDIA_LIMITS.providerTimeoutMs, 10, 600_000);
  if (!providers.length) return { ok: false, task, classification: "unavailable", message: "No enabled media provider configured for " + task + ".", attempts };
  if (options.signal?.aborted) return { ok: false, task, classification: "aborted", message: "Media provider routing was aborted.", attempts };
  for (const provider of providers) {
    if (attempts.length >= maxAttempts) break;
    if (options.signal?.aborted) return { ok: false, task, classification: "aborted", message: "Media provider routing was aborted.", attempts };
    const index = attempts.length + 1, providerId = typeof provider.id === "string" && provider.id.trim() ? provider.id.trim() : "provider-" + index, model = typeof provider.model === "string" ? provider.model.trim() : "", baseUrl = typeof provider.baseUrl === "string" ? provider.baseUrl.trim() : "", apiKey = typeof provider.apiKey === "string" ? provider.apiKey.trim() : "";
    const missing: string[] = [];
    if (!apiKey && provider.apiKeyOptional !== true) missing.push("apiKey");
    if (!baseUrl) missing.push("baseUrl");
    if (!model) missing.push("model");
    if (missing.length) { attempts.push({ index, providerId, model, ok: false, classification: "unavailable", message: "Provider " + providerId + " is unavailable: missing " + missing.join(", ") + "." }); continue; }
    const controller = new AbortController();
    let timedOut = false, timer: ReturnType<typeof setTimeout> | undefined, onAbort: (() => void) | undefined, value: T | undefined;
    try {
      const pending: Promise<T>[] = [Promise.resolve().then(() => options.execute({ provider, task, model, attempt: index, signal: controller.signal, timeoutMs }))];
      pending.push(new Promise<never>((_, reject) => { timer = setTimeout(() => { timedOut = true; controller.abort(); reject(new Error("Provider " + providerId + " timed out after " + timeoutMs + "ms.")); }, timeoutMs); }));
      const outer = options.signal;
      if (outer) pending.push(new Promise<never>((_, reject) => { if (outer.aborted) { reject(abortError()); return; } onAbort = () => { controller.abort(); reject(abortError()); }; outer.addEventListener("abort", onAbort, { once: true }); }));
      value = await Promise.race(pending);
    } catch (error) {
      const aborted = Boolean(options.signal?.aborted), classification = classifyProviderFailure(error, { timedOut, aborted }), status = statusFromError(error), message = providerFailureMessage(error, classification, providerId, timedOut, timeoutMs), attempt: ProviderAttempt = { index, providerId, model, ok: false, classification, message };
      if (status !== undefined) attempt.status = status;
      attempts.push(attempt);
      if (aborted) return { ok: false, task, classification: "aborted", message: "Media provider routing was aborted.", attempts };
      continue;
    } finally { if (timer) clearTimeout(timer); if (onAbort && options.signal) options.signal.removeEventListener("abort", onAbort); }
    attempts.push({ index, providerId, model, ok: true });
    return { ok: true, task, providerId, model, result: value as T, attempts };
  }
  const last = attempts[attempts.length - 1];
  if (!last) return { ok: false, task, classification: "unavailable", message: "No enabled media provider configured for " + task + ".", attempts };
  return { ok: false, task, classification: last.classification ?? "unknown", message: last.message ?? "All configured " + task + " providers failed.", attempts };
}
export type MediaEvidence = ImageEvidence | VideoEvidence | AudioEvidence;
function jsonSafe(value: unknown, seen: WeakSet<object> = new WeakSet(), depth = 0): unknown {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "bigint") return value.toString();
  if (value === undefined || typeof value === "function" || typeof value === "symbol") return undefined;
  if (depth > 8) return "[truncated]";
  if (typeof value !== "object") return undefined;
  if (seen.has(value)) return "[circular]";
  seen.add(value);
  try {
    if (Array.isArray(value)) return value.map((item) => jsonSafe(item, seen, depth + 1)).filter((item) => item !== undefined);
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) { const safe = jsonSafe(item, seen, depth + 1); if (safe !== undefined) out[key] = safe; }
    return out;
  } finally { seen.delete(value); }
}
/** Compact, JSON-safe evidence string for a model. Raw base64 frame data is omitted; attempts and failures stay explicit. */
export function formatEvidenceForModel(evidence: MediaEvidence): string {
  const source = (evidence ?? {}) as unknown as Record<string, unknown>, compact: Record<string, unknown> = {};
  for (const key of ["kind", "path", "mime", "bytes", "width", "height", "durationSeconds", "description", "transcript", "notes"]) if (source[key] !== undefined) compact[key] = source[key];
  if (Array.isArray(source.frames)) compact.frames = source.frames.map((frame) => { if (!frame || typeof frame !== "object") return frame; const copy: Record<string, unknown> = { ...(frame as Record<string, unknown>) }; delete copy.dataBase64; return copy; });
  for (const key of ["streams", "frameDescriptions", "timeline", "regions"]) if (source[key] !== undefined) compact[key] = source[key];
  compact.attempts = Array.isArray(source.attempts) ? source.attempts : [];
  compact.failures = Array.isArray(source.failures) ? source.failures : [];
  return JSON.stringify(jsonSafe(compact));
}
