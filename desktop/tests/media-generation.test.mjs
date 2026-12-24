import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ProviderError, ASYNC_VIDEO_PROVIDER_KIND, OPENAI_IMAGE_PROVIDER_KIND, MAX_PROMPT_LENGTH, MAX_IMAGES_PER_CALL, MAX_VIDEO_DURATION_SECONDS,
  buildEndpointUrl, buildImageRequest, buildVideoSubmitRequest, buildVideoPollRequest, classifyProviderError,
  generateImage, generateVideo, normalizeImageItem, parseImageResponse, parseVideoStatusResponse, parseVideoSubmitResponse,
  resolveVideoProtocol, validateImageRequest, validateVideoRequest,
} from "../src/main/media-generation.ts";

function provider(overrides = {}) {
  return { id: "prov-img", kind: OPENAI_IMAGE_PROVIDER_KIND, baseUrl: "https://api.example.test/v1", apiKey: "test-secret-key", model: "img-model", ...overrides };
}
function videoProvider(overrides = {}) {
  return { id: "prov-vid", kind: ASYNC_VIDEO_PROVIDER_KIND, baseUrl: "https://video.example.test/v1", apiKey: "test-video-key", model: "vid-model", ...overrides };
}
function reply(status, body) {
  return { ok: status >= 200 && status < 300, status, text: async () => (typeof body === "string" ? body : JSON.stringify(body)) };
}
function recorder(handlers) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init, body: init.body ? JSON.parse(init.body) : undefined });
    const index = calls.length - 1;
    const selected = typeof handlers === "function" ? handlers(index, calls[index]) : handlers[Math.min(index, handlers.length - 1)];
    return typeof selected === "function" ? selected(index, calls[index]) : selected;
  };
  return { fetch, calls };
}
const PNG_B64 = Buffer.from("fake-png-bytes").toString("base64");
const JPEG_B64 = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]).toString("base64");
const sleepNoop = async () => {};

test("generateImage: OpenAI-compatible b64_json success builds the right request and data URLs", async () => {
  const { fetch, calls } = recorder([reply(200, { data: [
    { b64_json: PNG_B64, revised_prompt: "revised one" },
    { b64_json: "data:image/png;base64," + PNG_B64 },
  ] })]);
  const result = await generateImage({ prompt: "  a cat on a mat  ", size: "1024x1024", count: 2 }, { provider: provider(), fetch });
  assert.equal(result.ok, true);
  assert.equal(result.kind, "image");
  assert.equal(result.model, "img-model");
  assert.equal(result.images.length, 2);
  assert.equal(result.images[0].source, "b64_json");
  assert.equal(result.images[0].mimeType, "image/png");
  assert.equal(result.images[0].b64Json, PNG_B64);
  assert.ok(result.images[0].dataUrl.startsWith("data:image/png;base64,"));
  assert.equal(result.images[0].revisedPrompt, "revised one");
  assert.equal(result.attempts.length, 1);
  assert.equal(result.attempts[0].outcome, "success");
  assert.deepEqual(result.errors, []);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.example.test/v1/images/generations");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers.Authorization, "Bearer test-secret-key");
  assert.equal(calls[0].init.headers["Content-Type"], "application/json");
  assert.equal(calls[0].init.headers.Accept, "application/json");
  assert.ok(calls[0].init.signal instanceof AbortSignal);
  assert.deepEqual(calls[0].body, { model: "img-model", prompt: "a cat on a mat", n: 2, size: "1024x1024", response_format: "b64_json" });
});

test("generateImage: output url requests response_format url and returns URLs", async () => {
  const { fetch, calls } = recorder([reply(200, { data: [{ url: "https://cdn.example.test/dog.jpg", revised_prompt: "dog" }] })]);
  const result = await generateImage({ prompt: "a dog", output: "url", model: "override-model", quality: "high" }, { provider: provider(), fetch });
  assert.equal(result.ok, true);
  assert.equal(result.model, "override-model");
  assert.equal(result.images[0].source, "url");
  assert.equal(result.images[0].url, "https://cdn.example.test/dog.jpg");
  assert.equal(result.images[0].mimeType, "image/jpeg");
  assert.equal(result.images[0].dataUrl, undefined);
  assert.equal(calls[0].body.response_format, "url");
  assert.equal(calls[0].body.model, "override-model");
  assert.equal(calls[0].body.quality, "high");
  assert.equal(calls[0].body.n, 1);
  assert.equal(calls[0].body.size, "1024x1024");
});

