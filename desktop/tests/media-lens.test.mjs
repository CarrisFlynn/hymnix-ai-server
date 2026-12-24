import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  MediaLensError, MEDIA_LIMITS, classifyProviderFailure, detectMediaTools, formatEvidenceForModel,
  readAudioEvidence, readImageEvidence, readVideoEvidence, routeMediaProvider, sniffImageHeader,
} from "../src/main/media-lens.ts";

async function withTempDir(fn) {
  const dir = await mkdtemp(join(tmpdir(), "orbit-media-lens-"));
  try { return await fn(dir); } finally { await rm(dir, { recursive: true, force: true, maxRetries: 3 }); }
}
function ok(stdout = "") {
  return { ok: true, exitCode: 0, stdout: Buffer.isBuffer(stdout) ? stdout : Buffer.from(String(stdout)), stderr: Buffer.alloc(0) };
}
function fail(errorCode, error, extra = {}) {
  return { ok: false, exitCode: null, stdout: Buffer.alloc(0), stderr: Buffer.alloc(0), errorCode, error, ...extra };
}
function makeRunner(handler) {
  const calls = [];
  const runner = async (spec) => { calls.push(spec); return handler(spec, calls); };
  return { runner, calls };
}
const versionReply = (spec) => ok(spec.command + " version 7.1");
const frameCalls = (calls) => calls.filter((call) => call.command === "ffmpeg" && Array.isArray(call.args) && call.args.includes("-ss"));
function pngBytes(width, height) {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8); b.write("IHDR", 12, "ascii"); b.writeUInt32BE(width, 16); b.writeUInt32BE(height, 20); b[24] = 8; b[25] = 6;
  return b;
}
function jpegBytes(width, height) {
  const body = Buffer.from([8, (height >> 8) & 0xff, height & 0xff, (width >> 8) & 0xff, width & 0xff, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0]);
  const app0 = Buffer.concat([Buffer.from([0xff, 0xe0, 0x00, 0x10]), Buffer.alloc(14)]);
  const sof = Buffer.concat([Buffer.from([0xff, 0xc0, 0x00, 0x11]), body]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof, Buffer.from([0xff, 0xd9])]);
}
function gifBytes(width, height) {
  const b = Buffer.alloc(13); b.write("GIF89a", 0, "ascii"); b.writeUInt16LE(width, 6); b.writeUInt16LE(height, 8); return b;
}
function webpVp8xBytes(width, height) {
  const b = Buffer.alloc(30), w = width - 1, h = height - 1;
  b.write("RIFF", 0, "ascii"); b.writeUInt32LE(22, 4); b.write("WEBP", 8, "ascii"); b.write("VP8X", 12, "ascii"); b.writeUInt32LE(10, 16);
  b[24] = w & 0xff; b[25] = (w >> 8) & 0xff; b[26] = (w >> 16) & 0xff; b[27] = h & 0xff; b[28] = (h >> 8) & 0xff; b[29] = (h >> 16) & 0xff;
  return b;
}
function webpVp8lBytes(width, height) {
  const b = Buffer.alloc(25); b.write("RIFF", 0, "ascii"); b.write("WEBP", 8, "ascii"); b.write("VP8L", 12, "ascii"); b[20] = 0x2f;
  b.writeUInt32LE(((((height - 1) & 0x3fff) << 14) | ((width - 1) & 0x3fff)) >>> 0, 21);
  return b;
}
function webpVp8Bytes(width, height) {
  const b = Buffer.alloc(30); b.write("RIFF", 0, "ascii"); b.write("WEBP", 8, "ascii"); b.write("VP8 ", 12, "ascii");
  b[23] = 0x9d; b[24] = 0x01; b[25] = 0x2a; b.writeUInt16LE(width & 0x3fff, 26); b.writeUInt16LE(height & 0x3fff, 28); return b;
}
function videoProbe(overrides = {}) {
  return JSON.stringify({
    streams: [
      { index: 0, codec_type: "video", codec_name: "h264", width: 1280, height: 720, avg_frame_rate: "30/1", duration: "10.0" },
      { index: 1, codec_type: "audio", codec_name: "aac", channels: 2, sample_rate: "48000", duration: "10.0" },
    ],
    format: { format_name: "mov,mp4,m4a,3gp,3g2,mj2", duration: "10.0", bit_rate: "123456", size: "123" },
    ...overrides,
  });
}
async function expectCode(promise, code) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof MediaLensError, "expected MediaLensError, got " + error);
    assert.equal(error.code, code);
    return true;
  });
}

