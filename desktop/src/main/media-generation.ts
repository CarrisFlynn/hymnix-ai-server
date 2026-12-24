/**
 * Self-contained image / video generation core for Hymnix AI Orbit (no deps, no file writes, injected fetch).
 * Budgets: <=4 images, exactly 1 video job; bounded prompts/durations/polling. Endpoints: http/https only, https
 * required whenever auth material is present except loopback http. Retries: images retry one HTTP 5xx once by
 * default; video submit never retries unless retryServerErrors/retryNonIdempotent opt in; video poll retries
 * 5xx/timeout/network within poll bounds; 401/403/429 never retry; timeouts are never retried blindly.
 */
export type ProviderErrorCategory = "provider_unconfigured" | "validation" | "auth" | "rate_limit" | "timeout" | "server" | "client" | "network" | "invalid_response" | "job_failed" | "poll_exhausted" | "aborted" | "unknown";
const ERROR_CATEGORIES: readonly ProviderErrorCategory[] = ["provider_unconfigured", "validation", "auth", "rate_limit", "timeout", "server", "client", "network", "invalid_response", "job_failed", "poll_exhausted", "aborted", "unknown"];
export type FetchRequestInit = { method: string; headers: Record<string, string>; body?: string | FormData; signal: AbortSignal };
export type FetchResponseLike = { ok?: boolean; status?: number; statusText?: string; text: () => Promise<string> };
export type FetchLike = (url: string, init: FetchRequestInit) => Promise<FetchResponseLike>;
export const OPENAI_IMAGE_PROVIDER_KIND = "openai-image", MINIMAX_IMAGE_PROVIDER_KIND = "minimax-image", DASHSCOPE_IMAGE_PROVIDER_KIND = "dashscope-sync-image", DASHSCOPE_ASYNC_IMAGE_PROVIDER_KIND = "dashscope-async-image", ASYNC_VIDEO_PROVIDER_KIND = "async-video";
export const MAX_PROMPT_LENGTH = 8000, MAX_IMAGES_PER_CALL = 4, MAX_VIDEO_JOBS_PER_CALL = 1, MIN_IMAGE_DIMENSION = 64, MAX_IMAGE_DIMENSION = 4096, DEFAULT_IMAGE_SIZE = "1024x1024";
export const DEFAULT_IMAGE_SIZES: readonly string[] = ["256x256", "512x512", "1024x1024", "1024x1536", "1536x1024", "1024x1792", "1792x1024"];
export const MAX_REFERENCE_IMAGE_BYTES = 8 * 1024 * 1024, MAX_REFERENCE_IMAGES = 4;
export type ReferenceImageMime = "image/png" | "image/jpeg" | "image/webp";
export const REFERENCE_IMAGE_MIME_TYPES: readonly ReferenceImageMime[] = ["image/png", "image/jpeg", "image/webp"];
export const MIN_VIDEO_DURATION_SECONDS = 1, MAX_VIDEO_DURATION_SECONDS = 30, DEFAULT_VIDEO_DURATION_SECONDS = 5;
export const DEFAULT_VIDEO_SIZES: readonly string[] = ["1280x720", "720x1280", "1920x1080", "1080x1920", "1024x1024", "1024x1792", "1792x1024"];
export const DEFAULT_VIDEO_ASPECT_RATIOS: readonly string[] = ["16:9", "9:16", "1:1", "4:3", "3:4", "3:2", "2:3", "21:9"];
export const DEFAULT_TIMEOUT_MS = 60_000, MAX_TIMEOUT_MS = 300_000, DEFAULT_POLL_MAX_ATTEMPTS = 60, MAX_POLL_ATTEMPTS = 120, DEFAULT_POLL_INTERVAL_MS = 2_000, MAX_POLL_INTERVAL_MS = 30_000, DEFAULT_POLL_MAX_TOTAL_MS = 300_000, MAX_POLL_MAX_TOTAL_MS = 600_000;
export type VideoRequestFieldNames = { model?: string; prompt?: string; duration?: string; size?: string; aspectRatio?: string; firstFrame?: string; lastFrame?: string };
export type VideoResponseFieldNames = { jobId?: string; status?: string; videoUrl?: string; error?: string; fileId?: string; downloadUrl?: string };
export type VideoStatusValueSets = { queued?: readonly string[]; processing?: readonly string[]; succeeded?: readonly string[]; failed?: readonly string[] };
export type VideoProtocolConfig = { submitUrl?: string; pollUrl?: string; fileRetrieveUrl?: string; allowedSizes?: readonly string[]; requestFields?: VideoRequestFieldNames; responseFields?: VideoResponseFieldNames; statusValues?: VideoStatusValueSets };
export type ResolvedVideoProtocol = { submitUrl: string; pollUrl: string; fileRetrieveUrl: string; allowedSizes: readonly string[]; requestFields: { model: string; prompt: string; duration: string; size: string; aspectRatio: string; firstFrame: string; lastFrame: string }; responseFields: { jobId: string; status: string; videoUrl: string; error: string; fileId: string; downloadUrl: string }; statusValues: { queued: string[]; processing: string[]; succeeded: string[]; failed: string[] } };
export type ProviderConfig = { id: string; kind: string; baseUrl: string; apiKey?: string; model?: string; headers?: Record<string, string>; requiresApiKey?: boolean; imageUrl?: string; imageEditUrl?: string; allowedSizes?: readonly string[]; video?: VideoProtocolConfig; minimaxVideo?: boolean; dashscopeVideo?: boolean };
export type ImageOutput = "data-url" | "url";
export type ImageResponseFormat = "b64_json" | "url";
export type ReferenceImage = { dataUrl: string; name?: string };
export type ImageRequest = { prompt: string; model?: string; count?: number; size?: string; output?: ImageOutput; responseFormat?: ImageResponseFormat; quality?: string; style?: string; referenceImage?: ReferenceImage; referenceImages?: ReferenceImage[] };
export type VideoRequest = { prompt: string; model?: string; durationSeconds?: number; size?: string; aspectRatio?: string; count?: number; firstFrame?: ReferenceImage; lastFrame?: ReferenceImage };
export type PollOptions = { maxAttempts?: number; intervalMs?: number; maxTotalMs?: number };
export type SleepLike = (ms: number, signal?: AbortSignal) => Promise<void>;
export type CommonOptions = { provider: ProviderConfig; fetch?: FetchLike; timeoutMs?: number; signal?: AbortSignal; now?: () => number; sleep?: SleepLike; retryServerErrors?: boolean; retryNonIdempotent?: boolean };
export type ImageOptions = CommonOptions & { allowedSizes?: readonly string[]; poll?: PollOptions };
export type VideoOptions = CommonOptions & { poll?: PollOptions };
export type VideoJobStatus = "queued" | "processing" | "succeeded" | "failed" | "unknown";
export type ProviderAttempt = { phase: "image" | "submit" | "poll"; attempt: number; method: "GET" | "POST"; url: string; outcome: "success" | "pending" | "failure"; status?: number; category?: ProviderErrorCategory; message?: string; jobStatus?: VideoJobStatus; durationMs: number };
export type ProviderAttemptError = { phase: "image" | "submit" | "poll"; attempt: number; category: ProviderErrorCategory; message: string; status?: number; code?: string };
export type MediaErrorInfo = { category: ProviderErrorCategory; message: string; status?: number; code?: string };
export type GeneratedImage = { index: number; source: "b64_json" | "url"; mimeType: string; dataUrl?: string; b64Json?: string; url?: string; revisedPrompt?: string; path?: string };
export type VideoStatusParse = { status: VideoJobStatus; rawStatus: string; videoUrl?: string; fileId?: string; error?: string };
export type VideoSubmitParse = VideoStatusParse & { jobId: string };
export type ImageSuccess = { ok: true; kind: "image"; providerId: string; model: string; images: GeneratedImage[]; attempts: ProviderAttempt[]; errors: ProviderAttemptError[] };
export type ImageFailure = { ok: false; kind: "image"; providerId: string; model: string | null; images: GeneratedImage[]; attempts: ProviderAttempt[]; errors: ProviderAttemptError[]; error: MediaErrorInfo };
export type ImageGenerationResult = ImageSuccess | ImageFailure;
export type VideoSuccess = { ok: true; kind: "video"; providerId: string; model: string; jobId: string; status: "succeeded"; videoUrl: string; polls: number; attempts: ProviderAttempt[]; errors: ProviderAttemptError[] };
export type VideoFailure = { ok: false; kind: "video"; providerId: string; model: string | null; jobId?: string; status?: VideoJobStatus; polls: number; attempts: ProviderAttempt[]; errors: ProviderAttemptError[]; error: MediaErrorInfo };
export type VideoGenerationResult = VideoSuccess | VideoFailure;
export type ValidationResult = { ok: boolean; errors: string[] };
export type ProviderHttpRequest = { url: string; method: "GET" | "POST"; headers: Record<string, string>; body?: string | FormData };
export type ImageParseOptions = { maxItems?: number; preferUrl?: boolean };
export type EndpointOptions = { hasApiKey?: boolean };
export class ProviderError extends Error {
  readonly category: ProviderErrorCategory;
  readonly status?: number;
  readonly code?: string;
  constructor(category: ProviderErrorCategory, message: string, details: { status?: number; code?: string } = {}) {
    super(message); this.name = "ProviderError"; this.category = category;
    if (details.status !== undefined) this.status = details.status;
    if (details.code !== undefined) this.code = details.code;
  }
}
type Issue = { category: ProviderErrorCategory; code: string; message: string };
type PollBudget = { maxAttempts: number; intervalMs: number; maxTotalMs: number };
type JsonFailure = { ok: false; status?: number; category: ProviderErrorCategory; message: string; http5xx?: boolean };
type JsonOutcome = { ok: true; status: number; payload: unknown } | JsonFailure;
function isRecord(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === "object" && !Array.isArray(value); }
function cleanString(value: unknown): string { return typeof value === "string" ? value.trim() : ""; }
function issue(category: ProviderErrorCategory, code: string, message: string): Issue { return { category, code, message }; }
function issueToError(item: Issue): ProviderError { return new ProviderError(item.category, item.message, { code: item.code }); }
function clipText(value: string, max = 400): string {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  return text.length > max ? text.slice(0, Math.max(0, max - 3)) + "..." : text;
}
function redactSecrets(text: string, secrets: readonly string[] = []): string {
  let out = String(text || ""); for (const secret of secrets) if (secret) out = out.split(secret).join("[redacted]"); return out;
}
function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : isRecord(error) && typeof error.message === "string" ? error.message : error === undefined ? "" : String(error);
}
function isAbortError(error: unknown): boolean { return isRecord(error) && (error.name === "AbortError" || error.name === "TimeoutError" || error.code === "ABORT_ERR"); }
function parseJsonText(text: string): { ok: true; value: unknown } | { ok: false } { try { return { ok: true, value: JSON.parse(text) }; } catch { return { ok: false }; } }
function extractErrorMessage(value: unknown, fallback = ""): string {
  if (typeof value === "string") return clipText(value, 400) || fallback;
  if (!isRecord(value)) return fallback;
  for (const candidate of [value.error, value.message, value.detail, value.error_description]) {
    if (typeof candidate === "string" && candidate.trim()) return clipText(candidate, 400);
    if (isRecord(candidate)) for (const key of ["message", "msg", "detail", "code"]) { const nested = candidate[key]; if (typeof nested === "string" && nested.trim()) return clipText(nested, 400); }
  }
  return fallback;
}
function classifyHttpStatus(status: number): ProviderErrorCategory {
  if (status === 401 || status === 403) return "auth";
  return status === 429 ? "rate_limit" : status === 408 ? "timeout" : status >= 500 ? "server" : status >= 400 ? "client" : "unknown";
}
export function classifyProviderError(input: unknown): ProviderErrorCategory {
  if (typeof input === "number") return classifyHttpStatus(input);
  if (input instanceof ProviderError) return input.category;
  if (typeof input === "string") {
    const code = /\b(?:http|status)\s*[:=]?\s*(\d{3})\b/i.exec(input);
    if (code) return classifyHttpStatus(Number(code[1]));
    if (/timed?\s*out|timeout/i.test(input)) return "timeout";
    if (/abort/i.test(input)) return "aborted";
    return /network|fetch failed|econn|enotfound/i.test(input) ? "network" : "unknown";
  }
  if (!isRecord(input)) return "unknown";
  if (typeof input.category === "string" && ERROR_CATEGORIES.includes(input.category as ProviderErrorCategory)) return input.category as ProviderErrorCategory;
  const status = typeof input.status === "number" ? input.status : typeof input.statusCode === "number" ? input.statusCode : undefined;
  if (status !== undefined) return classifyHttpStatus(status);
  const name = typeof input.name === "string" ? input.name : "", code = typeof input.code === "string" ? input.code : "", message = typeof input.message === "string" ? input.message : "";
  if (name === "TimeoutError" || code === "ETIMEDOUT" || code === "UND_ERR_HEADERS_TIMEOUT" || /timed?\s*out|timeout/i.test(message)) return "timeout";
  if (name === "AbortError" || code === "ABORT_ERR" || /abort/i.test(message)) return "aborted";
  const embedded = /\b(?:http|status)\s*[:=]?\s*(\d{3})\b/i.exec(message);
  if (embedded) return classifyHttpStatus(Number(embedded[1]));
  if (/network|fetch failed|ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN/i.test(message) || ["ECONNREFUSED", "ECONNRESET", "ENOTFOUND", "EAI_AGAIN", "UND_ERR_CONNECT_TIMEOUT"].includes(code)) return "network";
  return "unknown";
}
function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host === "::1") return true;
  const parts = host.split("."); return parts.length === 4 && parts[0] === "127" && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255);
}
function parseEndpointUrl(raw: string, label: string): URL {
  let url: URL;
  try { url = new URL(raw); } catch { throw new ProviderError("validation", label + " is not a valid absolute URL.", { code: "invalid_endpoint" }); }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new ProviderError("validation", label + " must use http or https.", { code: "unsupported_protocol" });
  if (url.username || url.password) throw new ProviderError("validation", label + " must not contain embedded credentials.", { code: "credentials_in_url" });
  if (!url.hostname) throw new ProviderError("validation", label + " must include a host.", { code: "invalid_endpoint" });
  return url;
}
export function buildEndpointUrl(baseUrl: string, pathOrUrl = "", options: EndpointOptions = {}): string {
  const baseRaw = typeof baseUrl === "string" ? baseUrl.trim() : "";
  if (!baseRaw) throw new ProviderError("provider_unconfigured", "provider.baseUrl is required.", { code: "missing_base_url" });
  const base = parseEndpointUrl(baseRaw, "baseUrl"), template = typeof pathOrUrl === "string" ? pathOrUrl.trim() : "";
  const candidate = !template ? base.toString() : /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(template) ? template : base.origin + base.pathname.replace(/\/+$/, "") + "/" + template.replace(/^\/+/, "");
  const resolved = parseEndpointUrl(candidate, "endpoint URL");
  if (options.hasApiKey === true && resolved.protocol === "http:" && !isLoopbackHost(resolved.hostname)) throw new ProviderError("validation", "HTTPS is required when an API key or auth header is configured (http is allowed only for loopback hosts).", { code: "insecure_endpoint" });
  return resolved.toString();
}
function expandEndpointTemplate(template: string, tokens: Record<string, string | undefined>): string {
  return template.replace(/\{([a-zA-Z][a-zA-Z0-9]*)\}/g, (whole, name: string) => {
    const value = tokens[name]; if (value === undefined) return whole;
    return name === "baseUrl" ? String(value).replace(/\/+$/, "") : encodeURIComponent(value);
  });
}
function hasAuthMaterial(provider: Partial<ProviderConfig>): boolean {
  if (cleanString(provider.apiKey)) return true;
  return isRecord(provider.headers) && Object.keys(provider.headers).some((name) => ["authorization", "proxy-authorization", "x-api-key", "api-key"].includes(name.toLowerCase()));
}
function secretsOf(provider: ProviderConfig): string[] {
  const secrets: string[] = [];
  const key = cleanString(provider.apiKey);
  if (key) secrets.push(key);
  if (isRecord(provider.headers)) for (const [name, value] of Object.entries(provider.headers)) {
    if (typeof value === "string" && value && ["authorization", "proxy-authorization", "x-api-key", "api-key"].includes(name.toLowerCase())) {
      secrets.push(value);
      const token = value.replace(/^Bearer\s+/i, "").trim();
      if (token && token !== value) secrets.push(token);
    }
  }
  return secrets;
}
function buildHeaders(provider: ProviderConfig, jsonBody: boolean, omitContentType = false): Record<string, string> {
  const headers: Record<string, string> = {};
  if (jsonBody) headers["Content-Type"] = "application/json";
  headers["Accept"] = "application/json";
  const extras = isRecord(provider.headers) ? provider.headers : {};
  const apiKey = cleanString(provider.apiKey);
  if (apiKey && !Object.keys(extras).some((name) => name.toLowerCase() === "authorization")) headers["Authorization"] = "Bearer " + apiKey;
  for (const [rawName, rawValue] of Object.entries(extras)) {
    const name = rawName.trim();
    const value = typeof rawValue === "string" ? rawValue : "";
    if (!name || /[\r\n]/.test(name) || /[\r\n]/.test(value)) throw new ProviderError("validation", "provider.headers contains an invalid header name or value.", { code: "invalid_headers" });
    if (omitContentType && name.toLowerCase() === "content-type") continue;
    for (const existing of Object.keys(headers)) if (existing.toLowerCase() === name.toLowerCase()) delete headers[existing];
    headers[name] = value;
  }
  return headers;
}
function readAllowedSizes(primary: unknown, fallback: unknown, defaults: readonly string[]): readonly string[] {
  const list = Array.isArray(primary) && primary.length ? primary : Array.isArray(fallback) && fallback.length ? fallback : defaults;
  const cleaned = list.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((item) => item.trim());
  return cleaned.length ? cleaned : defaults;
}
function promptIssue(value: unknown): Issue | null {
  if (typeof value !== "string" || !value.trim()) return issue("validation", "prompt_required", "prompt must be a non-empty string.");
  if (value.trim().length > MAX_PROMPT_LENGTH) return issue("validation", "prompt_too_long", "prompt exceeds the " + MAX_PROMPT_LENGTH + "-character limit.");
  return null;
}
function modelIssue(value: unknown): Issue | null {
  if (value === undefined) return null;
  return typeof value !== "string" || !value.trim() || value.trim().length > 128 ? issue("validation", "model_invalid", "model must be a non-empty string of at most 128 characters.") : null;
}
function sizeIssue(raw: unknown, allowed: readonly string[], label: string): Issue | null {
  const size = typeof raw === "string" ? raw.trim() : "";
  const match = /^(\d{1,5})x(\d{1,5})$/.exec(size);
  if (!match) return issue("validation", "size_invalid", label + ' size must look like "' + (label === "image" ? "1024x1024" : "1280x720") + '".');
  const width = Number(match[1]), height = Number(match[2]);
  if (width < MIN_IMAGE_DIMENSION || height < MIN_IMAGE_DIMENSION || width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION) return issue("validation", "size_out_of_bounds", label + " size must keep each side between " + MIN_IMAGE_DIMENSION + " and " + MAX_IMAGE_DIMENSION + " pixels.");
  return allowed.includes(size) ? null : issue("validation", "size_not_allowed", label + ' size "' + size + '" is not in the allowed size list.');
}
type ParsedReferenceImage = { mimeType: ReferenceImageMime; bytes: Buffer; filename: string };
function sanitizeReferenceFilename(raw: unknown, mimeType: ReferenceImageMime): string {
  const extension = mimeType === "image/jpeg" ? ".jpg" : mimeType === "image/webp" ? ".webp" : ".png";
  const fallback = "reference" + extension;
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text) return fallback;
  const base = text.replace(/\\/g, "/").split("/").pop() || "";
  const cleaned = base.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^\.+/, "").replace(/_+/g, "_").slice(0, 80);
  if (!cleaned) return fallback;
  const dot = cleaned.lastIndexOf(".");
  const stem = dot > 0 ? cleaned.slice(0, dot) : cleaned;
  return (stem || "reference") + extension;
}
function parseReferenceImage(value: unknown, label = "referenceImage"): { value?: ParsedReferenceImage; issue?: Issue } {
  if (!isRecord(value)) return { issue: issue("validation", "reference_image_invalid", label + " must be an object with a dataUrl string.") };
  const dataUrl = typeof value.dataUrl === "string" ? value.dataUrl.trim() : "";
  if (!dataUrl) return { issue: issue("validation", "reference_image_invalid", label + ".dataUrl must be a non-empty image data URL.") };
  const match = /^data:([^;,]+);base64,([\s\S]*)$/i.exec(dataUrl);
  if (!match) return { issue: issue("validation", "reference_image_invalid", label + ".dataUrl must be a base64 image data URL.") };
  const mimeType = match[1].trim().toLowerCase();
  if (!REFERENCE_IMAGE_MIME_TYPES.includes(mimeType as ReferenceImageMime)) return { issue: issue("validation", "reference_image_unsupported_type", label + " must be a PNG, JPEG, or WebP image data URL.") };
  const base64 = match[2].replace(/\s+/g, "");
  if (!base64) return { issue: issue("validation", "reference_image_empty", label + ".dataUrl contains no image data.") };
  if (base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return { issue: issue("validation", "reference_image_invalid_base64", label + ".dataUrl contains invalid base64 image data.") };
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  if ((base64.length / 4) * 3 - padding > MAX_REFERENCE_IMAGE_BYTES) return { issue: issue("validation", "reference_image_too_large", label + " exceeds the 8 MB limit.") };
  const bytes = Buffer.from(base64, "base64");
  if (!bytes.length) return { issue: issue("validation", "reference_image_empty", label + ".dataUrl contains no image data.") };
  if (bytes.length > MAX_REFERENCE_IMAGE_BYTES) return { issue: issue("validation", "reference_image_too_large", label + " exceeds the 8 MB limit.") };
  return { value: { mimeType: mimeType as ReferenceImageMime, bytes, filename: sanitizeReferenceFilename(value.name, mimeType as ReferenceImageMime) } };
}
function collectImageRequestIssues(request: unknown, allowed: readonly string[]): Issue[] {
  if (!isRecord(request)) return [issue("validation", "request_invalid", "Image request must be an object.")];
  const issues: Issue[] = [], output = request.output, format = request.responseFormat, count = request.count === undefined ? 1 : request.count;
  const prompt = promptIssue(request.prompt), size = sizeIssue(request.size === undefined ? DEFAULT_IMAGE_SIZE : request.size, allowed, "image"), model = modelIssue(request.model);
  if (prompt) issues.push(prompt);
  if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > MAX_IMAGES_PER_CALL) issues.push(issue("validation", "count_invalid", "count must be an integer from 1 to " + MAX_IMAGES_PER_CALL + "."));
  if (size) issues.push(size);
  if (output !== undefined && output !== "data-url" && output !== "url") issues.push(issue("validation", "output_invalid", 'output must be "data-url" or "url".'));
  if (format !== undefined && format !== "b64_json" && format !== "url") issues.push(issue("validation", "response_format_invalid", 'responseFormat must be "b64_json" or "url".'));
  if ((output === "data-url" && format === "url") || (output === "url" && format === "b64_json")) issues.push(issue("validation", "conflicting_output", "output and responseFormat ask for different image encodings; omit one or align them."));
  if (model) issues.push(model);
  if (request.referenceImage !== undefined) { const reference = parseReferenceImage(request.referenceImage); if (reference.issue) issues.push(reference.issue); }
  let referenceCount = request.referenceImage !== undefined ? 1 : 0;
  if (request.referenceImages !== undefined) {
    if (!Array.isArray(request.referenceImages) || request.referenceImages.length < 1) issues.push(issue("validation", "reference_images_invalid", "referenceImages must be a non-empty array."));
    else {
      referenceCount += request.referenceImages.length;
      for (let index = 0; index < request.referenceImages.length; index += 1) {
        const reference = parseReferenceImage(request.referenceImages[index], "referenceImages[" + index + "]");
        if (reference.issue) issues.push(reference.issue);
      }
    }
  }
  if (referenceCount > MAX_REFERENCE_IMAGES) issues.push(issue("validation", "too_many_reference_images", "At most " + MAX_REFERENCE_IMAGES + " reference images are supported."));
  for (const field of ["quality", "style"] as const) { const value = request[field]; if (value !== undefined && (typeof value !== "string" || !value.trim() || value.trim().length > 64)) issues.push(issue("validation", field + "_invalid", field + " must be a non-empty string of at most 64 characters.")); }
  return issues;
}
function collectVideoRequestIssues(request: unknown, allowed: readonly string[]): Issue[] {
  if (!isRecord(request)) return [issue("validation", "request_invalid", "Video request must be an object.")];
  const issues: Issue[] = [], prompt = promptIssue(request.prompt), model = modelIssue(request.model);
  if (prompt) issues.push(prompt);
  if (request.count !== undefined && request.count !== 1) issues.push(issue("validation", "video_single_job", "generateVideo submits exactly " + MAX_VIDEO_JOBS_PER_CALL + " video job per call (count must be 1)."));
  if (request.durationSeconds !== undefined) { const d = request.durationSeconds; if (typeof d !== "number" || !Number.isInteger(d) || d < MIN_VIDEO_DURATION_SECONDS || d > MAX_VIDEO_DURATION_SECONDS) issues.push(issue("validation", "duration_invalid", "durationSeconds must be an integer from " + MIN_VIDEO_DURATION_SECONDS + " to " + MAX_VIDEO_DURATION_SECONDS + ".")); }
  if (request.size !== undefined) { const size = sizeIssue(request.size, allowed, "video"); if (size) issues.push(size); }
  if (request.aspectRatio !== undefined && (typeof request.aspectRatio !== "string" || !DEFAULT_VIDEO_ASPECT_RATIOS.includes(request.aspectRatio.trim()))) issues.push(issue("validation", "aspect_ratio_invalid", "aspectRatio must be one of: " + DEFAULT_VIDEO_ASPECT_RATIOS.join(", ") + "."));
  if (model) issues.push(model);
  if (request.firstFrame !== undefined) { const frame = parseReferenceImage(request.firstFrame, "firstFrame"); if (frame.issue) issues.push(frame.issue); }
  if (request.lastFrame !== undefined) { const frame = parseReferenceImage(request.lastFrame, "lastFrame"); if (frame.issue) issues.push(frame.issue); }
  return issues;
}
export function validateImageRequest(request: unknown, options: { provider?: ProviderConfig; allowedSizes?: readonly string[] } = {}): ValidationResult {
  const issues = collectImageRequestIssues(request, readAllowedSizes(options.allowedSizes, options.provider?.allowedSizes, DEFAULT_IMAGE_SIZES));
  return { ok: issues.length === 0, errors: issues.map((item) => item.message) };
}
export function validateVideoRequest(request: unknown, options: { provider?: ProviderConfig } = {}): ValidationResult {
  const issues = collectVideoRequestIssues(request, resolveVideoProtocol(isRecord(options.provider) ? options.provider.video : undefined).allowedSizes);
  return { ok: issues.length === 0, errors: issues.map((item) => item.message) };
}
function preflight(provider: unknown, kind: string, modelOverride: unknown): { issues: Issue[]; provider: ProviderConfig | null; model: string | null } {
  if (!isRecord(provider)) return { issues: [issue("provider_unconfigured", "missing_provider", "A provider configuration is required.")], provider: null, model: null };
  const p = provider, issues: Issue[] = [];
  if (typeof p.id !== "string" || !p.id.trim()) issues.push(issue("provider_unconfigured", "missing_provider_id", "provider.id is required."));
  if (typeof p.kind !== "string" || !p.kind.trim()) issues.push(issue("provider_unconfigured", "missing_provider_kind", "provider.kind is required."));
  else if (p.kind !== kind) issues.push(issue("provider_unconfigured", "provider_kind_mismatch", 'Provider kind "' + String(p.kind) + '" cannot be used for ' + kind + "."));
  if (typeof p.baseUrl !== "string" || !p.baseUrl.trim()) issues.push(issue("provider_unconfigured", "missing_base_url", "provider.baseUrl is required."));
  if (p.requiresApiKey !== false && !cleanString(p.apiKey)) issues.push(issue("provider_unconfigured", "missing_api_key", "provider.apiKey is required unless provider.requiresApiKey is false."));
  else if (p.apiKey !== undefined && typeof p.apiKey !== "string") issues.push(issue("validation", "invalid_api_key", "provider.apiKey must be a string when present."));
  if (p.headers !== undefined && (!isRecord(p.headers) || Object.entries(p.headers).some(([name, value]) => !name.trim() || /[\r\n]/.test(name) || typeof value !== "string" || /[\r\n]/.test(value)))) issues.push(issue("validation", "invalid_headers", "provider.headers must be a plain object of valid string header names/values."));
  let model: string | null = null;
  const invalidModel = issue("validation", "model_invalid", "model must be a non-empty string of at most 128 characters.");
  if (modelOverride !== undefined) { if (typeof modelOverride !== "string" || !modelOverride.trim() || modelOverride.trim().length > 128) issues.push(invalidModel); else model = modelOverride.trim(); }
  else if (typeof p.model !== "string" || !p.model.trim()) issues.push(issue("provider_unconfigured", "missing_model", "A model is required (set provider.model or request.model)."));
  else if (p.model.trim().length > 128) issues.push(invalidModel); else model = p.model.trim();
  return { issues, provider: provider as unknown as ProviderConfig, model };
}
function normalizeTimeout(raw: unknown): { value: number; issue: Issue | null } {
  if (raw === undefined) return { value: DEFAULT_TIMEOUT_MS, issue: null };
  return typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? { value: Math.min(raw, MAX_TIMEOUT_MS), issue: null } : { value: DEFAULT_TIMEOUT_MS, issue: issue("validation", "timeout_invalid", "options.timeoutMs must be a positive number.") };
}
function normalizePollOptions(raw: unknown): { value: PollBudget; issue: Issue | null } {
  const value: PollBudget = { maxAttempts: DEFAULT_POLL_MAX_ATTEMPTS, intervalMs: DEFAULT_POLL_INTERVAL_MS, maxTotalMs: DEFAULT_POLL_MAX_TOTAL_MS };
  if (raw === undefined) return { value, issue: null };
  if (!isRecord(raw)) return { value, issue: issue("validation", "poll_invalid", "options.poll must be an object.") };
  if (raw.maxAttempts !== undefined) { if (typeof raw.maxAttempts !== "number" || !Number.isInteger(raw.maxAttempts) || raw.maxAttempts < 1) return { value, issue: issue("validation", "poll_attempts_invalid", "options.poll.maxAttempts must be a positive integer.") }; value.maxAttempts = Math.min(raw.maxAttempts, MAX_POLL_ATTEMPTS); }
  if (raw.intervalMs !== undefined) { if (typeof raw.intervalMs !== "number" || !Number.isFinite(raw.intervalMs) || raw.intervalMs <= 0) return { value, issue: issue("validation", "poll_interval_invalid", "options.poll.intervalMs must be a positive number.") }; value.intervalMs = Math.min(raw.intervalMs, MAX_POLL_INTERVAL_MS); }
  if (raw.maxTotalMs !== undefined) { if (typeof raw.maxTotalMs !== "number" || !Number.isFinite(raw.maxTotalMs) || raw.maxTotalMs <= 0) return { value, issue: issue("validation", "poll_budget_invalid", "options.poll.maxTotalMs must be a positive number.") }; value.maxTotalMs = Math.min(raw.maxTotalMs, MAX_POLL_MAX_TOTAL_MS); }
  return { value, issue: null };
}
function resolveImageOutput(request: Record<string, unknown>): { output: ImageOutput; responseFormat: ImageResponseFormat } {
  let output: ImageOutput = request.output === "url" ? "url" : "data-url";
  let responseFormat: ImageResponseFormat = output === "url" ? "url" : "b64_json";
  if (request.responseFormat === "url" || request.responseFormat === "b64_json") { responseFormat = request.responseFormat; if (request.output === undefined) output = responseFormat === "url" ? "url" : "data-url"; }
  return { output, responseFormat };
}
const MINIMAX_IMAGE_ASPECT_RATIOS = ["1:1", "16:9", "4:3", "3:2", "2:3", "3:4", "9:16", "21:9"] as const;
export function minimaxAspectRatio(size: string): string {
  const match = /^(\d+)x(\d+)$/i.exec(String(size || "").trim());
  if (!match) return "1:1";
  const width = Number(match[1]), height = Number(match[2]);
  if (!(width > 0) || !(height > 0)) return "1:1";
  const ratio = width / height;
  let best: string = "1:1", bestDiff = Number.POSITIVE_INFINITY;
  for (const candidate of MINIMAX_IMAGE_ASPECT_RATIOS) {
    const [w, h] = candidate.split(":").map(Number);
    const diff = Math.abs(Math.log(ratio / (w / h)));
    if (diff < bestDiff) { best = candidate; bestDiff = diff; }
  }
  return best;
}
const DASHSCOPE_IMAGE_SIZES: ReadonlyArray<{ ratio: number; size: string }> = [
  { ratio: 1, size: "1280*1280" }, { ratio: 16 / 9, size: "1696*960" }, { ratio: 9 / 16, size: "960*1696" },
  { ratio: 4 / 3, size: "1472*1104" }, { ratio: 3 / 4, size: "1104*1472" }, { ratio: 3 / 2, size: "1536*1024" }, { ratio: 2 / 3, size: "1024*1536" },
];
export function dashscopeImageSize(size: string): string {
  const match = /^(\d+)x(\d+)$/i.exec(String(size || "").trim());
  if (!match) return "1280*1280";
  const width = Number(match[1]), height = Number(match[2]);
  if (!(width > 0) || !(height > 0)) return "1280*1280";
  const ratio = width / height;
  let best = DASHSCOPE_IMAGE_SIZES[0];
  let bestDiff = Number.POSITIVE_INFINITY;
  for (const candidate of DASHSCOPE_IMAGE_SIZES) {
    const diff = Math.abs(Math.log(ratio / candidate.ratio));
    if (diff < bestDiff) { best = candidate; bestDiff = diff; }
  }
  return best.size;
}
function dashscopeServicePath(baseUrl: string, suffix: string): string {
  try { const pathname = new URL(baseUrl).pathname.replace(/\/+$/, ""); return pathname.endsWith("/api/v1") ? "/" + suffix : "/api/v1/" + suffix; }
  catch { return "/api/v1/" + suffix; }
}
export function buildImageRequest(provider: ProviderConfig, request: ImageRequest, options: { allowedSizes?: readonly string[] } = {}): ProviderHttpRequest {
  const allowed = readAllowedSizes(options.allowedSizes, provider?.allowedSizes, DEFAULT_IMAGE_SIZES), record: Record<string, unknown> = isRecord(request) ? request as Record<string, unknown> : {};
  const minimax = provider?.kind === MINIMAX_IMAGE_PROVIDER_KIND, dashscopeAsync = provider?.kind === DASHSCOPE_ASYNC_IMAGE_PROVIDER_KIND, dashscope = provider?.kind === DASHSCOPE_IMAGE_PROVIDER_KIND;
  const expectedKind = minimax ? MINIMAX_IMAGE_PROVIDER_KIND : dashscopeAsync ? DASHSCOPE_ASYNC_IMAGE_PROVIDER_KIND : dashscope ? DASHSCOPE_IMAGE_PROVIDER_KIND : OPENAI_IMAGE_PROVIDER_KIND;
  const pre = preflight(provider, expectedKind, record.model), issues = [...collectImageRequestIssues(request, allowed), ...pre.issues];
  if (issues.length || !pre.model) throw issueToError(issues[0] ?? issue("provider_unconfigured", "missing_model", "A model is required."));
  const reference = record.referenceImage !== undefined ? parseReferenceImage(record.referenceImage) : null;
  if (reference?.issue) throw issueToError(reference.issue);
  const references: ParsedReferenceImage[] = [];
  if (reference?.value) references.push(reference.value);
  if (Array.isArray(record.referenceImages)) {
    for (const rawRef of record.referenceImages) {
      const parsedRef = parseReferenceImage(rawRef, "referenceImages");
      if (parsedRef.issue) throw issueToError(parsedRef.issue);
      if (parsedRef.value) references.push(parsedRef.value);
    }
  }
  if (references.length > MAX_REFERENCE_IMAGES) throw issueToError(issue("validation", "too_many_reference_images", "At most " + MAX_REFERENCE_IMAGES + " reference images are supported."));
  const output = resolveImageOutput(record), model = pre.model, prompt = String(record.prompt).trim(), count = record.count === undefined ? 1 : record.count, size = record.size === undefined ? DEFAULT_IMAGE_SIZE : String(record.size).trim();
  if (dashscopeAsync) {
    if (references.length) throw issueToError(issue("validation", "dashscope_reference_unsupported", "DashScope async image generation does not accept referenceImages."));
    const payload = { model, input: { prompt }, parameters: { size: dashscopeImageSize(size), n: count, prompt_extend: true, watermark: false } };
    const url = buildEndpointUrl(provider.baseUrl, dashscopeServicePath(provider.baseUrl, "services/aigc/text2image/image-synthesis"), { hasApiKey: hasAuthMaterial(provider) });
    const headers = buildHeaders(provider, true);
    headers["X-DashScope-Async"] = "enable";
    return { url, method: "POST", headers, body: JSON.stringify(payload) };
  }
  if (dashscope) {
    const qwenSync = /^qwen-image-(?:max|2)/i.test(model);
    const wanImageEdit = /^wan2\.6-image/i.test(model);
    if (references.length && !qwenSync && !wanImageEdit) throw issueToError(issue("validation", "dashscope_reference_unsupported", "DashScope Wan sync text-to-image does not accept referenceImages."));
    const images = references.map((item) => ({ image: "data:" + item.mimeType + ";base64," + Buffer.from(item.bytes).toString("base64") }));
    const content: Array<Record<string, string>> = wanImageEdit && references.length ? [{ text: prompt }, ...images] : [...images, { text: prompt }];
    const parameters: Record<string, unknown> = wanImageEdit
      ? { size: /^[124]K$/i.test(String(size || "").trim()) ? String(size).trim().toUpperCase() : dashscopeImageSize(size) === "1280*1280" ? "1K" : "2K", n: count, prompt_extend: true, watermark: false, enable_interleave: false }
      : { size: dashscopeImageSize(size), n: count, prompt_extend: true, watermark: false };
    const payload = { model, input: { messages: [{ role: "user", content }] }, parameters };
    const url = buildEndpointUrl(provider.baseUrl, dashscopeServicePath(provider.baseUrl, "services/aigc/multimodal-generation/generation"), { hasApiKey: hasAuthMaterial(provider) });
    return { url, method: "POST", headers: buildHeaders(provider, true), body: JSON.stringify(payload) };
  }
  if (minimax) {
    if (record.quality !== undefined || record.style !== undefined) throw issueToError(issue("validation", "minimax_field_unsupported", "MiniMax native image generation does not accept quality or style."));
    const payload: Record<string, unknown> = { model, prompt, aspect_ratio: minimaxAspectRatio(size), response_format: output.responseFormat === "url" ? "url" : "base64", n: count, prompt_optimizer: true };
    if (references.length > 1) throw issueToError(issue("validation", "minimax_multiple_references_unsupported", "MiniMax image generation accepts at most one reference image in this integration."));
    if (references[0]) {
      const dataUrl = "data:" + references[0].mimeType + ";base64," + Buffer.from(references[0].bytes).toString("base64");
      payload.subject_reference = [{ type: "character", image_file: dataUrl }];
    }
    const template = typeof provider.imageUrl === "string" && provider.imageUrl.trim() ? provider.imageUrl.trim() : "/image_generation";
    const url = buildEndpointUrl(provider.baseUrl, expandEndpointTemplate(template, { baseUrl: provider.baseUrl, model }), { hasApiKey: hasAuthMaterial(provider) });
    return { url, method: "POST", headers: buildHeaders(provider, true), body: JSON.stringify(payload) };
  }
  const template = references.length
    ? (typeof provider.imageEditUrl === "string" && provider.imageEditUrl.trim() ? provider.imageEditUrl.trim() : "/images/edits")
    : (typeof provider.imageUrl === "string" && provider.imageUrl.trim() ? provider.imageUrl.trim() : "/images/generations");
  const url = buildEndpointUrl(provider.baseUrl, expandEndpointTemplate(template, { baseUrl: provider.baseUrl, model }), { hasApiKey: hasAuthMaterial(provider) });
  if (references.length) {
    const form = new FormData();
    form.append("model", model);
    form.append("prompt", prompt);
    form.append("n", String(count));
    form.append("size", String(size));
    form.append("response_format", output.responseFormat);
    if (record.quality !== undefined) form.append("quality", String(record.quality).trim());
    if (record.style !== undefined) form.append("style", String(record.style).trim());
    for (const item of references) {
      form.append(references.length > 1 ? "image[]" : "image", new Blob([Uint8Array.from(item.bytes)], { type: item.mimeType }), item.filename);
    }
    return { url, method: "POST", headers: buildHeaders(provider, false, true), body: form };
  }
  const payload: Record<string, unknown> = { model, prompt, n: count, size, response_format: output.responseFormat };
  if (record.quality !== undefined) payload.quality = String(record.quality).trim();
  if (record.style !== undefined) payload.style = String(record.style).trim();
  return { url, method: "POST", headers: buildHeaders(provider, true), body: JSON.stringify(payload) };
}
function defaultStatusValues(): { queued: string[]; processing: string[]; succeeded: string[]; failed: string[] } {
  return { queued: ["queued", "pending", "submitted", "created", "waiting", "starting"], processing: ["processing", "running", "in_progress", "generating", "rendering"], succeeded: ["succeeded", "success", "completed", "complete", "done", "finished"], failed: ["failed", "failure", "error", "cancelled", "canceled", "rejected", "expired"] };
}
export function resolveVideoProtocol(protocol?: VideoProtocolConfig): ResolvedVideoProtocol {
  const source = isRecord(protocol) ? protocol : {}, requestFields = isRecord(source.requestFields) ? source.requestFields : {}, responseFields = isRecord(source.responseFields) ? source.responseFields : {}, statusValues = isRecord(source.statusValues) ? source.statusValues : {}, defaults = defaultStatusValues();
  const list = (value: unknown, fallback: string[]): string[] => { if (!Array.isArray(value)) return fallback; const cleaned = value.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((item) => item.trim().toLowerCase()); return cleaned.length ? cleaned : fallback; };
  const sizes = Array.isArray(source.allowedSizes) ? source.allowedSizes.filter((item: unknown): item is string => typeof item === "string" && item.trim().length > 0).map((item: string) => item.trim()) : [];
  return {
    submitUrl: cleanString(source.submitUrl) || "/videos/generations", pollUrl: cleanString(source.pollUrl) || "/videos/generations/{jobId}", fileRetrieveUrl: cleanString(source.fileRetrieveUrl) || "", allowedSizes: sizes.length ? sizes : DEFAULT_VIDEO_SIZES,
    requestFields: { model: cleanString(requestFields.model) || "model", prompt: cleanString(requestFields.prompt) || "prompt", duration: cleanString(requestFields.duration) || "duration", size: cleanString(requestFields.size) || "size", aspectRatio: cleanString(requestFields.aspectRatio) || "aspect_ratio", firstFrame: cleanString(requestFields.firstFrame) || "first_frame", lastFrame: cleanString(requestFields.lastFrame) || "last_frame" },
    responseFields: { jobId: cleanString(responseFields.jobId) || "id", status: cleanString(responseFields.status) || "status", videoUrl: cleanString(responseFields.videoUrl) || "video_url", error: cleanString(responseFields.error) || "error", fileId: cleanString(responseFields.fileId) || "file_id", downloadUrl: cleanString(responseFields.downloadUrl) || "file.download_url" },
    statusValues: { queued: list(statusValues.queued, defaults.queued), processing: list(statusValues.processing, defaults.processing), succeeded: list(statusValues.succeeded, defaults.succeeded), failed: list(statusValues.failed, defaults.failed) },
  };
}
export function buildVideoSubmitRequest(provider: ProviderConfig, request: VideoRequest): ProviderHttpRequest {
  const protocol = resolveVideoProtocol(isRecord(provider) ? provider.video as VideoProtocolConfig | undefined : undefined), record: Record<string, unknown> = isRecord(request) ? request as Record<string, unknown> : {}, pre = preflight(provider, ASYNC_VIDEO_PROVIDER_KIND, record.model);
  const issues = [...collectVideoRequestIssues(request, protocol.allowedSizes), ...pre.issues];
  if (issues.length || !pre.model) throw issueToError(issues[0] ?? issue("provider_unconfigured", "missing_model", "A model is required."));
  const firstFrame = record.firstFrame !== undefined ? parseReferenceImage(record.firstFrame, "firstFrame") : null;
  if (firstFrame?.issue) throw issueToError(firstFrame.issue);
  const lastFrame = record.lastFrame !== undefined ? parseReferenceImage(record.lastFrame, "lastFrame") : null;
  if (lastFrame?.issue) throw issueToError(lastFrame.issue);
  if (provider.dashscopeVideo) {
    if (firstFrame?.value || lastFrame?.value) throw issueToError(issue("validation", "dashscope_video_frames_unsupported", "DashScope Wan video generation does not accept firstFrame/lastFrame in this integration."));
    const sizeText = typeof record.size === "string" ? record.size : "";
    const resolution = /1080/.test(sizeText) ? "1080P" : /720/.test(sizeText) ? "720P" : /480/.test(sizeText) ? "480P" : "720P";
    const payload = { model: pre.model, input: { prompt: String(record.prompt).trim() }, parameters: { resolution, duration: record.durationSeconds === undefined ? DEFAULT_VIDEO_DURATION_SECONDS : record.durationSeconds } };
    const url = buildEndpointUrl(provider.baseUrl, expandEndpointTemplate(protocol.submitUrl, { baseUrl: provider.baseUrl, model: pre.model }), { hasApiKey: hasAuthMaterial(provider) });
    const headers = buildHeaders(provider, true);
    headers["X-DashScope-Async"] = "enable";
    return { url, method: "POST", headers, body: JSON.stringify(payload) };
  }
  if (provider.minimaxVideo) {
    const payload: Record<string, unknown> = { model: pre.model, prompt: String(record.prompt).trim(), duration: record.durationSeconds === undefined ? DEFAULT_VIDEO_DURATION_SECONDS : record.durationSeconds };
    const asDataUrl = (frame: ParsedReferenceImage): string => "data:" + frame.mimeType + ";base64," + Buffer.from(frame.bytes).toString("base64");
    if (firstFrame?.value) payload.first_frame_image = asDataUrl(firstFrame.value);
    if (lastFrame?.value) payload.last_frame_image = asDataUrl(lastFrame.value);
    if (record.size !== undefined) payload.resolution = /1080|1920/.test(String(record.size)) ? "1080P" : "768P";
    const url = buildEndpointUrl(provider.baseUrl, expandEndpointTemplate(protocol.submitUrl, { baseUrl: provider.baseUrl, model: pre.model }), { hasApiKey: hasAuthMaterial(provider) });
    return { url, method: "POST", headers: buildHeaders(provider, true), body: JSON.stringify(payload) };
  }
  const fields = protocol.requestFields, payload: Record<string, unknown> = {};
  payload[fields.model] = pre.model; payload[fields.prompt] = String(record.prompt).trim(); payload[fields.duration] = record.durationSeconds === undefined ? DEFAULT_VIDEO_DURATION_SECONDS : record.durationSeconds;
  if (record.size !== undefined) payload[fields.size] = String(record.size).trim();
  if (record.aspectRatio !== undefined) payload[fields.aspectRatio] = String(record.aspectRatio).trim();
  const url = buildEndpointUrl(provider.baseUrl, expandEndpointTemplate(protocol.submitUrl, { baseUrl: provider.baseUrl, model: pre.model }), { hasApiKey: hasAuthMaterial(provider) });
  if (firstFrame?.value || lastFrame?.value) {
    const form = new FormData();
    for (const [name, value] of Object.entries(payload)) form.append(name, String(value));
    const appendFrame = (name: string, frame: ParsedReferenceImage | undefined): void => {
      if (!frame) return;
      form.append(name, new Blob([Uint8Array.from(frame.bytes)], { type: frame.mimeType }), frame.filename);
    };
    appendFrame(fields.firstFrame, firstFrame?.value);
    appendFrame(fields.lastFrame, lastFrame?.value);
    return { url, method: "POST", headers: buildHeaders(provider, false, true), body: form };
  }
  return { url, method: "POST", headers: buildHeaders(provider, true), body: JSON.stringify(payload) };
}
export function buildVideoPollRequest(provider: ProviderConfig, jobId: string): ProviderHttpRequest {
  const id = typeof jobId === "string" ? jobId.trim() : "";
  if (!id) throw new ProviderError("validation", "A video jobId is required to poll status.", { code: "job_id_required" });
  const issues = preflight(provider, ASYNC_VIDEO_PROVIDER_KIND, undefined).issues.filter((item) => item.code !== "missing_model" && item.code !== "model_invalid");
  if (issues.length) throw issueToError(issues[0]);
  const protocol = resolveVideoProtocol(provider.video);
  const url = buildEndpointUrl(provider.baseUrl, expandEndpointTemplate(protocol.pollUrl, { baseUrl: provider.baseUrl, jobId: id, id }), { hasApiKey: hasAuthMaterial(provider) });
  return { url, method: "GET", headers: buildHeaders(provider, false) };
}
function getPathValue(root: unknown, path: string): unknown {
  let current: unknown = root;
  for (const part of path.split(".")) {
    if (!part) continue;
    if (Array.isArray(current)) {
      const index = Number(part);
      if (!Number.isInteger(index) || index < 0 || index >= current.length) return undefined;
      current = current[index];
    } else if (isRecord(current)) current = current[part];
    else return undefined;
    if (current === undefined || current === null) return undefined;
  }
  return current;
}
function matchVideoStatus(raw: string, values: ResolvedVideoProtocol["statusValues"]): VideoJobStatus {
  const status = raw.trim().toLowerCase();
  if (!status) return "unknown";
  if (values.succeeded.includes(status)) return "succeeded";
  if (values.failed.includes(status)) return "failed";
  if (values.processing.includes(status)) return "processing";
  if (values.queued.includes(status)) return "queued";
  return "unknown";
}
export function parseVideoStatusResponse(payload: unknown, protocol?: VideoProtocolConfig): VideoStatusParse {
  if (!isRecord(payload)) throw new ProviderError("invalid_response", "Video status response must be a JSON object.", { code: "invalid_video_response" });
  const resolved = resolveVideoProtocol(protocol);
  const statusValue = getPathValue(payload, resolved.responseFields.status);
  const rawStatus = typeof statusValue === "string" ? statusValue.trim() : typeof statusValue === "number" ? String(statusValue) : "";
  const urlValue = getPathValue(payload, resolved.responseFields.videoUrl);
  const videoUrl = typeof urlValue === "string" && urlValue.trim() ? urlValue.trim() : undefined;
  const fileIdValue = getPathValue(payload, resolved.responseFields.fileId);
  const fileId = typeof fileIdValue === "string" || typeof fileIdValue === "number" ? String(fileIdValue).trim() : "";
  const error = extractErrorMessage(getPathValue(payload, resolved.responseFields.error), "") || undefined;
  const parsed: VideoStatusParse = { status: matchVideoStatus(rawStatus, resolved.statusValues), rawStatus };
  if (videoUrl !== undefined) parsed.videoUrl = videoUrl;
  if (fileId) parsed.fileId = fileId;
  if (error !== undefined) parsed.error = error;
  return parsed;
}
export function parseVideoSubmitResponse(payload: unknown, protocol?: VideoProtocolConfig): VideoSubmitParse {
  if (!isRecord(payload)) throw new ProviderError("invalid_response", "Video submit response must be a JSON object.", { code: "invalid_video_response" });
  const idValue = getPathValue(payload, resolveVideoProtocol(protocol).responseFields.jobId);
  const jobId = typeof idValue === "string" || typeof idValue === "number" ? String(idValue).trim() : "";
  if (!jobId) throw new ProviderError("invalid_response", "Video submit response is missing a job id.", { code: "missing_job_id" });
  return { jobId, ...parseVideoStatusResponse(payload, protocol) };
}
export function detectImageMimeType(b64: string, declaredMime?: string): string {
  if (declaredMime && /^image\/[a-z0-9.+-]+$/i.test(declaredMime)) return declaredMime.toLowerCase();
  const head = b64.replace(/\s+/g, "").slice(0, 24);
  if (head.startsWith("/9j/")) return "image/jpeg";
  if (head.startsWith("iVBORw0KGgo")) return "image/png";
  if (head.startsWith("UklGR")) return "image/webp";
  if (head.startsWith("R0lGOD")) return "image/gif";
  if (head.startsWith("Qk0")) return "image/bmp";
  return "image/png";
}
function parseHttpUrl(raw: unknown, code: string, message: string): string {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text) throw new ProviderError("invalid_response", message, { code });
  let url: URL;
  try { url = new URL(text); } catch { throw new ProviderError("invalid_response", message, { code }); }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new ProviderError("invalid_response", message, { code });
  return url.toString();
}
function mimeFromUrl(url: string): string {
  const path = new URL(url).pathname.toLowerCase();
  if (/\.jpe?g$/.test(path)) return "image/jpeg";
  if (/\.webp$/.test(path)) return "image/webp";
  if (/\.gif$/.test(path)) return "image/gif";
  if (/\.bmp$/.test(path)) return "image/bmp";
  return "image/png";
}
export function normalizeImageItem(raw: unknown, index: number, options: ImageParseOptions = {}): GeneratedImage {
  if (!isRecord(raw)) throw new ProviderError("invalid_response", "Image item " + index + " is not an object.", { code: "invalid_image_item" });
  const revised = typeof raw.revised_prompt === "string" ? raw.revised_prompt : typeof raw.revisedPrompt === "string" ? raw.revisedPrompt : undefined;
  const b64Raw = typeof raw.b64_json === "string" ? raw.b64_json.trim() : "", urlRaw = typeof raw.url === "string" ? raw.url.trim() : "";
  if (urlRaw && (!b64Raw || options.preferUrl === true)) {
    const url = parseHttpUrl(urlRaw, "invalid_image_url", "Image item " + index + " has an invalid image URL.");
    const item: GeneratedImage = { index, source: "url", mimeType: mimeFromUrl(url), url };
    if (revised) item.revisedPrompt = revised;
    return item;
  }
  if (!b64Raw) throw new ProviderError("invalid_response", "Image item " + index + " has neither b64_json nor url.", { code: "invalid_image_item" });
  let declaredMime = "", data = b64Raw;
  const dataUrlMatch = /^data:(image\/[a-z0-9.+-]+);base64,([\s\S]+)$/i.exec(b64Raw);
  if (dataUrlMatch) { declaredMime = dataUrlMatch[1].toLowerCase(); data = dataUrlMatch[2]; }
  const cleaned = data.replace(/\s+/g, "");
  if (!cleaned || !/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) throw new ProviderError("invalid_response", "Image item " + index + " has invalid base64 data.", { code: "invalid_image_data" });
  const mimeType = detectImageMimeType(cleaned, declaredMime);
  const item: GeneratedImage = { index, source: "b64_json", mimeType, dataUrl: "data:" + mimeType + ";base64," + cleaned, b64Json: cleaned };
  if (revised) item.revisedPrompt = revised;
  return item;
}
export function parseMiniMaxImageResponse(payload: unknown, options: ImageParseOptions = {}): GeneratedImage[] {
  if (!isRecord(payload)) throw new ProviderError("invalid_response", "MiniMax image response is not a JSON object.", { code: "invalid_image_response" });
  if (isRecord(payload.base_resp) && payload.base_resp.status_code !== undefined && Number(payload.base_resp.status_code) !== 0) {
    throw new ProviderError("client", clipText(String(payload.base_resp.status_msg || "MiniMax image generation failed."), 400), { code: "minimax_status_" + String(payload.base_resp.status_code) });
  }
  const data = isRecord(payload.data) ? payload.data : null;
  if (!data) throw new ProviderError("invalid_response", "MiniMax image response is missing data.", { code: "invalid_image_response" });
  const urls = Array.isArray(data.image_urls) ? data.image_urls : [];
  const base64 = Array.isArray(data.image_base64) ? data.image_base64 : [];
  const rawItems: unknown[] = options.preferUrl === true
    ? [...urls.map((url) => ({ url })), ...base64.map((b64) => ({ b64_json: b64 }))]
    : [...base64.map((b64) => ({ b64_json: b64 })), ...urls.map((url) => ({ url }))];
  const requested = typeof options.maxItems === "number" && Number.isInteger(options.maxItems) && options.maxItems > 0 ? options.maxItems : MAX_IMAGES_PER_CALL;
  return rawItems.slice(0, Math.min(requested, MAX_IMAGES_PER_CALL)).map((item, index) => normalizeImageItem(item, index, options));
}
export function parseDashScopeImageResponse(payload: unknown, options: ImageParseOptions = {}): GeneratedImage[] {
  if (!isRecord(payload)) throw new ProviderError("invalid_response", "DashScope image response is not a JSON object.", { code: "invalid_image_response" });
  if (typeof payload.code === "string" && payload.code && payload.code !== "0") {
    throw new ProviderError("client", clipText(String(payload.message || "DashScope image generation failed."), 400), { code: "dashscope_" + payload.code });
  }
  const output = isRecord(payload.output) ? payload.output : null;
  const choices = output && Array.isArray(output.choices) ? output.choices : [];
  const urls: string[] = [];
  for (const choice of choices) {
    const message = isRecord(choice) && isRecord(choice.message) ? choice.message : null;
    const content = message && Array.isArray(message.content) ? message.content : [];
    for (const part of content) if (isRecord(part) && typeof part.image === "string" && part.image.trim()) urls.push(part.image.trim());
  }
  const requested = typeof options.maxItems === "number" && Number.isInteger(options.maxItems) && options.maxItems > 0 ? options.maxItems : MAX_IMAGES_PER_CALL;
  const items = urls.slice(0, Math.min(requested, MAX_IMAGES_PER_CALL));
  return items.map((url, index) => normalizeImageItem({ url }, index, { ...options, preferUrl: true }));
}
export function parseDashScopeAsyncImageTask(payload: unknown): { taskId?: string; status?: string; urls: string[]; error?: string } {
  if (!isRecord(payload)) throw new ProviderError("invalid_response", "DashScope task response is not a JSON object.", { code: "invalid_dashscope_response" });
  if (typeof payload.code === "string" && payload.code && payload.code !== "0") {
    throw new ProviderError("client", clipText(String(payload.message || "DashScope image task failed."), 400), { code: "dashscope_" + payload.code });
  }
  const output = isRecord(payload.output) ? payload.output : {};
  const taskId = typeof output.task_id === "string" && output.task_id.trim() ? output.task_id.trim() : undefined;
  const status = typeof output.task_status === "string" ? output.task_status.trim().toUpperCase() : undefined;
  const urls: string[] = [];
  if (Array.isArray(output.results)) for (const row of output.results) if (isRecord(row) && typeof row.url === "string" && row.url.trim()) urls.push(row.url.trim());
  const choices = Array.isArray(output.choices) ? output.choices : [];
  for (const choice of choices) {
    const message = isRecord(choice) && isRecord(choice.message) ? choice.message : null;
    const content = message && Array.isArray(message.content) ? message.content : [];
    for (const part of content) if (isRecord(part) && typeof part.image === "string" && part.image.trim()) urls.push(part.image.trim());
  }
  const failed = status === "FAILED" || status === "CANCELED" || status === "CANCELLED";
  const error = failed ? String(output.message || output.code || payload.message || ("DashScope task " + status)) : undefined;
  return { taskId, status, urls, ...(error ? { error } : {}) };
}
export function parseImageResponse(payload: unknown, options: ImageParseOptions = {}): GeneratedImage[] {
  if (!isRecord(payload)) throw new ProviderError("invalid_response", "Image response is not a JSON object.", { code: "invalid_image_response" });
  if (!Array.isArray(payload.data)) throw new ProviderError("invalid_response", "Image response is missing a data array.", { code: "invalid_image_response" });
  const requested = typeof options.maxItems === "number" && Number.isInteger(options.maxItems) && options.maxItems > 0 ? options.maxItems : MAX_IMAGES_PER_CALL;
  return payload.data.slice(0, Math.min(requested, MAX_IMAGES_PER_CALL)).map((item, index) => normalizeImageItem(item, index, options));
}
function resolveFetch(injected: unknown): FetchLike | null { return typeof injected === "function" ? injected as FetchLike : typeof fetch === "function" ? (fetch as unknown as FetchLike) : null; }
function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(new ProviderError("aborted", "Request was aborted by the caller."));
  return new Promise<void>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onAbort = () => { if (timer !== undefined) clearTimeout(timer); if (signal) signal.removeEventListener("abort", onAbort); reject(new ProviderError("aborted", "Request was aborted by the caller.")); };
    timer = setTimeout(() => { if (signal) signal.removeEventListener("abort", onAbort); resolve(); }, ms);
    if (signal) signal.addEventListener("abort", onAbort, { once: true });
  });
}
async function performJsonRequest(fetchImpl: FetchLike, request: ProviderHttpRequest, options: { timeoutMs: number; signal?: AbortSignal; secrets?: string[] }): Promise<JsonOutcome> {
  const signal = options.signal, secrets = options.secrets ?? [];
  if (signal?.aborted) return { ok: false, category: "aborted", message: "Request was aborted by the caller." };
  const controller = new AbortController();
  let timedOut = false, callerAborted = false, timer: ReturnType<typeof setTimeout> | undefined, onAbort: (() => void) | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => { timer = setTimeout(() => { timedOut = true; controller.abort(); reject(new Error("provider_request_timeout")); }, options.timeoutMs); });
  let abortPromise: Promise<never> | undefined;
  if (signal) abortPromise = new Promise<never>((_, reject) => { onAbort = () => { callerAborted = true; controller.abort(); reject(new Error("provider_request_aborted")); }; if (signal.aborted) onAbort(); else signal.addEventListener("abort", onAbort, { once: true }); });
  const race = <T>(promise: Promise<T>): Promise<T> => { const entries: Promise<T | never>[] = [promise, timeoutPromise]; if (abortPromise) entries.push(abortPromise); return Promise.race(entries); };
  try {
    const init: FetchRequestInit = { method: request.method, headers: request.headers, signal: controller.signal };
    if (request.body !== undefined) init.body = request.body;
    const response = await race(Promise.resolve().then(() => fetchImpl(request.url, init)));
    const status = typeof response.status === "number" ? response.status : response.ok === false ? 500 : 200, ok = typeof response.ok === "boolean" ? response.ok : status >= 200 && status < 300;
    const text = await race(Promise.resolve().then(() => response.text()));
    if (!ok) {
      const parsed = parseJsonText(text), detail = parsed.ok ? extractErrorMessage(parsed.value, "") : "", fallback = detail || clipText(text, 400) || "Provider returned HTTP " + status + ".";
      const failure: JsonFailure = { ok: false, status, category: classifyHttpStatus(status), message: clipText(redactSecrets(fallback, secrets), 500) || "Provider returned HTTP " + status + "." };
      if (status >= 500) failure.http5xx = true;
      return failure;
    }
    const parsed = parseJsonText(text);
    return parsed.ok ? { ok: true, status, payload: parsed.value } : { ok: false, status, category: "invalid_response", message: "Provider returned a response that is not valid JSON." };
  } catch (error) {
    if (timedOut) return { ok: false, category: "timeout", message: "Provider request timed out after " + options.timeoutMs + "ms." };
    if (callerAborted || signal?.aborted) return { ok: false, category: "aborted", message: "Request was aborted by the caller." };
    if (isAbortError(error)) return { ok: false, category: "timeout", message: "Provider request was aborted before a response arrived." };
    const detail = clipText(redactSecrets(errorMessage(error), secrets), 300);
    return { ok: false, category: "network", message: detail ? "Network error contacting provider: " + detail : "Network error contacting provider." };
  } finally { if (timer !== undefined) clearTimeout(timer); if (signal && onAbort) signal.removeEventListener("abort", onAbort); }
}
function shouldRetrySubmit(outcome: JsonFailure, options: CommonOptions, serverRetryDefault: boolean): boolean {
  if (outcome.category === "aborted") return false;
  const serverRetry = options.retryServerErrors === undefined ? serverRetryDefault : options.retryServerErrors === true;
  if (outcome.http5xx === true && serverRetry) return true;
  return (outcome.category === "timeout" || outcome.category === "network") && options.retryNonIdempotent === true;
}
function toProviderError(error: unknown, fallback: ProviderErrorCategory): ProviderError {
  return error instanceof ProviderError ? error : new ProviderError(fallback, clipText(errorMessage(error), 400) || "Provider request failed.");
}
function bestEffortModel(request: Record<string, unknown>, provider: unknown): string | null {
  const direct = cleanString(request.model);
  if (direct) return direct;
  return isRecord(provider) && cleanString(provider.model) ? cleanString(provider.model) : null;
}
function errorInfo(error: { category: ProviderErrorCategory; message: string; status?: number; code?: string }): MediaErrorInfo {
  const info: MediaErrorInfo = { category: error.category, message: error.message };
  if (error.status !== undefined) info.status = error.status;
  if (error.code !== undefined) info.code = error.code;
  return info;
}
function addError(errors: ProviderAttemptError[], phase: ProviderAttempt["phase"], attempt: number, category: ProviderErrorCategory, message: string, status?: number, code?: string): void {
  const entry: ProviderAttemptError = { phase, attempt, category, message };
  if (status !== undefined) entry.status = status;
  if (code !== undefined) entry.code = code;
  errors.push(entry);
}
async function pollSleep(sleep: SleepLike, waitMs: number, signal: AbortSignal | undefined, errors: ProviderAttemptError[], attempt: number): Promise<MediaErrorInfo | null> {
  try { await sleep(waitMs, signal); return null; }
  catch (error) {
    const aborted = signal?.aborted === true || (error instanceof ProviderError && error.category === "aborted");
    const category: ProviderErrorCategory = aborted ? "aborted" : "unknown";
    const message = aborted ? "Request was aborted by the caller." : "Polling sleep failed: " + errorMessage(error);
    const code = aborted ? "aborted" : "sleep_failed";
    addError(errors, "poll", attempt, category, message, undefined, code);
    return { category, message, code };
  }
}
export async function generateImage(request: ImageRequest, options: ImageOptions): Promise<ImageGenerationResult> {
  const rawRequest: Record<string, unknown> = isRecord(request) ? request : {};
  const opts: ImageOptions = isRecord(options) ? options : ({} as ImageOptions);
  const providerInput: unknown = opts.provider, providerId = isRecord(providerInput) && cleanString(providerInput.id) ? cleanString(providerInput.id) : "unconfigured";
  const model = bestEffortModel(rawRequest, providerInput), attempts: ProviderAttempt[] = [], errors: ProviderAttemptError[] = [];
  const allowed = readAllowedSizes(opts.allowedSizes, isRecord(providerInput) ? providerInput.allowedSizes : undefined, DEFAULT_IMAGE_SIZES);
  const providerKind = isRecord(providerInput) && providerInput.kind === MINIMAX_IMAGE_PROVIDER_KIND ? MINIMAX_IMAGE_PROVIDER_KIND
    : isRecord(providerInput) && providerInput.kind === DASHSCOPE_IMAGE_PROVIDER_KIND ? DASHSCOPE_IMAGE_PROVIDER_KIND
      : isRecord(providerInput) && providerInput.kind === DASHSCOPE_ASYNC_IMAGE_PROVIDER_KIND ? DASHSCOPE_ASYNC_IMAGE_PROVIDER_KIND
        : OPENAI_IMAGE_PROVIDER_KIND;
  const pre = preflight(providerInput, providerKind, rawRequest.model), timeout = normalizeTimeout(opts.timeoutMs);
  const issues = [...collectImageRequestIssues(request, allowed), ...pre.issues];
  if (timeout.issue) issues.push(timeout.issue);
  if (issues.length || !pre.model || !pre.provider) {
    const first = issues[0] ?? issue("provider_unconfigured", "provider_unconfigured", "Provider is not configured.");
    addError(errors, "image", 0, first.category, first.message, undefined, first.code);
    return { ok: false, kind: "image", providerId, model, images: [], attempts, errors, error: errorInfo(first) };
  }
  const provider = pre.provider, readyModel = pre.model;
  const fail = (error: MediaErrorInfo): ImageFailure => ({ ok: false, kind: "image", providerId, model: readyModel, images: [], attempts, errors, error });
  if (opts.signal?.aborted) {
    const message = "Request was aborted by the caller.";
    addError(errors, "image", 0, "aborted", message, undefined, "aborted");
    return fail({ category: "aborted", message, code: "aborted" });
  }
  const fetchImpl = resolveFetch(opts.fetch);
  if (!fetchImpl) {
    const message = "No fetch implementation is available.";
    addError(errors, "image", 0, "provider_unconfigured", message, undefined, "fetch_unavailable");
    return fail({ category: "provider_unconfigured", message, code: "fetch_unavailable" });
  }
  let spec: ProviderHttpRequest;
  try { spec = buildImageRequest(provider, request, { allowedSizes: allowed }); }
  catch (error) { const err = toProviderError(error, "validation"); addError(errors, "image", 0, err.category, err.message, err.status, err.code); return fail(errorInfo(err)); }
  const now = typeof opts.now === "function" ? opts.now : Date.now, secrets = secretsOf(provider);
  const output = resolveImageOutput(rawRequest).output, count = rawRequest.count === undefined ? 1 : Number(rawRequest.count);
  if (provider.kind === DASHSCOPE_ASYNC_IMAGE_PROVIDER_KIND) {
    const pollCheck = normalizePollOptions(opts.poll);
    if (pollCheck.issue) { addError(errors, "poll", 0, pollCheck.issue.category, pollCheck.issue.message, undefined, pollCheck.issue.code); return fail(errorInfo(pollCheck.issue)); }
    const sleepFn = typeof opts.sleep === "function" ? opts.sleep : defaultSleep;
    const submitStart = now();
    const submit = await performJsonRequest(fetchImpl, spec, { timeoutMs: timeout.value, signal: opts.signal, secrets });
    const submitMs = Math.max(0, now() - submitStart);
    if (!submit.ok) {
      attempts.push({ phase: "submit", attempt: 1, method: spec.method, url: spec.url, outcome: "failure", ...(submit.status !== undefined ? { status: submit.status } : {}), category: submit.category, message: submit.message, durationMs: submitMs });
      addError(errors, "submit", 1, submit.category, submit.message, submit.status);
      return fail(errorInfo({ category: submit.category, message: submit.message, status: submit.status }));
    }
    attempts.push({ phase: "submit", attempt: 1, method: spec.method, url: spec.url, outcome: "success", status: submit.status, durationMs: submitMs });
    let task: ReturnType<typeof parseDashScopeAsyncImageTask>;
    try { task = parseDashScopeAsyncImageTask(submit.payload); }
    catch (error) {
      const err = toProviderError(error, "invalid_response");
      addError(errors, "submit", 1, err.category, err.message, submit.status, err.code);
      return fail(errorInfo({ category: err.category, message: err.message, status: submit.status, code: err.code }));
    }
    if (!task.taskId) {
      const message = "DashScope submit response is missing output.task_id.";
      addError(errors, "submit", 1, "invalid_response", message, submit.status, "missing_task_id");
      return fail({ category: "invalid_response", message, code: "missing_task_id" });
    }
    const pollUrl = buildEndpointUrl(provider.baseUrl, dashscopeServicePath(provider.baseUrl, "tasks/" + encodeURIComponent(task.taskId)), { hasApiKey: hasAuthMaterial(provider) });
    const pollSpec: ProviderHttpRequest = { url: pollUrl, method: "GET", headers: buildHeaders(provider, false) };
    const pollStarted = now();
    for (let attempt = 1; attempt <= pollCheck.value.maxAttempts; attempt += 1) {
      if (opts.signal?.aborted) { addError(errors, "poll", attempt, "aborted", "Request was aborted by the caller.", undefined, "aborted"); return fail({ category: "aborted", message: "Request was aborted by the caller.", code: "aborted" }); }
      const pollStart = now();
      const pollOutcome = await performJsonRequest(fetchImpl, pollSpec, { timeoutMs: timeout.value, signal: opts.signal, secrets });
      const pollMs = Math.max(0, now() - pollStart);
      if (!pollOutcome.ok) {
        attempts.push({ phase: "poll", attempt, method: "GET", url: pollUrl, outcome: "failure", ...(pollOutcome.status !== undefined ? { status: pollOutcome.status } : {}), category: pollOutcome.category, message: pollOutcome.message, durationMs: pollMs });
        addError(errors, "poll", attempt, pollOutcome.category, pollOutcome.message, pollOutcome.status);
        return fail(errorInfo({ category: pollOutcome.category, message: pollOutcome.message, status: pollOutcome.status }));
      }
      let state: ReturnType<typeof parseDashScopeAsyncImageTask>;
      try { state = parseDashScopeAsyncImageTask(pollOutcome.payload); }
      catch (error) {
        const err = toProviderError(error, "invalid_response");
        addError(errors, "poll", attempt, err.category, err.message, pollOutcome.status, err.code);
        return fail(errorInfo({ category: err.category, message: err.message, status: pollOutcome.status, code: err.code }));
      }
      if (state.status === "SUCCEEDED" && state.urls.length) {
        const images = state.urls.slice(0, count).map((url, index) => normalizeImageItem({ url }, index, { preferUrl: true }));
        attempts.push({ phase: "poll", attempt, method: "GET", url: pollUrl, outcome: "success", status: pollOutcome.status, durationMs: pollMs });
        return { ok: true, kind: "image", providerId, model: readyModel, images, attempts, errors };
      }
      const failedTask = state.status === "FAILED" || state.status === "CANCELED" || state.status === "CANCELLED";
      attempts.push({ phase: "poll", attempt, method: "GET", url: pollUrl, outcome: failedTask || state.status === "SUCCEEDED" ? "failure" : "pending", ...(pollOutcome.status !== undefined ? { status: pollOutcome.status } : {}), ...(failedTask ? { category: "job_failed", message: state.error || "DashScope image task failed." } : {}), durationMs: pollMs });
      if (failedTask) { addError(errors, "poll", attempt, "job_failed", state.error || "DashScope image task failed.", pollOutcome.status); return fail({ category: "job_failed", message: state.error || "DashScope image task failed." }); }
      if (state.status === "SUCCEEDED") { const message = "DashScope task succeeded without image results."; addError(errors, "poll", attempt, "invalid_response", message, pollOutcome.status, "empty_image_response"); return fail({ category: "invalid_response", message, code: "empty_image_response" }); }
      if (now() - pollStarted > pollCheck.value.maxTotalMs) { addError(errors, "poll", attempt, "poll_exhausted", "DashScope image task exceeded the polling budget."); return fail({ category: "poll_exhausted", message: "DashScope image task exceeded the polling budget." }); }
      try { await sleepFn(pollCheck.value.intervalMs, opts.signal); } catch (error) { const err = toProviderError(error, "aborted"); addError(errors, "poll", attempt, err.category, err.message); return fail(errorInfo(err)); }
    }
    const message = "DashScope image task did not finish within the polling limit.";
    addError(errors, "poll", pollCheck.value.maxAttempts, "poll_exhausted", message, undefined, "poll_exhausted");
    return fail({ category: "poll_exhausted", message, code: "poll_exhausted" });
  }
  let last: MediaErrorInfo = { category: "unknown", message: "Image generation failed." };
  for (let attempt = 1; attempt <= 2; attempt++) {
    const startedAt = now();
    const outcome = await performJsonRequest(fetchImpl, spec, { timeoutMs: timeout.value, signal: opts.signal, secrets });
    const durationMs = Math.max(0, now() - startedAt);
    if (outcome.ok) {
      let images: GeneratedImage[] = [], parseError: ProviderError | null = null;
      try {
        images = provider.kind === MINIMAX_IMAGE_PROVIDER_KIND
          ? parseMiniMaxImageResponse(outcome.payload, { maxItems: count, preferUrl: output === "url" })
          : provider.kind === DASHSCOPE_IMAGE_PROVIDER_KIND
            ? parseDashScopeImageResponse(outcome.payload, { maxItems: count, preferUrl: true })
            : parseImageResponse(outcome.payload, { maxItems: count, preferUrl: output === "url" });
        if (!images.length) parseError = new ProviderError("invalid_response", "Image response contained no images.", { code: "empty_image_response" });
      } catch (error) { parseError = toProviderError(error, "invalid_response"); }
      if (!parseError) {
        attempts.push({ phase: "image", attempt, method: spec.method, url: spec.url, outcome: "success", status: outcome.status, durationMs });
        return { ok: true, kind: "image", providerId, model: readyModel, images, attempts, errors };
      }
      attempts.push({ phase: "image", attempt, method: spec.method, url: spec.url, outcome: "failure", status: outcome.status, category: parseError.category, message: parseError.message, durationMs });
      addError(errors, "image", attempt, parseError.category, parseError.message, outcome.status, parseError.code);
      return fail(errorInfo({ category: parseError.category, message: parseError.message, status: outcome.status, code: parseError.code }));
    }
    const entry: ProviderAttempt = { phase: "image", attempt, method: spec.method, url: spec.url, outcome: "failure", category: outcome.category, message: outcome.message, durationMs };
    if (outcome.status !== undefined) entry.status = outcome.status;
    attempts.push(entry);
    addError(errors, "image", attempt, outcome.category, outcome.message, outcome.status);
    last = errorInfo({ category: outcome.category, message: outcome.message, status: outcome.status });
    if (attempt < 2 && shouldRetrySubmit(outcome, opts, true)) continue;
    break;
  }
  return fail(last);
}
export async function generateVideo(request: VideoRequest, options: VideoOptions): Promise<VideoGenerationResult> {
  const raw: Record<string, unknown> = isRecord(request) ? request : {};
  const opts: VideoOptions = isRecord(options) ? options : ({} as VideoOptions);
  const providerInput: unknown = opts.provider, providerId = isRecord(providerInput) && cleanString(providerInput.id) ? cleanString(providerInput.id) : "unconfigured";
  const model = bestEffortModel(raw, providerInput), attempts: ProviderAttempt[] = [], errors: ProviderAttemptError[] = [];
  const protocol = resolveVideoProtocol(isRecord(providerInput) ? providerInput.video as VideoProtocolConfig | undefined : undefined);
  const pre = preflight(providerInput, ASYNC_VIDEO_PROVIDER_KIND, raw.model), timeout = normalizeTimeout(opts.timeoutMs), pollCheck = normalizePollOptions(opts.poll);
  const issues = [...collectVideoRequestIssues(request, protocol.allowedSizes), ...pre.issues];
  if (timeout.issue) issues.push(timeout.issue);
  if (pollCheck.issue) issues.push(pollCheck.issue);
  if (issues.length || !pre.model || !pre.provider) {
    const first = issues[0] ?? issue("provider_unconfigured", "provider_unconfigured", "Provider is not configured.");
    addError(errors, "submit", 0, first.category, first.message, undefined, first.code);
    return { ok: false, kind: "video", providerId, model, polls: 0, attempts, errors, error: errorInfo(first) };
  }
  const provider = pre.provider, readyModel = pre.model, poll = pollCheck.value;
  const fail = (error: MediaErrorInfo, jobIdValue?: string, finalStatus?: VideoJobStatus, polls = 0): VideoFailure => ({ ok: false, kind: "video", providerId, model: readyModel, polls, attempts, errors, error, ...(jobIdValue !== undefined ? { jobId: jobIdValue } : {}), ...(finalStatus !== undefined ? { status: finalStatus } : {}) });
  if (opts.signal?.aborted) { const message = "Request was aborted by the caller."; addError(errors, "submit", 0, "aborted", message, undefined, "aborted"); return fail({ category: "aborted", message, code: "aborted" }); }
  const fetchImpl = resolveFetch(opts.fetch);
  if (!fetchImpl) { const message = "No fetch implementation is available."; addError(errors, "submit", 0, "provider_unconfigured", message, undefined, "fetch_unavailable"); return fail({ category: "provider_unconfigured", message, code: "fetch_unavailable" }); }
  const now = typeof opts.now === "function" ? opts.now : Date.now, sleep: SleepLike = typeof opts.sleep === "function" ? opts.sleep : defaultSleep, signal = opts.signal, secrets = secretsOf(provider);
  let submitSpec: ProviderHttpRequest;
  try { submitSpec = buildVideoSubmitRequest(provider, request); }
  catch (error) { const err = toProviderError(error, "validation"); addError(errors, "submit", 0, err.category, err.message, err.status, err.code); return fail(errorInfo(err)); }
  let jobId = "", submitStatus: VideoJobStatus = "unknown", submitted = false;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const startedAt = now(), outcome = await performJsonRequest(fetchImpl, submitSpec, { timeoutMs: timeout.value, signal, secrets }), durationMs = Math.max(0, now() - startedAt);
    if (outcome.ok) {
      let parsed: VideoSubmitParse;
      try { parsed = parseVideoSubmitResponse(outcome.payload, provider.video); }
      catch (error) {
        const err = toProviderError(error, "invalid_response"), message = err.message;
        attempts.push({ phase: "submit", attempt, method: "POST", url: submitSpec.url, outcome: "failure", status: outcome.status, category: err.category, message, durationMs });
        addError(errors, "submit", attempt, err.category, message, outcome.status, err.code);
        return fail(errorInfo({ category: err.category, message, status: outcome.status, code: err.code }));
      }
      jobId = parsed.jobId; submitStatus = parsed.status;
      if (parsed.status === "failed") {
        const message = clipText(redactSecrets(parsed.error || 'Video job failed with status "' + (parsed.rawStatus || "failed") + '".', secrets), 400);
        attempts.push({ phase: "submit", attempt, method: "POST", url: submitSpec.url, outcome: "failure", status: outcome.status, category: "job_failed", message, jobStatus: "failed", durationMs });
        addError(errors, "submit", attempt, "job_failed", message, outcome.status, "job_failed");
        return fail({ category: "job_failed", message, status: outcome.status, code: "job_failed" }, jobId, "failed", 0);
      }
      if (parsed.status === "succeeded") {
        try {
          const videoUrl = parseHttpUrl(parsed.videoUrl, "missing_video_url", "Video job succeeded but no valid video URL was returned.");
          attempts.push({ phase: "submit", attempt, method: "POST", url: submitSpec.url, outcome: "success", status: outcome.status, jobStatus: "succeeded", durationMs });
          return { ok: true, kind: "video", providerId, model: readyModel, jobId, status: "succeeded", videoUrl, polls: 0, attempts, errors };
        } catch (error) {
          const err = toProviderError(error, "invalid_response"), message = err.message;
          attempts.push({ phase: "submit", attempt, method: "POST", url: submitSpec.url, outcome: "failure", status: outcome.status, category: err.category, message, jobStatus: "succeeded", durationMs });
          addError(errors, "submit", attempt, err.category, message, outcome.status, err.code);
          return fail(errorInfo({ category: err.category, message, status: outcome.status, code: err.code }), jobId, "succeeded", 0);
        }
      }
      attempts.push({ phase: "submit", attempt, method: "POST", url: submitSpec.url, outcome: "success", status: outcome.status, durationMs });
      submitted = true; break;
    }
    const entry: ProviderAttempt = { phase: "submit", attempt, method: "POST", url: submitSpec.url, outcome: "failure", category: outcome.category, message: outcome.message, durationMs };
    if (outcome.status !== undefined) entry.status = outcome.status;
    attempts.push(entry);
    addError(errors, "submit", attempt, outcome.category, outcome.message, outcome.status);
    if (attempt < 2 && shouldRetrySubmit(outcome, opts, false)) continue;
    return fail(errorInfo({ category: outcome.category, message: outcome.message, status: outcome.status }));
  }
  if (!submitted || !jobId) return fail({ category: "unknown", message: "Video submit did not complete." });
  let pollSpec: ProviderHttpRequest;
  try { pollSpec = buildVideoPollRequest(provider, jobId); }
  catch (error) { const err = toProviderError(error, "validation"); addError(errors, "poll", 0, err.category, err.message, err.status, err.code); return fail(errorInfo(err), jobId, submitStatus, 0); }
  let lastStatus: VideoJobStatus = submitStatus === "processing" ? "processing" : "queued", polls = 0;
  const pollStartedAt = now();
  for (let attempt = 1; attempt <= poll.maxAttempts; attempt++) {
    if (signal?.aborted) { const message = "Request was aborted by the caller."; addError(errors, "poll", attempt, "aborted", message, undefined, "aborted"); return fail({ category: "aborted", message, code: "aborted" }, jobId, lastStatus, polls); }
    if (attempt > 1 && now() - pollStartedAt >= poll.maxTotalMs) {
      const message = "Video job did not finish within the " + poll.maxTotalMs + "ms polling budget (last status: " + lastStatus + ").";
      addError(errors, "poll", attempt, "poll_exhausted", message, undefined, "poll_exhausted");
      return fail({ category: "poll_exhausted", message, code: "poll_exhausted" }, jobId, lastStatus, polls);
    }
    const startedAt = now(), outcome = await performJsonRequest(fetchImpl, pollSpec, { timeoutMs: timeout.value, signal, secrets }), durationMs = Math.max(0, now() - startedAt);
    polls = attempt;
    if (outcome.ok) {
      let parsed: VideoStatusParse;
      try { parsed = parseVideoStatusResponse(outcome.payload, provider.video); }
      catch (error) {
        const err = toProviderError(error, "invalid_response"), message = err.message;
        attempts.push({ phase: "poll", attempt, method: "GET", url: pollSpec.url, outcome: "failure", status: outcome.status, category: err.category, message, durationMs });
        addError(errors, "poll", attempt, err.category, message, outcome.status, err.code);
        return fail(errorInfo({ category: err.category, message, status: outcome.status, code: err.code }), jobId, lastStatus, polls);
      }
      if (parsed.status === "queued" || parsed.status === "processing") {
        lastStatus = parsed.status;
        attempts.push({ phase: "poll", attempt, method: "GET", url: pollSpec.url, outcome: "pending", status: outcome.status, jobStatus: parsed.status, durationMs });
        const remaining = poll.maxTotalMs - (now() - pollStartedAt);
        if (attempt >= poll.maxAttempts || remaining <= 0) {
          const message = "Video job did not finish within the polling budget " + poll.maxAttempts + " attempts / " + poll.maxTotalMs + "ms (last status: " + parsed.status + ").";
          addError(errors, "poll", attempt, "poll_exhausted", message, outcome.status, "poll_exhausted");
          return fail({ category: "poll_exhausted", message, code: "poll_exhausted" }, jobId, parsed.status, polls);
        }
        const sleepError = await pollSleep(sleep, Math.max(1, Math.min(poll.intervalMs, remaining)), signal, errors, attempt);
        if (sleepError) return fail(sleepError, jobId, parsed.status, polls);
        continue;
      }
      if (parsed.status === "unknown") {
        const message = clipText("Unrecognized video job status" + (parsed.rawStatus ? ' "' + parsed.rawStatus + '"' : " (missing)") + ".", 300);
        attempts.push({ phase: "poll", attempt, method: "GET", url: pollSpec.url, outcome: "failure", status: outcome.status, category: "invalid_response", message, jobStatus: "unknown", durationMs });
        addError(errors, "poll", attempt, "invalid_response", message, outcome.status, "unknown_video_status");
        return fail({ category: "invalid_response", message, status: outcome.status, code: "unknown_video_status" }, jobId, "unknown", polls);
      }
      if (parsed.status === "failed") {
        const message = clipText(redactSecrets(parsed.error || 'Video job failed with status "' + (parsed.rawStatus || "failed") + '".', secrets), 400);
        attempts.push({ phase: "poll", attempt, method: "GET", url: pollSpec.url, outcome: "failure", status: outcome.status, category: "job_failed", message, jobStatus: "failed", durationMs });
        addError(errors, "poll", attempt, "job_failed", message, outcome.status, "job_failed");
        return fail({ category: "job_failed", message, status: outcome.status, code: "job_failed" }, jobId, "failed", polls);
      }
      let rawVideoUrl: string | undefined = parsed.videoUrl;
      if (!rawVideoUrl && protocol.fileRetrieveUrl && parsed.fileId) {
        const retrieveUrl = buildEndpointUrl(provider.baseUrl, expandEndpointTemplate(protocol.fileRetrieveUrl, { baseUrl: provider.baseUrl, fileId: parsed.fileId, jobId }), { hasApiKey: hasAuthMaterial(provider) });
        const retrieveSpec: ProviderHttpRequest = { url: retrieveUrl, method: "GET", headers: buildHeaders(provider, false) };
        const retrieveStart = now();
        const retrieveOutcome = await performJsonRequest(fetchImpl, retrieveSpec, { timeoutMs: timeout.value, signal, secrets });
        const retrieveMs = Math.max(0, now() - retrieveStart);
        if (!retrieveOutcome.ok) {
          attempts.push({ phase: "poll", attempt, method: "GET", url: retrieveUrl, outcome: "failure", ...(retrieveOutcome.status !== undefined ? { status: retrieveOutcome.status } : {}), category: retrieveOutcome.category, message: retrieveOutcome.message, durationMs: retrieveMs });
          addError(errors, "poll", attempt, retrieveOutcome.category, retrieveOutcome.message, retrieveOutcome.status);
          return fail(errorInfo({ category: retrieveOutcome.category, message: retrieveOutcome.message, status: retrieveOutcome.status }), jobId, "succeeded", polls);
        }
        const downloadValue = getPathValue(retrieveOutcome.payload, protocol.responseFields.downloadUrl) ?? getPathValue(retrieveOutcome.payload, protocol.responseFields.videoUrl);
        rawVideoUrl = typeof downloadValue === "string" ? downloadValue.trim() : undefined;
        attempts.push({ phase: "poll", attempt, method: "GET", url: retrieveUrl, outcome: rawVideoUrl ? "success" : "failure", status: retrieveOutcome.status, ...(rawVideoUrl ? {} : { category: "invalid_response" as const, message: "File retrieve response is missing download_url." }), jobStatus: "succeeded", durationMs: retrieveMs });
        if (!rawVideoUrl) {
          const message = "File retrieve response is missing download_url.";
          addError(errors, "poll", attempt, "invalid_response", message, retrieveOutcome.status, "missing_download_url");
          return fail({ category: "invalid_response", message, status: retrieveOutcome.status, code: "missing_download_url" }, jobId, "succeeded", polls);
        }
      }
      try {
        const videoUrl = parseHttpUrl(rawVideoUrl, "missing_video_url", "Video job succeeded but no valid video URL was returned.");
        attempts.push({ phase: "poll", attempt, method: "GET", url: pollSpec.url, outcome: "success", status: outcome.status, jobStatus: "succeeded", durationMs });
        return { ok: true, kind: "video", providerId, model: readyModel, jobId, status: "succeeded", videoUrl, polls, attempts, errors };
      } catch (error) {
        const err = toProviderError(error, "invalid_response"), message = err.message;
        attempts.push({ phase: "poll", attempt, method: "GET", url: pollSpec.url, outcome: "failure", status: outcome.status, category: err.category, message, jobStatus: "succeeded", durationMs });
        addError(errors, "poll", attempt, err.category, message, outcome.status, err.code);
        return fail(errorInfo({ category: err.category, message, status: outcome.status, code: err.code }), jobId, "succeeded", polls);
      }
    }
    const failedAttempt: ProviderAttempt = { phase: "poll", attempt, method: "GET", url: pollSpec.url, outcome: "failure", category: outcome.category, message: outcome.message, durationMs };
    if (outcome.status !== undefined) failedAttempt.status = outcome.status;
    attempts.push(failedAttempt); addError(errors, "poll", attempt, outcome.category, outcome.message, outcome.status);
    if (["aborted", "auth", "rate_limit", "client", "validation", "provider_unconfigured", "invalid_response"].includes(outcome.category) || attempt >= poll.maxAttempts) return fail(errorInfo({ category: outcome.category, message: outcome.message, status: outcome.status }), jobId, lastStatus, polls);
    const remaining = poll.maxTotalMs - (now() - pollStartedAt);
    if (remaining <= 0) {
      const message = "Video job polling budget of " + poll.maxTotalMs + "ms was exhausted after a failed poll: " + outcome.message;
      addError(errors, "poll", attempt, "poll_exhausted", message, outcome.status, "poll_exhausted");
      return fail({ category: "poll_exhausted", message, code: "poll_exhausted" }, jobId, lastStatus, polls);
    }
    const sleepError = await pollSleep(sleep, Math.max(1, Math.min(poll.intervalMs, remaining)), signal, errors, attempt);
    if (sleepError) return fail(sleepError, jobId, lastStatus, polls);
  }
  const message = "Video job did not finish within " + poll.maxAttempts + " poll attempts (last status: " + lastStatus + ").";
  addError(errors, "poll", Math.max(1, polls), "poll_exhausted", message, undefined, "poll_exhausted");
  return fail({ category: "poll_exhausted", message, code: "poll_exhausted" }, jobId, lastStatus, polls);
}