test("generateImage: custom allowedSizes and provider headers are honored", async () => {
  const { fetch, calls } = recorder([reply(200, { data: [{ b64_json: PNG_B64 }] })]);
  const custom = provider({ allowedSizes: ["1280x720"], headers: { "X-Trace": "abc" }, imageUrl: "https://images.example.test/render/{model}?size=1" });
  const bad = await generateImage({ prompt: "x", size: "1024x1024" }, { provider: custom, fetch });
  assert.equal(bad.ok, false);
  assert.equal(bad.error.category, "validation");
  assert.equal(bad.attempts.length, 0);
  const good = await generateImage({ prompt: "x", size: "1280x720" }, { provider: custom, fetch });
  assert.equal(good.ok, true);
  assert.equal(calls.length, 1, "invalid request must not call fetch");
  assert.equal(calls[0].url, "https://images.example.test/render/img-model?size=1");
  assert.equal(calls[0].init.headers["X-Trace"], "abc");
});

test("image request validation rejects empty/oversized prompts, bad counts, bad sizes and conflicting encodings", async () => {
  const { fetch, calls } = recorder([reply(200, { data: [{ b64_json: PNG_B64 }] })]);
  const cases = [
    [{ prompt: "   " }, "prompt_required"],
    [{ prompt: "a".repeat(MAX_PROMPT_LENGTH + 1) }, "prompt_too_long"],
    [{ prompt: "x", count: 0 }, "count_invalid"],
    [{ prompt: "x", count: MAX_IMAGES_PER_CALL + 1 }, "count_invalid"],
    [{ prompt: "x", count: 1.5 }, "count_invalid"],
    [{ prompt: "x", size: "333x333" }, "size_not_allowed"],
    [{ prompt: "x", size: "1024" }, "size_invalid"],
    [{ prompt: "x", size: "8192x8192" }, "size_out_of_bounds"],
    [{ prompt: "x", output: "url", responseFormat: "b64_json" }, "conflicting_output"],
    [{ prompt: "x", quality: "" }, "quality_invalid"],
  ];
  for (const [request, code] of cases) {
    const result = await generateImage(request, { provider: provider(), fetch });
    assert.equal(result.ok, false, code);
    assert.equal(result.error.category, "validation", code);
    assert.equal(result.error.code, code);
    assert.equal(result.attempts.length, 0, code);
    assert.equal(result.errors[0].code, code);
  }
  assert.equal(calls.length, 0);
  assert.equal(validateImageRequest({ prompt: "x", count: 5 }).ok, false);
  assert.equal(validateImageRequest({ prompt: "x", size: "1024x1024" }).ok, true);
});

test("provider config failures: missing key, missing model, wrong kind, missing provider", async () => {
  let called = 0;
  const fetch = async () => { called++; return reply(200, { data: [{ b64_json: PNG_B64 }] }); };
  const noKey = await generateImage({ prompt: "x" }, { provider: provider({ apiKey: undefined }), fetch });
  assert.equal(noKey.ok, false);
  assert.equal(noKey.error.category, "provider_unconfigured");
  assert.equal(noKey.error.code, "missing_api_key");
  const noModel = await generateImage({ prompt: "x" }, { provider: provider({ model: undefined }), fetch });
  assert.equal(noModel.error.code, "missing_model");
  const wrongKind = await generateImage({ prompt: "x" }, { provider: provider({ kind: ASYNC_VIDEO_PROVIDER_KIND }), fetch });
  assert.equal(wrongKind.error.code, "provider_kind_mismatch");
  const missing = await generateImage({ prompt: "x" }, { fetch });
  assert.equal(missing.error.code, "missing_provider");
  assert.equal(called, 0);
  assert.ok(noKey.errors[0].attempt === 0);
  assert.deepEqual(noKey.attempts, []);
});

test("keyless loopback provider is allowed over http and sends no Authorization header", async () => {
  const { fetch, calls } = recorder([reply(200, { data: [{ b64_json: PNG_B64 }] })]);
  const local = provider({ baseUrl: "http://127.0.0.1:8080/v1", apiKey: undefined, requiresApiKey: false });
  const result = await generateImage({ prompt: "local" }, { provider: local, fetch });
  assert.equal(result.ok, true);
  assert.equal(calls[0].url, "http://127.0.0.1:8080/v1/images/generations");
  assert.equal(calls[0].init.headers.Authorization, undefined);
});