test("missing ffmpeg is detected and readVideoEvidence fails explicitly", async () => {
  await withTempDir(async (dir) => {
    const video = join(dir, "clip.mp4"); await writeFile(video, Buffer.from("synthetic video"));
    const { runner } = makeRunner((spec) => {
      if (spec.args.includes("-version")) return spec.command === "ffmpeg" ? fail("ENOENT", "spawn ffmpeg ENOENT") : ok("ffprobe version 7.1");
      throw new Error("metadata should not be probed while ffmpeg is unavailable");
    });
    const tools = await detectMediaTools({ runner });
    assert.equal(tools.ffmpeg.available, false); assert.equal(tools.ffmpeg.code, "missing");
    assert.match(tools.ffmpeg.error, /ffmpeg not found/i);
    assert.equal(tools.ffprobe.available, true); assert.equal(tools.ffprobe.version, "ffprobe version 7.1");
    await expectCode(readVideoEvidence(video, { runner }), "ffmpeg_missing");
  });
});

test("image headers cover png, jpeg, gif and webp without external tools", async () => {
  const cases = [
    ["png", pngBytes(640, 360), "image/png", 640, 360],
    ["jpeg", jpegBytes(321, 123), "image/jpeg", 321, 123],
    ["gif", gifBytes(77, 55), "image/gif", 77, 55],
    ["webp", webpVp8xBytes(800, 600), "image/webp", 800, 600],
    ["webp", webpVp8lBytes(333, 222), "image/webp", 333, 222],
    ["webp", webpVp8Bytes(1920, 1080), "image/webp", 1920, 1080],
  ];
  for (const [format, bytes, mime, width, height] of cases) {
    assert.deepEqual(sniffImageHeader(bytes), { mime, width, height, format }, format + " " + width + "x" + height);
  }
  assert.equal(sniffImageHeader(Buffer.from("not an image")), null);
  await withTempDir(async (dir) => {
    const image = join(dir, "photo.png"); await writeFile(image, pngBytes(640, 360));
    const evidence = await readImageEvidence(image);
    assert.equal(evidence.kind, "image"); assert.equal(evidence.width, 640); assert.equal(evidence.height, 360);
    assert.equal(evidence.mime, "image/png"); assert.equal(evidence.bytes, (await stat(image)).size);
    assert.equal(evidence.path, await realpath(image));
    assert.equal("description" in evidence, false);
    assert.equal(evidence.failures.some((item) => item.code === "no_vision_provider"), true);
    assert.equal(evidence.attempts.some((item) => item.stage === "metadata" && item.tool === "header" && item.ok), true);
    let seen = null;
    const described = await readImageEvidence(image, { describe: async (input) => { seen = input; return { text: "A blue square." }; } });
    assert.equal(seen.path, evidence.path); assert.equal(seen.mime, "image/png"); assert.equal(seen.width, 640); assert.equal(seen.height, 360); assert.equal(seen.bytes, evidence.bytes);
    assert.equal(described.description, "A blue square.");
    assert.deepEqual(described.failures, []);
    assert.equal(described.attempts.some((item) => item.stage === "describe" && item.ok), true);
  });
});

test("image metadata falls back to ffprobe when header sniffing yields nothing", async () => {
  await withTempDir(async (dir) => {
    const image = join(dir, "fallback.jpg"); await writeFile(image, Buffer.from("not really a jpeg"));
    const { runner, calls } = makeRunner((spec) => {
      if (spec.args.includes("-version")) return ok("ffprobe version 7.1");
      return ok(JSON.stringify({ streams: [{ width: 111, height: 222 }] }));
    });
    const evidence = await readImageEvidence(image, { runner });
    assert.equal(evidence.width, 111); assert.equal(evidence.height, 222);
    assert.equal(evidence.attempts.some((item) => item.tool === "header" && item.ok === false), true);
    assert.equal(evidence.attempts.some((item) => item.tool === "ffprobe" && item.ok === true), true);
    assert.equal(calls.some((call) => call.args.includes("stream=width,height")), true);
    assert.equal(evidence.failures.some((item) => item.code === "no_vision_provider"), true);
  });
});