test("auth and rate-limit errors are classified and never retried; echoed keys are redacted", async () => {
  const unauthorized = await generateImage({ prompt: "x" }, { provider: provider({ apiKey: "super-secret-key" }), fetch: recorder([reply(401, { error: { message: "invalid key super-secret-key" } })]).fetch });
  assert.equal(unauthorized.ok, false);
  assert.equal(unauthorized.error.category, "auth");
  assert.equal(unauthorized.error.status, 401);
  assert.ok(unauthorized.error.message.includes("[redacted]"));
  assert.ok(!unauthorized.error.message.includes("super-secret-key"));
  assert.equal(unauthorized.attempts.length, 1);
  assert.equal(unauthorized.errors.length, 1);

  const forbidden = await generateImage({ prompt: "x" }, { provider: provider(), fetch: recorder([reply(403, { error: "forbidden" })]).fetch });
  assert.equal(forbidden.error.category, "auth");
  assert.equal(forbidden.attempts.length, 1);

  const limitedCounter = recorder([reply(429, { error: { message: "slow down" } })]);
  const limited = await generateImage({ prompt: "x" }, { provider: provider(), fetch: limitedCounter.fetch });
  assert.equal(limited.error.category, "rate_limit");
  assert.equal(limited.error.status, 429);
  assert.equal(limited.attempts.length, 1);
  assert.equal(limitedCounter.calls.length, 1, "429 is not retried");
});

test("image 5xx is retried exactly once: first success wins, two failures end as server error", async () => {
  const calls = [];
  const flaky = async (url, init) => { calls.push({ url, init }); return calls.length === 1 ? reply(503, { error: { message: "busy" } }) : reply(200, { data: [{ b64_json: PNG_B64 }] }); };
  const recovered = await generateImage({ prompt: "x" }, { provider: provider(), fetch: flaky });
  assert.equal(recovered.ok, true);
  assert.equal(calls.length, 2);
  assert.equal(recovered.attempts.length, 2);
  assert.equal(recovered.attempts[0].outcome, "failure");
  assert.equal(recovered.attempts[0].category, "server");
  assert.equal(recovered.attempts[0].status, 503);
  assert.equal(recovered.attempts[1].outcome, "success");
  assert.equal(recovered.errors.length, 1);
  assert.equal(recovered.errors[0].category, "server");

  const twice = recorder([reply(500, { error: { message: "boom" } })]);
  const failed = await generateImage({ prompt: "x" }, { provider: provider(), fetch: twice.fetch });
  assert.equal(failed.ok, false);
  assert.equal(failed.error.category, "server");
  assert.equal(failed.error.status, 500);
  assert.equal(failed.attempts.length, 2, "5xx retries at most once");
  assert.equal(twice.calls.length, 2);
  assert.equal(failed.errors.length, 2);
  assert.equal(failed.errors[1].message.includes("boom"), true);
});

test("timeout aborts the request, returns timeout, and only retries with explicit retryNonIdempotent", async () => {
  const seen = [];
  const hanging = (url, init) => new Promise((resolve, reject) => {
    seen.push(init);
    init.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
  });
  const once = await generateImage({ prompt: "x" }, { provider: provider(), fetch: hanging, timeoutMs: 25 });
  assert.equal(once.ok, false);
  assert.equal(once.error.category, "timeout");
  assert.equal(once.attempts.length, 1);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].signal.aborted, true);
  assert.ok(once.error.message.includes("timed out"));

  const seenRetry = [];
  const hangingRetry = (url, init) => new Promise((resolve, reject) => { seenRetry.push(init); init.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }))); });
  const twice = await generateImage({ prompt: "x" }, { provider: provider(), fetch: hangingRetry, timeoutMs: 20, retryNonIdempotent: true });
  assert.equal(twice.ok, false);
  assert.equal(twice.error.category, "timeout");
  assert.equal(twice.attempts.length, 2);
  assert.equal(seenRetry.length, 2);
});

test("pre-aborted caller signal returns aborted without calling fetch", async () => {
  let called = 0;
  const fetch = async () => { called++; return reply(200, { data: [{ b64_json: PNG_B64 }] }); };
  const controller = new AbortController();
  controller.abort();
  const result = await generateImage({ prompt: "x" }, { provider: provider(), fetch, signal: controller.signal });
  assert.equal(result.ok, false);
  assert.equal(result.error.category, "aborted");
  assert.equal(result.attempts.length, 0);
  assert.equal(called, 0);
});

test("endpoint URL validation enforces http/https, credentials, host and https-with-key except loopback", () => {
  assert.equal(buildEndpointUrl("https://api.example.test/v1", "/images/generations", { hasApiKey: true }), "https://api.example.test/v1/images/generations");
  assert.equal(buildEndpointUrl("https://api.example.test/v1/", "images/generations"), "https://api.example.test/v1/images/generations");
  assert.equal(buildEndpointUrl("https://api.example.test/v1", "https://other.example.test/abs?q=1", { hasApiKey: true }), "https://other.example.test/abs?q=1");
  assert.equal(buildEndpointUrl("http://127.0.0.1:8080/v1", "/x", { hasApiKey: true }), "http://127.0.0.1:8080/v1/x");
  assert.equal(buildEndpointUrl("http://localhost:8080/v1", "/x", { hasApiKey: true }), "http://localhost:8080/v1/x");
  assert.equal(buildEndpointUrl("http://[::1]:8080/v1", "/x", { hasApiKey: true }), "http://[::1]:8080/v1/x");
  const check = (fn, code, category) => assert.throws(fn, (error) => error instanceof ProviderError && error.code === code && error.category === category);
  check(() => buildEndpointUrl("", "/x"), "missing_base_url", "provider_unconfigured");
  check(() => buildEndpointUrl("api.example.test/v1", "/x"), "invalid_endpoint", "validation");
  check(() => buildEndpointUrl("ftp://api.example.test/v1", "/x"), "unsupported_protocol", "validation");
  check(() => buildEndpointUrl("file:///etc/passwd"), "unsupported_protocol", "validation");
  check(() => buildEndpointUrl("https://user:pass@api.example.test/v1", "/x"), "credentials_in_url", "validation");
  check(() => buildEndpointUrl("http://api.example.test/v1", "/x", { hasApiKey: true }), "insecure_endpoint", "validation");
  assert.equal(buildEndpointUrl("http://api.example.test/v1", "/x", { hasApiKey: false }), "http://api.example.test/v1/x");
});

test("generateImage returns validation failure for insecure endpoint without calling fetch", async () => {
  let called = 0;
  const fetch = async () => { called++; return reply(200, { data: [{ b64_json: PNG_B64 }] }); };
  const result = await generateImage({ prompt: "x" }, { provider: provider({ baseUrl: "http://api.example.test/v1" }), fetch });
  assert.equal(result.ok, false);
  assert.equal(result.error.category, "validation");
  assert.equal(result.error.code, "insecure_endpoint");
  assert.equal(result.attempts.length, 0);
  assert.equal(called, 0);
});

test("video protocol: submit, poll queued -> processing -> succeeded with custom templates and field names", async () => {
  const protocol = {
    submitUrl: "/jobs",
    pollUrl: "/jobs/{jobId}/status",
    requestFields: { model: "engine", prompt: "text", duration: "seconds", aspectRatio: "ratio" },
    responseFields: { jobId: "task.id", status: "task.state", videoUrl: "task.output.url", error: "task.error" },
    statusValues: { queued: ["WAITING"], processing: ["RUNNING"], succeeded: ["DONE"], failed: ["BROKEN"] },
  };
  const responses = [
    (url, init) => { assert.equal(init.method, "POST"); return reply(200, { task: { id: "job-123", state: "WAITING" } }); },
    (url, init) => { assert.equal(init.method, "GET"); return reply(200, { task: { id: "job-123", state: "RUNNING" } }); },
    (url, init) => { assert.equal(init.method, "GET"); return reply(200, { task: { id: "job-123", state: "DONE", output: { url: "https://cdn.example.test/out.mp4" } } }); },
  ];
  const calls = [];
  const fetch = async (url, init) => { calls.push({ url, init, body: init.body ? JSON.parse(init.body) : undefined }); return responses[calls.length - 1](url, init); };
  const sleeps = [];
  const result = await generateVideo(
    { prompt: "  ocean waves  ", durationSeconds: 8, aspectRatio: "16:9" },
    { provider: videoProvider({ video: protocol }), fetch, sleep: async (ms) => { sleeps.push(ms); }, poll: { maxAttempts: 6, intervalMs: 7, maxTotalMs: 10000 } },
  );
  assert.equal(result.ok, true);
  assert.equal(result.kind, "video");
  assert.equal(result.jobId, "job-123");
  assert.equal(result.status, "succeeded");
  assert.equal(result.videoUrl, "https://cdn.example.test/out.mp4");
  assert.equal(result.polls, 2);
  assert.equal(result.attempts.length, 3);
  assert.deepEqual(result.attempts.map((a) => a.outcome), ["success", "pending", "success"]);
  assert.deepEqual(result.attempts.slice(1).map((a) => a.jobStatus), ["processing", "succeeded"]);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(sleeps, [7], "no sleep before the first poll or after terminal success");
  assert.equal(calls[0].url, "https://video.example.test/v1/jobs");
  assert.equal(calls[1].url, "https://video.example.test/v1/jobs/job-123/status");
  assert.equal(calls[2].url, "https://video.example.test/v1/jobs/job-123/status");
  assert.deepEqual(calls[0].body, { engine: "vid-model", text: "ocean waves", seconds: 8, ratio: "16:9" });
  assert.equal(calls[0].init.headers.Authorization, "Bearer test-video-key");
  assert.equal(calls[0].init.headers["Content-Type"], "application/json");
  assert.equal(calls[1].init.body, undefined);
  assert.equal(calls[1].init.headers.Authorization, "Bearer test-video-key");
});