test("video evidence reports metadata and samples a bounded number of frames", async () => {
  await withTempDir(async (dir) => {
    const video = join(dir, "clip.mp4"); await writeFile(video, Buffer.from("synthetic video"));
    const { runner, calls } = makeRunner((spec) => {
      if (spec.args.includes("-version")) return versionReply(spec);
      if (spec.command === "ffprobe") return ok(videoProbe());
      if (spec.command === "ffmpeg" && spec.args.includes("-ss")) return ok(jpegBytes(160, 90));
      throw new Error("unexpected command: " + spec.command + " " + spec.args.join(" "));
    });
    const evidence = await readVideoEvidence(video, { runner, maxFrames: 99 });
    assert.equal(evidence.kind, "video"); assert.equal(evidence.mime, "video/mp4"); assert.equal(evidence.durationSeconds, 10);
    assert.equal(evidence.width, 1280); assert.equal(evidence.height, 720); assert.equal(evidence.streams.length, 2);
    assert.equal(evidence.streams[0].frameRate, 30); assert.equal(evidence.streams[1].channels, 2); assert.equal(evidence.streams[1].sampleRate, 48000);
    assert.equal(evidence.frames.length, MEDIA_LIMITS.maxVideoFrames);
    assert.equal(frameCalls(calls).length, MEDIA_LIMITS.maxVideoFrames);
    assert.equal(evidence.frames.length <= MEDIA_LIMITS.maxVideoFrames, true);
    assert.ok(frameCalls(calls).length <= 12, "frame count is capped");
    const timestamps = evidence.frames.map((frame) => frame.timestampSeconds);
    assert.deepEqual(timestamps, [...timestamps].sort((a, b) => a - b));
    assert.ok(timestamps.every((value) => value > 0 && value < 10));
    assert.ok(evidence.frames.every((frame, index) => frame.index === index && frame.mime === "image/jpeg" && frame.width === 160 && frame.height === 90 && typeof frame.dataBase64 === "string"));
    const firstCall = frameCalls(calls)[0];
    assert.equal(Array.isArray(firstCall.args), true);
    assert.equal(firstCall.args.includes("-frames:v"), true); assert.equal(firstCall.args[firstCall.args.indexOf("-frames:v") + 1], "1"); assert.equal(firstCall.args.includes("pipe:1"), true);
    assert.equal(firstCall.timeoutMs > 0, true); assert.equal(firstCall.maxOutputBytes <= MEDIA_LIMITS.frameBytes, true);
    assert.equal("shell" in firstCall, false);
    assert.equal(evidence.failures.some((item) => item.code === "no_vision_provider"), true);
    assert.equal(evidence.timeline.durationSeconds, 10); assert.equal(evidence.timeline.sampledAtSeconds.length, 12);
    assert.equal(evidence.regions.length, 0);
    const described = await readVideoEvidence(video, {
      runner, maxFrames: 6, frameTimestampsSeconds: [8.5, 0.5, 2.5],
      describeFrames: async (input) => {
        assert.equal(input.frames.length, 3);
        assert.equal(Buffer.isBuffer(input.frames[0].data), true);
        return { summary: "Three frames", frames: [
          { index: 0, description: "Opening frame", regions: [{ label: "logo", box: [0.1, 0.1, 0.2, 0.2] }] },
          { index: 2, description: "Ending frame" },
        ] };
      },
      summarizeTimeline: () => ({ summary: "Timeline summary", segments: [{ startSeconds: 0, endSeconds: 5, label: "intro" }, { startSeconds: 5, endSeconds: 10, summary: "outro" }] }),
      summarizeRegions: (context) => [{ frameIndex: 0, timestampSeconds: context.frames[0].timestampSeconds, label: "logo" }],
    });
    assert.deepEqual(described.frames.map((frame) => frame.timestampSeconds), [0.5, 2.5, 8.5]);
    assert.equal(described.description, "Three frames");
    assert.equal(described.frames[0].description, "Opening frame"); assert.equal(described.frames[2].description, "Ending frame");
    assert.equal(described.frameDescriptions.length, 2);
    assert.equal(described.timeline.summary, "Timeline summary"); assert.equal(described.timeline.segments.length, 2);
    assert.equal(described.regions.length, 1); assert.equal(described.regions[0].label, "logo");
    assert.equal(described.failures.length, 0);
  });
});