test("video default protocol uses /videos/generations, duration default 5, and encodes job ids in poll URLs", () => {
  const p = videoProvider();
  const submit = buildVideoSubmitRequest(p, { prompt: "rain" });
  assert.equal(submit.url, "https://video.example.test/v1/videos/generations");
  assert.equal(submit.method, "POST");
  assert.deepEqual(JSON.parse(submit.body), { model: "vid-model", prompt: "rain", duration: 5 });
  const poll = buildVideoPollRequest(p, "job/with space");
  assert.equal(poll.url, "https://video.example.test/v1/videos/generations/job%2Fwith%20space");
  assert.equal(poll.method, "GET");
  assert.equal(poll.body, undefined);
  const resolved = resolveVideoProtocol();
  assert.equal(resolved.responseFields.videoUrl, "video_url");
  assert.equal(resolveVideoProtocol({ responseFields: { videoUrl: "data.url" }, statusValues: { succeeded: ["OK"] } }).responseFields.videoUrl, "data.url");
  assert.deepEqual(resolveVideoProtocol({ statusValues: { succeeded: ["OK"] } }).statusValues.succeeded, ["ok"]);
});

test("video request validation: prompt, duration bounds, count budget and aspect ratio", async () => {
  let called = 0;
  const fetch = async () => { called++; return reply(200, {}); };
  const cases = [
    [{ prompt: " " }, "prompt_required"],
    [{ prompt: "a".repeat(MAX_PROMPT_LENGTH + 1) }, "prompt_too_long"],
    [{ prompt: "x", durationSeconds: 0 }, "duration_invalid"],
    [{ prompt: "x", durationSeconds: MAX_VIDEO_DURATION_SECONDS + 1 }, "duration_invalid"],
    [{ prompt: "x", durationSeconds: 2.5 }, "duration_invalid"],
    [{ prompt: "x", count: 2 }, "video_single_job"],
    [{ prompt: "x", aspectRatio: "7:3" }, "aspect_ratio_invalid"],
    [{ prompt: "x", size: "1x1" }, "size_out_of_bounds"],
  ];
  for (const [request, code] of cases) {
    const result = await generateVideo(request, { provider: videoProvider(), fetch });
    assert.equal(result.ok, false, code);
    assert.equal(result.error.category, "validation", code);
    assert.equal(result.error.code, code);
    assert.equal(result.polls, 0);
    assert.equal(result.attempts.length, 0);
  }
  assert.equal(called, 0);
  assert.equal(validateVideoRequest({ prompt: "x", durationSeconds: 30 }).ok, true);
  assert.equal(validateVideoRequest({ prompt: "x", durationSeconds: 31 }).ok, false);
});

test("video submit 5xx is not retried by default and retried once when retryServerErrors is true", async () => {
  const defaultRun = recorder([reply(500, { error: { message: "video backend down" } })]);
  const failed = await generateVideo({ prompt: "x" }, { provider: videoProvider(), fetch: defaultRun.fetch });
  assert.equal(failed.ok, false);
  assert.equal(failed.error.category, "server");
  assert.equal(failed.errors[0].message.includes("video backend down"), true);
  assert.equal(defaultRun.calls.length, 1, "non-idempotent submit is not retried blindly");

  const optIn = recorder([
    (i, call) => call.init.method === "POST" && optIn.calls.length === 1 ? reply(502, { error: { message: "gateway" } }) : call.init.method === "POST" ? reply(200, { id: "job-9", status: "queued" }) : reply(200, { id: "job-9", status: "completed", video_url: "https://cdn.example.test/9.mp4" }),
  ]);
  const recovered = await generateVideo({ prompt: "x" }, { provider: videoProvider(), fetch: optIn.fetch, retryServerErrors: true, poll: { maxAttempts: 2, intervalMs: 1 }, sleep: sleepNoop });
  assert.equal(recovered.ok, true);
  assert.equal(optIn.calls.filter((c) => c.init.method === "POST").length, 2);
  assert.equal(recovered.attempts[0].outcome, "failure");
  assert.equal(recovered.attempts[0].status, 502);
  assert.equal(recovered.attempts[1].outcome, "success");
  assert.equal(recovered.errors.length, 1);
  assert.equal(recovered.jobId, "job-9");
});

test("video submit immediate completion needs a valid video URL; failed submit status is job_failed", async () => {
  const immediate = recorder([reply(200, { id: "job-1", status: "succeeded", video_url: "https://cdn.example.test/one.mp4" })]);
  const done = await generateVideo({ prompt: "x" }, { provider: videoProvider(), fetch: immediate.fetch });
  assert.equal(done.ok, true);
  assert.equal(done.polls, 0);
  assert.equal(done.videoUrl, "https://cdn.example.test/one.mp4");
  assert.equal(done.attempts.length, 1);

  const badUrl = await generateVideo({ prompt: "x" }, { provider: videoProvider(), fetch: recorder([reply(200, { id: "job-2", status: "succeeded" })]).fetch });
  assert.equal(badUrl.ok, false);
  assert.equal(badUrl.error.category, "invalid_response");
  assert.equal(badUrl.error.code, "missing_video_url");
  assert.equal(badUrl.status, "succeeded");

  const failedSubmit = await generateVideo({ prompt: "x" }, { provider: videoProvider(), fetch: recorder([reply(200, { id: "job-3", status: "failed", error: "policy" })]).fetch });
  assert.equal(failedSubmit.ok, false);
  assert.equal(failedSubmit.error.category, "job_failed");
  assert.equal(failedSubmit.status, "failed");
  assert.equal(failedSubmit.error.message, "policy");
});

test("video job failure during polling returns job_failed with job id and structured attempts", async () => {
  const { fetch, calls } = recorder([
    reply(200, { id: "job-7", status: "queued" }),
    reply(200, { id: "job-7", status: "processing" }),
    reply(200, { id: "job-7", status: "failed", error: "content rejected" }),
  ]);
  const sleeps = [];
  const result = await generateVideo({ prompt: "x" }, { provider: videoProvider(), fetch, sleep: async (ms) => { sleeps.push(ms); }, poll: { maxAttempts: 5, intervalMs: 4 } });
  assert.equal(result.ok, false);
  assert.equal(result.error.category, "job_failed");
  assert.equal(result.error.message, "content rejected");
  assert.equal(result.jobId, "job-7");
  assert.equal(result.status, "failed");
  assert.equal(result.polls, 2);
  assert.equal(calls.length, 3);
  assert.deepEqual(sleeps, [4]);
  assert.equal(result.attempts.length, 3);
  assert.equal(result.attempts[2].outcome, "failure");
  assert.equal(result.attempts[2].jobStatus, "failed");
  assert.equal(result.errors[result.errors.length - 1].category, "job_failed");
});

test("video polling stops at maxAttempts with poll_exhausted (bounded, no extra sleep)", async () => {
  const { fetch, calls } = recorder((i) => i === 0 ? reply(200, { id: "job-8", status: "queued" }) : reply(200, { id: "job-8", status: "processing" }));
  const sleeps = [];
  const result = await generateVideo({ prompt: "x" }, { provider: videoProvider(), fetch, sleep: async (ms) => { sleeps.push(ms); }, poll: { maxAttempts: 3, intervalMs: 5 } });
  assert.equal(result.ok, false);
  assert.equal(result.error.category, "poll_exhausted");
  assert.equal(result.jobId, "job-8");
  assert.equal(result.status, "processing");
  assert.equal(result.polls, 3);
  assert.equal(calls.length, 4);
  assert.equal(result.attempts.length, 4);
  assert.deepEqual(sleeps, [5, 5]);
  assert.equal(result.errors[result.errors.length - 1].category, "poll_exhausted");
});