test("ffmpeg frame failures are bounded and recorded in attempts and failures", async () => {
  await withTempDir(async (dir) => {
    const video = join(dir, "broken.mp4"); await writeFile(video, Buffer.from("synthetic video"));
    let frameNumber = 0;
    const { runner, calls } = makeRunner((spec) => {
      if (spec.args.includes("-version")) return versionReply(spec);
      if (spec.command === "ffprobe") return ok(JSON.stringify({ streams: [{ index: 0, codec_type: "video", width: 320, height: 240 }], format: { duration: "8" } }));
      if (spec.command === "ffmpeg" && spec.args.includes("-ss")) {
        frameNumber++;
        if (frameNumber === 1) return { ok: false, exitCode: 1, stdout: Buffer.alloc(0), stderr: Buffer.from("Invalid data found when processing input") };
        if (frameNumber === 2) return ok(jpegBytes(64, 36));
        return { ok: false, exitCode: null, stdout: Buffer.alloc(0), stderr: Buffer.from("timed out"), timedOut: true };
      }
      throw new Error("unexpected command");
    });
    const evidence = await readVideoEvidence(video, { runner, maxFrames: 3, describeFrames: async (input) => ({ summary: "one frame", frames: [{ index: 0, description: "describes " + input.frames.length }] }) });
    assert.equal(frameCalls(calls).length, 3);
    assert.equal(evidence.frames.length, 1);
    assert.equal(evidence.frames[0].description, "describes 1"); assert.equal(evidence.description, "one frame");
    const frameAttempts = evidence.attempts.filter((item) => item.stage === "frame");
    assert.equal(frameAttempts.length, 3);
    assert.deepEqual(frameAttempts.map((item) => item.ok), [false, true, false]);
    assert.equal(frameAttempts[0].code, "ffmpeg_failed"); assert.equal(frameAttempts[2].code, "timeout");
    assert.match(frameAttempts[0].message, /Invalid data/);
    assert.equal(evidence.failures.filter((item) => item.stage === "frame").length, 2);
    assert.equal(evidence.failures.some((item) => item.code === "timeout"), true);
    for (const call of calls) {
      assert.equal(Array.isArray(call.args), true);
      assert.equal(typeof call.timeoutMs, "number"); assert.equal(call.timeoutMs > 0, true);
      assert.equal("shell" in call, false);
    }
  });
});

test("audio without a transcriber raises an explicit no_transcriber error", async () => {
  await withTempDir(async (dir) => {
    const audio = join(dir, "voice.mp3"); await writeFile(audio, Buffer.from("synthetic audio"));
    await expectCode(readAudioEvidence(audio), "no_transcriber");
    await expectCode(readAudioEvidence(audio, {}), "no_transcriber");
  });
});

test("audio evidence combines ffprobe metadata with an injected transcription", async () => {
  await withTempDir(async (dir) => {
    const audio = join(dir, "voice.wav"); await writeFile(audio, Buffer.from("synthetic audio"));
    const { runner } = makeRunner((spec) => {
      if (spec.args.includes("-version")) return versionReply(spec);
      if (spec.command === "ffprobe") return ok(JSON.stringify({ streams: [{ index: 0, codec_type: "audio", codec_name: "pcm_s16le", channels: 2, sample_rate: "44100" }], format: { duration: "4.5", format_name: "wav" } }));
      throw new Error("unexpected command: " + spec.command);
    });
    let seen = null;
    const evidence = await readAudioEvidence(audio, {
      runner,
      transcribe: async (input) => {
        seen = input;
        return { text: "hello orbit", language: "en", segments: [{ startSeconds: 0.1, endSeconds: 1.2, text: "hello" }, { startSeconds: 1.3, endSeconds: 2.5, text: "orbit" }] };
      },
    });
    assert.equal(evidence.kind, "audio"); assert.equal(evidence.mime, "audio/wav"); assert.equal(evidence.durationSeconds, 4.5);
    assert.equal(evidence.streams.length, 1); assert.equal(evidence.streams[0].channels, 2); assert.equal(evidence.streams[0].sampleRate, 44100);
    assert.equal(seen.path, await realpath(audio)); assert.equal(seen.mime, "audio/wav"); assert.equal(seen.durationSeconds, 4.5);
    assert.equal(evidence.transcript.text, "hello orbit"); assert.equal(evidence.transcript.language, "en"); assert.equal(evidence.transcript.segments.length, 2);
    assert.deepEqual(evidence.failures, []);
    assert.equal(evidence.attempts.some((item) => item.stage === "transcribe" && item.ok), true);
  });
});