test("video polling stops at maxTotalMs using injectable now/sleep and clamped wait", async () => {
  let clock = 1000;
  const { fetch, calls } = recorder((i) => i === 0 ? reply(200, { id: "job-t", status: "queued" }) : reply(200, { id: "job-t", status: "processing" }));
  const sleeps = [];
  const result = await generateVideo({ prompt: "x" }, {
    provider: videoProvider(), fetch, now: () => clock,
    sleep: async (ms) => { sleeps.push(ms); clock += ms; },
    poll: { maxAttempts: 10, intervalMs: 100, maxTotalMs: 150 },
  });
  assert.equal(result.ok, false);
  assert.equal(result.error.category, "poll_exhausted");
  assert.equal(result.polls, 2, "third poll is not sent after the time budget is spent");
  assert.equal(calls.length, 3, "one submit + two polls");
  assert.deepEqual(sleeps, [100, 50]);
});

test("video poll: 429 stops immediately, 5xx/timeout retries within poll budget, unknown status stops", async () => {
  const limited = recorder([reply(200, { id: "j1", status: "queued" }), reply(429, { error: { message: "limit" } })]);
  const rate = await generateVideo({ prompt: "x" }, { provider: videoProvider(), fetch: limited.fetch, sleep: sleepNoop, poll: { maxAttempts: 4, intervalMs: 1 } });
  assert.equal(rate.ok, false);
  assert.equal(rate.error.category, "rate_limit");
  assert.equal(limited.calls.length, 2);

  const transient = recorder([
    reply(200, { id: "j2", status: "queued" }),
    reply(200, { id: "j2", status: "processing" }),
    reply(503, { error: { message: "busy" } }),
    reply(200, { id: "j2", status: "completed", video_url: "https://cdn.example.test/j2.mp4" }),
  ]);
  const recovered = await generateVideo({ prompt: "x" }, { provider: videoProvider(), fetch: transient.fetch, sleep: sleepNoop, poll: { maxAttempts: 4, intervalMs: 1 } });
  assert.equal(recovered.ok, true);
  assert.equal(recovered.videoUrl, "https://cdn.example.test/j2.mp4");
  assert.equal(recovered.polls, 3);
  assert.equal(recovered.errors.length, 1);
  assert.equal(recovered.errors[0].category, "server");
  assert.equal(recovered.attempts[2].status, 503);

  const unknown = recorder([reply(200, { id: "j3", status: "queued" }), reply(200, { id: "j3", status: "mystery" })]);
  const odd = await generateVideo({ prompt: "x" }, { provider: videoProvider(), fetch: unknown.fetch, sleep: sleepNoop, poll: { maxAttempts: 4, intervalMs: 1 } });
  assert.equal(odd.ok, false);
  assert.equal(odd.error.category, "invalid_response");
  assert.equal(odd.error.code, "unknown_video_status");
  assert.equal(odd.status, "unknown");
});

test("video polling with custom status values treats unrecognized values as unknown and missing status as unknown", () => {
  assert.equal(parseVideoStatusResponse({ status: "queued" }).status, "queued");
  assert.equal(parseVideoStatusResponse({ status: "processing" }).status, "processing");
  assert.equal(parseVideoStatusResponse({ status: "completed", video_url: "https://x.test/v.mp4" }).status, "succeeded");
  assert.equal(parseVideoStatusResponse({ status: "completed", video_url: "https://x.test/v.mp4" }).videoUrl, "https://x.test/v.mp4");
  assert.equal(parseVideoStatusResponse({ status: "failed", error: "nope" }).status, "failed");
  assert.equal(parseVideoStatusResponse({ status: "failed", error: "nope" }).error, "nope");
  assert.equal(parseVideoStatusResponse({ status: "weird" }).status, "unknown");
  assert.equal(parseVideoStatusResponse({}).status, "unknown");
  assert.equal(parseVideoStatusResponse({ ok: true, state: "OK", result: { url: "https://cdn.test/v.mp4" } }, { responseFields: { status: "state", videoUrl: "result.url" }, statusValues: { succeeded: ["ok"] } }).status, "succeeded");
  assert.throws(() => parseVideoStatusResponse("nope"), (error) => error instanceof ProviderError && error.category === "invalid_response");
  assert.throws(() => parseVideoSubmitResponse({ status: "queued" }), (error) => error.code === "missing_job_id");
  assert.equal(parseVideoSubmitResponse({ task_id: 42 }, { responseFields: { jobId: "task_id" } }).jobId, "42");
});