test("provider failover classifies failures and stops after three attempts", async () => {
  const executed = [];
  const providers = [
    { id: "no-key", task: "vision", baseUrl: "https://vision.invalid/v1", model: "v-missing", apiKey: "" },
    { id: "auth", task: "vision", baseUrl: "https://vision.invalid/v1", model: "v-auth", apiKey: "key-auth" },
    { id: "limit", task: "vision", baseUrl: "https://vision.invalid/v1", model: "v-limit", apiKey: "key-limit" },
    { id: "never", task: "vision", baseUrl: "https://vision.invalid/v1", model: "v-never", apiKey: "key-never" },
  ];
  const result = await routeMediaProvider({
    task: "vision", providers, maxAttempts: 10, timeoutMs: 500,
    execute: async (context) => {
      executed.push(context.provider.id);
      if (context.provider.id === "auth") throw Object.assign(new Error("bad key"), { status: 401 });
      if (context.provider.id === "limit") throw Object.assign(new Error("slow down"), { status: 429 });
      return "unexpected success";
    },
  });
  assert.equal(result.ok, false); assert.equal(result.classification, "rate_limit");
  assert.deepEqual(executed, ["auth", "limit"]);
  assert.equal(result.attempts.length, 3);
  assert.deepEqual(result.attempts.map((item) => item.classification), ["unavailable", "auth", "rate_limit"]);
  assert.deepEqual(result.attempts.map((item) => item.status), [undefined, 401, 429]);
  assert.match(result.attempts[0].message, /missing apiKey/i);
  assert.equal(classifyProviderFailure(Object.assign(new Error("forbidden"), { status: 403 })), "auth");
  assert.equal(classifyProviderFailure(Object.assign(new Error("bad gateway"), { status: 502 })), "server");
  assert.equal(classifyProviderFailure(new Error("socket timeout")), "timeout");
  const empty = await routeMediaProvider({ task: "audio", providers: [], execute: () => "never" });
  assert.equal(empty.ok, false); assert.equal(empty.classification, "unavailable"); assert.equal(empty.attempts.length, 0);
});

test("provider routing times out hung callbacks and fails over within the cap", async () => {
  const calls = [];
  const result = await routeMediaProvider({
    task: "audio",
    providers: [
      { id: "hung", task: "audio", baseUrl: "https://audio.invalid/v1", apiKey: "k1", model: "a1" },
      { id: "ok", task: "audio", baseUrl: "https://audio.invalid/v1", apiKey: "k2", model: "a2" },
    ],
    timeoutMs: 25,
    execute: (context) => {
      calls.push(context.provider.id);
      if (context.provider.id === "hung") return new Promise(() => {});
      return { text: "done" };
    },
  });
  assert.equal(result.ok, true); assert.equal(result.providerId, "ok");
  assert.deepEqual(calls, ["hung", "ok"]);
  assert.equal(result.attempts.length, 2);
  assert.equal(result.attempts[0].classification, "timeout"); assert.equal(result.attempts[1].ok, true);
  assert.deepEqual(result.result, { text: "done" });
});

test("path scope rejects traversal, outside roots, oversized files, wrong kinds and symlink escapes", async () => {
  await withTempDir(async (dir) => {
    const root = join(dir, "root"), outsideDir = join(dir, "outside");
    await mkdir(root); await mkdir(outsideDir);
    const inside = join(root, "inside.png"), outside = join(outsideDir, "outside.png");
    await writeFile(inside, pngBytes(80, 60)); await writeFile(outside, pngBytes(90, 70));
    await expectCode(readImageEvidence(outside, { allowedRoots: [root] }), "outside_allowed_roots");
    await expectCode(readImageEvidence(join(root, "..", "outside", "outside.png"), { allowedRoots: [root] }), "outside_allowed_roots");
    await expectCode(readImageEvidence(join(root, "..", "outside", "missing.png"), { allowedRoots: [root] }), "outside_allowed_roots");
    const outsideVideo = join(outsideDir, "outside.mp4"); await writeFile(outsideVideo, Buffer.from("synthetic video"));
    await expectCode(readVideoEvidence(outsideVideo, { allowedRoots: [root] }), "outside_allowed_roots");
    const plain = await readImageEvidence(outside);
    assert.equal(plain.width, 90);
    const scoped = await readImageEvidence(inside, { allowedRoots: [root] });
    assert.equal(scoped.width, 80);
    await expectCode(readImageEvidence(inside, { allowedRoots: [root], maxBytes: 10 }), "file_too_large");
    const text = join(root, "notes.txt"); await writeFile(text, "plain text");
    await expectCode(readImageEvidence(text, { allowedRoots: [root] }), "unsupported_extension");
    const video = join(root, "clip.mp4"); await writeFile(video, Buffer.from("synthetic video"));
    await expectCode(readImageEvidence(video, { allowedRoots: [root] }), "unsupported_extension");
    const controller = new AbortController(); controller.abort();
    await expectCode(readImageEvidence(inside, { allowedRoots: [root], signal: controller.signal }), "aborted");
    const link = join(root, "escape.png");
    let linked = true;
    try { await symlink(outside, link, "file"); } catch (error) {
      if (error.code === "EPERM" || error.code === "EACCES" || error.code === "EINVAL") linked = false;
      else throw error;
    }
    if (linked) await expectCode(readImageEvidence(link, { allowedRoots: [root] }), "symlink_escape");
  });
});

test("formatEvidenceForModel emits compact JSON-safe evidence with explicit attempts and failures", async () => {
  await withTempDir(async (dir) => {
    const video = join(dir, "clip.mp4"); await writeFile(video, Buffer.from("synthetic video"));
    let frameNumber = 0;
    const { runner } = makeRunner((spec) => {
      if (spec.args.includes("-version")) return versionReply(spec);
      if (spec.command === "ffprobe") return ok(videoProbe());
      frameNumber++;
      if (frameNumber === 1) return fail("EPIPE", "frame exploded");
      return ok(jpegBytes(160, 90));
    });
    const evidence = await readVideoEvidence(video, {
      runner, maxFrames: 2, frameTimestampsSeconds: [1, 4],
      describeFrames: async () => ({ summary: "Two frames of a test clip.", frames: [{ index: 0, description: "Surviving frame" }] }),
      summarizeTimeline: () => ({ segments: [{ startSeconds: 0, endSeconds: 10, label: "whole clip" }] }),
    });
    assert.equal(evidence.frames.length, 1);
    assert.equal(typeof evidence.frames[0].dataBase64, "string");
    assert.equal(evidence.failures.some((item) => item.stage === "frame"), true);
    const formatted = formatEvidenceForModel(evidence);
    assert.equal(typeof formatted, "string");
    assert.equal(formatted.includes("dataBase64"), false);
    assert.equal(formatted.includes(String.fromCharCode(10)), false);
    const parsed = JSON.parse(formatted);
    assert.equal(parsed.kind, "video"); assert.equal(parsed.mime, "video/mp4");
    assert.equal(parsed.width, 1280); assert.equal(parsed.height, 720); assert.equal(parsed.durationSeconds, 10);
    assert.equal(parsed.description, "Two frames of a test clip.");
    assert.equal(parsed.frames.length, 1); assert.equal(parsed.frames[0].timestampSeconds, 4);
    assert.equal("dataBase64" in parsed.frames[0], false);
    assert.equal(parsed.timeline.durationSeconds, 10); assert.equal(parsed.timeline.segments[0].label, "whole clip");
    assert.equal(Array.isArray(parsed.attempts), true); assert.equal(parsed.attempts.length, 5);
    assert.equal(Array.isArray(parsed.failures), true); assert.equal(parsed.failures.some((item) => item.stage === "frame"), true);
    assert.equal(parsed.attempts.some((item) => item.stage === "frame" && item.ok === false), true);
    assert.equal(parsed.attempts.some((item) => item.stage === "describe_frames" && item.ok === true), true);
    const image = join(dir, "plain.png"); await writeFile(image, pngBytes(32, 24));
    const imageEvidence = await readImageEvidence(image);
    const parsedImage = JSON.parse(formatEvidenceForModel(imageEvidence));
    assert.deepEqual(Object.keys(parsedImage).sort(), ["attempts", "bytes", "failures", "height", "kind", "mime", "path", "width"]);
    assert.equal(parsedImage.kind, "image"); assert.equal(parsedImage.width, 32); assert.equal(parsedImage.height, 24);
    assert.equal("description" in parsedImage, false);
    assert.equal(parsedImage.failures[0].code, "no_vision_provider");
    assert.equal(parsedImage.attempts[0].tool, "header");
  });
});