test("image response normalization handles b64, data URLs, jpeg detection, URLs, caps and malformed items", () => {
  assert.equal(normalizeImageItem({ b64_json: JPEG_B64 }, 0).mimeType, "image/jpeg");
  const fromData = normalizeImageItem({ b64_json: "data:image/webp;base64," + PNG_B64 }, 1);
  assert.equal(fromData.mimeType, "image/webp");
  assert.ok(fromData.dataUrl.startsWith("data:image/webp;base64,"));
  const urlItem = normalizeImageItem({ url: "https://cdn.example.test/pic.webp" }, 2);
  assert.equal(urlItem.source, "url");
  assert.equal(urlItem.mimeType, "image/webp");
  const both = normalizeImageItem({ b64_json: PNG_B64, url: "https://cdn.example.test/pic.png" }, 0, { preferUrl: true });
  assert.equal(both.source, "url");
  const capped = parseImageResponse({ data: Array.from({ length: 8 }, () => ({ b64_json: PNG_B64 })) }, { maxItems: 10 });
  assert.equal(capped.length, MAX_IMAGES_PER_CALL, "hard budget caps normalized images at 4");
  assert.equal(parseImageResponse({ data: [] }).length, 0);
  assert.throws(() => normalizeImageItem({}), (error) => error.code === "invalid_image_item");
  assert.throws(() => normalizeImageItem({ b64_json: "not base64!!" }), (error) => error.code === "invalid_image_data");
  assert.throws(() => normalizeImageItem({ url: "file:///etc/passwd" }), (error) => error.code === "invalid_image_url");
  assert.equal(parseImageResponse({ data: [] }).length, 0, "empty data array itself is allowed here");
});

test("parseImageResponse rejects malformed payload and generateImage surfaces empty data as invalid_response", async () => {
  assert.throws(() => parseImageResponse(null), (error) => error.code === "invalid_image_response");
  assert.throws(() => parseImageResponse({}), (error) => error.code === "invalid_image_response");
  const empty = await generateImage({ prompt: "x" }, { provider: provider(), fetch: recorder([reply(200, { data: [] })]).fetch });
  assert.equal(empty.ok, false);
  assert.equal(empty.error.category, "invalid_response");
  assert.equal(empty.error.code, "empty_image_response");
  assert.equal(empty.attempts.length, 1);
  assert.equal(empty.attempts[0].outcome, "failure");
  assert.equal(empty.errors[0].code, "empty_image_response");
});

test("classifyProviderError maps status codes, thrown errors and pre-classified shapes", () => {
  assert.equal(classifyProviderError(401), "auth");
  assert.equal(classifyProviderError(403), "auth");
  assert.equal(classifyProviderError(429), "rate_limit");
  assert.equal(classifyProviderError(408), "timeout");
  assert.equal(classifyProviderError(500), "server");
  assert.equal(classifyProviderError(404), "client");
  assert.equal(classifyProviderError(new ProviderError("rate_limit", "x")), "rate_limit");
  assert.equal(classifyProviderError({ status: 403 }), "auth");
  assert.equal(classifyProviderError({ statusCode: 429 }), "rate_limit");
  assert.equal(classifyProviderError({ name: "TimeoutError", message: "slow" }), "timeout");
  assert.equal(classifyProviderError(new Error("fetch failed")), "network");
  assert.equal(classifyProviderError(new Error("socket timed out")), "timeout");
  assert.equal(classifyProviderError("HTTP 502"), "server");
  assert.equal(classifyProviderError({ code: "ECONNREFUSED" }), "network");
  assert.equal(classifyProviderError(null), "unknown");
});

test("buildImageRequest and provider headers merge predictably", () => {
  const spec = buildImageRequest(provider({ headers: { "X-Custom": "1", "content-type": "application/json; charset=utf-8" } }), { prompt: "p", count: 3, size: "1024x1536", output: "url" });
  assert.equal(spec.url, "https://api.example.test/v1/images/generations");
  assert.equal(spec.method, "POST");
  assert.equal(spec.headers["X-Custom"], "1");
  assert.equal(spec.headers["content-type"], "application/json; charset=utf-8");
  assert.equal(spec.headers["Content-Type"], undefined, "case-insensitive override removes the default");
  assert.equal(spec.headers.Authorization, "Bearer test-secret-key");
  assert.deepEqual(JSON.parse(spec.body), { model: "img-model", prompt: "p", n: 3, size: "1024x1536", response_format: "url" });
  assert.throws(() => buildImageRequest(provider({ kind: "" }), { prompt: "p" }), (error) => error.category === "provider_unconfigured");
  assert.throws(() => buildImageRequest(provider(), { prompt: "" }), (error) => error.code === "prompt_required");
});
