import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync, realpathSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { stripTypeScriptTypes } from "node:module";
import vm from "node:vm";
import {
  MAX_REFERENCE_IMAGE_BYTES, ASYNC_VIDEO_PROVIDER_KIND, OPENAI_IMAGE_PROVIDER_KIND,
  buildVideoSubmitRequest, buildVideoPollRequest, generateVideo, validateVideoRequest, resolveVideoProtocol,
} from "../src/main/media-generation.ts";
import {
  callLocalTool, configureMediaGenerationTools, configureTools, listToolDefs,
} from "../src/main/agent-tools.ts";
import { grantAccess } from "../src/main/access-grants.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00]);
const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
const PNG_B64 = PNG_BYTES.toString("base64");
const PNG_DATA_URL = "data:image/png;base64," + PNG_B64;
const JPEG_B64 = JPEG_BYTES.toString("base64");
const JPEG_DATA_URL = "data:image/jpeg;base64," + JPEG_B64;

function makeVideoProvider(overrides = {}) {
  return { id: "prov-vid", kind: ASYNC_VIDEO_PROVIDER_KIND, baseUrl: "https://video.example.test/v1", apiKey: "test-video-key", model: "vid-model", ...overrides };
}
function okReply(body) {
  return { ok: true, status: 200, text: async () => JSON.stringify(body) };
}
function recorder(handler) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    return handler(calls.length - 1, calls[calls.length - 1]);
  };
  return { fetch, calls };
}
function headerKeys(headers) {
  return Object.keys(headers).map((key) => key.toLowerCase());
}
function immediateSuccess(jobId = "job-1") {
  return recorder(() => okReply({ id: jobId, status: "succeeded", video_url: "https://cdn.example.test/" + jobId + ".mp4" }));
}
function queuedThenDone(jobId = "job-1") {
  return recorder((index, call) => call.init.method === "POST"
    ? okReply({ id: jobId, status: "queued" })
    : okReply({ id: jobId, status: "completed", video_url: "https://cdn.example.test/" + jobId + ".mp4" }));
}
async function withTempDir(fn) {
  const dir = await mkdtemp(join(tmpdir(), "orbit-media-video-frames-"));
  try { return await fn(dir); } finally { await rm(dir, { recursive: true, force: true, maxRetries: 3 }); }
}
function formFieldNames(form) {
  return [...new Set([...form.keys()])];
}

test("firstFrame only: generateVideo sends multipart with normal fields and one first_frame file", async () => {
  const { fetch, calls } = immediateSuccess("job-first");
  const provider = makeVideoProvider({ headers: { "Content-Type": "application/json", "X-Trace": "frames-1" } });
  const result = await generateVideo({
    prompt: "  animate this  ",
    durationSeconds: 8,
    size: "1280x720",
    aspectRatio: "16:9",
    firstFrame: { dataUrl: PNG_DATA_URL, name: "../../Evil First.png" },
  }, { provider, fetch });
  assert.equal(result.ok, true, JSON.stringify(result.error));
  assert.equal(result.videoUrl, "https://cdn.example.test/job-first.mp4");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://video.example.test/v1/videos/generations");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(headerKeys(calls[0].init.headers).includes("content-type"), false, "fetch must set the multipart boundary itself");
  assert.equal(calls[0].init.headers.Authorization, "Bearer test-video-key");
  assert.equal(calls[0].init.headers["X-Trace"], "frames-1");
  const form = calls[0].init.body;
  assert.ok(form instanceof FormData);
  assert.deepEqual(formFieldNames(form).sort(), ["aspect_ratio", "duration", "first_frame", "model", "prompt", "size"]);
  assert.equal(form.get("model"), "vid-model");
  assert.equal(form.get("prompt"), "animate this");
  assert.equal(form.get("duration"), "8");
  assert.equal(form.get("size"), "1280x720");
  assert.equal(form.get("aspect_ratio"), "16:9");
  assert.equal(form.get("last_frame"), null);
  const file = form.get("first_frame");
  assert.ok(file instanceof Blob);
  assert.equal(file.name, "Evil_First.png");
  assert.equal(file.type, "image/png");
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), PNG_BYTES);
  assert.equal(JSON.stringify(result).includes("test-video-key"), false);
  assert.equal(JSON.stringify(result).includes(PNG_B64), false);
});

test("both frames: buildVideoSubmitRequest sends first_frame and last_frame multipart files with default duration", async () => {
  const spec = buildVideoSubmitRequest(makeVideoProvider(), {
    prompt: "walk",
    size: "1920x1080",
    aspectRatio: "16:9",
    firstFrame: { dataUrl: PNG_DATA_URL, name: "start.png" },
    lastFrame: { dataUrl: JPEG_DATA_URL, name: "end.jpg" },
  });
  assert.equal(spec.method, "POST");
  assert.equal(spec.url, "https://video.example.test/v1/videos/generations");
  assert.equal(headerKeys(spec.headers).includes("content-type"), false);
  assert.ok(spec.body instanceof FormData);
  const form = spec.body;
  assert.equal(form.get("duration"), "5");
  assert.equal(form.get("size"), "1920x1080");
  assert.equal(form.get("aspect_ratio"), "16:9");
  const first = form.get("first_frame");
  assert.ok(first instanceof Blob);
  assert.equal(first.name, "start.png");
  assert.equal(first.type, "image/png");
  assert.deepEqual(Buffer.from(await first.arrayBuffer()), PNG_BYTES);
  const last = form.get("last_frame");
  assert.ok(last instanceof Blob);
  assert.equal(last.name, "end.jpg");
  assert.equal(last.type, "image/jpeg");
  assert.deepEqual(Buffer.from(await last.arrayBuffer()), JPEG_BYTES);
});

test("provider frame field names are honored and default to first_frame / last_frame", async () => {
  assert.equal(resolveVideoProtocol().requestFields.firstFrame, "first_frame");
  assert.equal(resolveVideoProtocol().requestFields.lastFrame, "last_frame");
  assert.equal(resolveVideoProtocol({ requestFields: { firstFrame: "start_img" } }).requestFields.firstFrame, "start_img");
  assert.equal(resolveVideoProtocol({ requestFields: { firstFrame: "start_img" } }).requestFields.lastFrame, "last_frame");
  const provider = makeVideoProvider({
    video: {
      submitUrl: "https://submit.example.test/jobs/{model}",
      requestFields: { model: "model_name", prompt: "text", duration: "seconds", size: "resolution", aspectRatio: "ratio", firstFrame: "start_image", lastFrame: "end_image" },
    },
  });
  const spec = buildVideoSubmitRequest(provider, {
    prompt: "both",
    durationSeconds: 6,
    size: "1280x720",
    aspectRatio: "9:16",
    firstFrame: { dataUrl: PNG_DATA_URL, name: "a.png" },
    lastFrame: { dataUrl: JPEG_DATA_URL, name: "b.jpg" },
  });
  assert.equal(spec.url, "https://submit.example.test/jobs/vid-model");
  assert.ok(spec.body instanceof FormData);
  const form = spec.body;
  assert.equal(form.get("model_name"), "vid-model");
  assert.equal(form.get("text"), "both");
  assert.equal(form.get("seconds"), "6");
  assert.equal(form.get("resolution"), "1280x720");
  assert.equal(form.get("ratio"), "9:16");
  assert.equal(form.get("first_frame"), null);
  assert.equal(form.get("start_image").name, "a.png");
  assert.equal(form.get("end_image").name, "b.jpg");
  assert.equal(form.get("end_image").type, "image/jpeg");
  const run = immediateSuccess("job-custom");
  return generateVideo({ prompt: "both", firstFrame: { dataUrl: PNG_DATA_URL }, lastFrame: { dataUrl: JPEG_DATA_URL } }, { provider, fetch: run.fetch }).then((result) => {
    assert.equal(result.ok, true, JSON.stringify(result.error));
    const sent = run.calls[0].init.body;
    assert.ok(sent instanceof FormData);
    assert.equal(sent.get("start_image").name, "reference.png");
    assert.equal(sent.get("end_image").name, "reference.jpg");
  });
});

test("omitted frames keep the JSON submit request unchanged", async () => {
  const provider = makeVideoProvider({ video: { requestFields: { firstFrame: "start_image", lastFrame: "end_image" } } });
  const spec = buildVideoSubmitRequest(provider, { prompt: "  plain cat  ", durationSeconds: 6, size: "1280x720", aspectRatio: "16:9" });
  assert.equal(typeof spec.body, "string");
  assert.equal(spec.headers["Content-Type"], "application/json");
  assert.deepEqual(JSON.parse(spec.body), { model: "vid-model", prompt: "plain cat", duration: 6, size: "1280x720", aspect_ratio: "16:9" });
  const bare = buildVideoSubmitRequest(makeVideoProvider(), { prompt: "rain" });
  assert.deepEqual(JSON.parse(bare.body), { model: "vid-model", prompt: "rain", duration: 5 });
  const run = immediateSuccess("job-json");
  const result = await generateVideo({ prompt: "rain" }, { provider, fetch: run.fetch });
  assert.equal(result.ok, true, JSON.stringify(result.error));
  assert.equal(typeof run.calls[0].init.body, "string");
  assert.deepEqual(JSON.parse(run.calls[0].init.body), { model: "vid-model", prompt: "rain", duration: 5 });
  assert.equal(run.calls[0].init.headers["Content-Type"], "application/json");
});

test("invalid firstFrame / lastFrame payloads fail validation without fetching", async () => {
  let called = 0;
  const fetch = async () => { called += 1; return okReply({ id: "job-x", status: "succeeded", video_url: "https://cdn.example.test/x.mp4" }); };
  const oversized = "data:image/png;base64," + Buffer.alloc(MAX_REFERENCE_IMAGE_BYTES + 1).toString("base64");
  const cases = [
    [null, "reference_image_invalid"],
    ["data:image/png;base64," + PNG_B64, "reference_image_invalid"],
    [{}, "reference_image_invalid"],
    [{ dataUrl: "https://example.test/frame.png" }, "reference_image_invalid"],
    [{ dataUrl: "data:image/png,raw" }, "reference_image_invalid"],
    [{ dataUrl: "data:image/gif;base64," + Buffer.from("GIF89a").toString("base64") }, "reference_image_unsupported_type"],
    [{ dataUrl: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" }, "reference_image_unsupported_type"],
    [{ dataUrl: "data:image/png;base64," }, "reference_image_empty"],
    [{ dataUrl: "data:image/png;base64,!!!!" }, "reference_image_invalid_base64"],
    [{ dataUrl: "data:image/png;base64,AAA" }, "reference_image_invalid_base64"],
    [{ dataUrl: oversized }, "reference_image_too_large"],
  ];
  for (const field of ["firstFrame", "lastFrame"]) {
    for (const [frame, code] of cases) {
      const result = await generateVideo({ prompt: "animate", [field]: frame }, { provider: makeVideoProvider(), fetch });
      assert.equal(result.ok, false, field + " " + code);
      assert.equal(result.error.category, "validation", field + " " + code);
      assert.equal(result.error.code, code, field + " " + JSON.stringify(result.error));
      assert.equal(result.attempts.length, 0, field + " " + code);
      assert.equal(result.errors[0].code, code, field + " " + code);
    }
  }
  assert.equal(called, 0, "validation failures must never reach fetch");
  assert.equal(validateVideoRequest({ prompt: "x", firstFrame: { dataUrl: PNG_DATA_URL }, lastFrame: { dataUrl: JPEG_DATA_URL } }).ok, true);
  assert.equal(validateVideoRequest({ prompt: "x", firstFrame: { dataUrl: PNG_DATA_URL } }).ok, true);
  assert.equal(validateVideoRequest({ prompt: "x", firstFrame: { dataUrl: "data:image/gif;base64,AAAA" } }).ok, false);
  assert.equal(validateVideoRequest({ prompt: "x", lastFrame: { dataUrl: "data:image/png;base64,!!!!" } }).ok, false);
  assert.throws(() => buildVideoSubmitRequest(makeVideoProvider(), { prompt: "x", firstFrame: { dataUrl: "data:image/gif;base64,AAAA" } }),
    (error) => error.category === "validation" && error.code === "reference_image_unsupported_type");
  assert.throws(() => buildVideoSubmitRequest(makeVideoProvider(), { prompt: "x", lastFrame: { dataUrl: oversized } }),
    (error) => error.category === "validation" && error.code === "reference_image_too_large");
});

test("video frame requests keep endpoint and HTTPS rules", async () => {
  let called = 0;
  const fetch = async () => { called += 1; return okReply({ id: "job-e", status: "succeeded", video_url: "https://cdn.example.test/e.mp4" }); };
  const insecure = await generateVideo({ prompt: "x", firstFrame: { dataUrl: PNG_DATA_URL } }, { provider: makeVideoProvider({ baseUrl: "http://video.example.test/v1" }), fetch });
  assert.equal(insecure.ok, false);
  assert.equal(insecure.error.category, "validation");
  assert.equal(insecure.error.code, "insecure_endpoint");
  assert.equal(insecure.attempts.length, 0);
  const ftp = await generateVideo({ prompt: "x", lastFrame: { dataUrl: PNG_DATA_URL } }, { provider: makeVideoProvider({ video: { submitUrl: "ftp://upload.example.test/video" } }), fetch });
  assert.equal(ftp.ok, false);
  assert.equal(ftp.error.code, "unsupported_protocol");
  const creds = await generateVideo({ prompt: "x", firstFrame: { dataUrl: PNG_DATA_URL } }, { provider: makeVideoProvider({ video: { submitUrl: "https://user:pass@upload.example.test/video" } }), fetch });
  assert.equal(creds.ok, false);
  assert.equal(creds.error.code, "credentials_in_url");
  assert.equal(called, 0);
  const local = makeVideoProvider({ baseUrl: "http://127.0.0.1:8080/v1", apiKey: undefined, requiresApiKey: false });
  const run = immediateSuccess("job-local");
  const ok = await generateVideo({ prompt: "x", firstFrame: { dataUrl: PNG_DATA_URL } }, { provider: local, fetch: run.fetch });
  assert.equal(ok.ok, true, JSON.stringify(ok.error));
  assert.equal(run.calls[0].url, "http://127.0.0.1:8080/v1/videos/generations");
  assert.ok(run.calls[0].init.body instanceof FormData);
  assert.equal(headerKeys(run.calls[0].init.headers).includes("authorization"), false);
  assert.equal(headerKeys(run.calls[0].init.headers).includes("content-type"), false);
  const custom = makeVideoProvider({ video: { submitUrl: "https://upload.example.test/render/{model}?v=2" } });
  const customRun = immediateSuccess("job-custom");
  const customResult = await generateVideo({ prompt: "x", lastFrame: { dataUrl: JPEG_DATA_URL } }, { provider: custom, fetch: customRun.fetch });
  assert.equal(customResult.ok, true, JSON.stringify(customResult.error));
  assert.equal(customRun.calls[0].url, "https://upload.example.test/render/vid-model?v=2");
  assert.ok(customRun.calls[0].init.body instanceof FormData);
});

test("video polling after a multipart frame submit stays a JSON GET without a body", async () => {
  let gets = 0;
  const { fetch, calls } = recorder((index, call) => {
    if (call.init.method === "POST") return okReply({ id: "job/with space", status: "queued" });
    gets += 1;
    return gets === 1
      ? okReply({ id: "job/with space", status: "processing" })
      : okReply({ id: "job/with space", status: "completed", video_url: "https://cdn.example.test/job/with space.mp4" });
  });
  const provider = makeVideoProvider({ video: { pollUrl: "https://poll.example.test/jobs/{jobId}" } });
  const sleeps = [];
  const result = await generateVideo({ prompt: "animate", firstFrame: { dataUrl: PNG_DATA_URL }, lastFrame: { dataUrl: JPEG_DATA_URL } }, {
    provider, fetch, sleep: async (ms) => { sleeps.push(ms); }, poll: { maxAttempts: 3, intervalMs: 5, maxTotalMs: 10000 },
  });
  assert.equal(result.ok, true, JSON.stringify(result.error));
  assert.equal(result.videoUrl, "https://cdn.example.test/job/with%20space.mp4");
  assert.equal(result.polls, 2);
  assert.deepEqual(sleeps, [5]);
  assert.equal(calls.length, 3);
  assert.equal(calls[0].init.method, "POST");
  assert.ok(calls[0].init.body instanceof FormData);
  for (const pollCall of [calls[1], calls[2]]) {
    assert.equal(pollCall.init.method, "GET");
    assert.equal(pollCall.url, "https://poll.example.test/jobs/job%2Fwith%20space");
    assert.equal(pollCall.init.body, undefined);
    assert.equal(pollCall.init.headers["Content-Type"], undefined);
    assert.equal(pollCall.init.headers.Accept, "application/json");
    assert.equal(pollCall.init.headers.Authorization, "Bearer test-video-key");
  }
  assert.deepEqual(result.attempts.map((attempt) => attempt.phase + ":" + attempt.outcome), ["submit:success", "poll:pending", "poll:success"]);
  const pollSpec = buildVideoPollRequest(makeVideoProvider(), "job-1");
  assert.equal(pollSpec.method, "GET");
  assert.equal(pollSpec.url, "https://video.example.test/v1/videos/generations/job-1");
  assert.equal(pollSpec.body, undefined);
  assert.equal(pollSpec.headers.Accept, "application/json");
});

function extractIpcBlock() {
  const text = readFileSync(join(ROOT, "src/main/main.ts"), "utf8");
  const start = text.indexOf("// ---------- media generation IPC ----------");
  const end = text.indexOf("// ---------- end media generation IPC ----------");
  assert.ok(start >= 0 && end > start, "main.ts must delimit the media generation IPC block");
  return text.slice(start, end + "// ---------- end media generation IPC ----------".length);
}
function createIpcHarness(settings, fetchImpl) {
  const handlers = new Map();
  const captured = [];
  const script = stripTypeScriptTypes(extractIpcBlock(), { mode: "strip" });
  const context = vm.createContext({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    assertSender: () => {},
    readSettings: () => ({ ...settings }),
    generateImage: async () => ({ ok: false }),
    generateVideo: (request, options) => {
      captured.push(request);
      return generateVideo(request, { ...options, ...(fetchImpl ? { fetch: fetchImpl } : {}), sleep: async () => {} });
    },
    mediaGenerationProviderConfig: (kind, config) => ({ id: "configured-" + kind, kind: kind === "image" ? OPENAI_IMAGE_PROVIDER_KIND : ASYNC_VIDEO_PROVIDER_KIND, baseUrl: config.baseUrl, model: config.model, apiKey: config.apiKey }),
    AbortSignal,
  });
  new vm.Script(script + "\nregisterMediaGenIpc();", { filename: "main-media-gen-ipc.js" }).runInContext(context);
  const invoke = async (channel, input) => {
    const handler = handlers.get(channel);
    assert.ok(handler, "missing IPC handler: " + channel);
    const value = await handler({ sender: { getURL: () => "app://hymnix/index.html" } }, input);
    return value === undefined ? value : JSON.parse(JSON.stringify(value));
  };
  return { handlers, invoke, captured };
}

test("media-gen:video IPC forwards firstFrame/lastFrame and turns malformed frames into empty dataUrls", async () => {
  const settings = { imageGenBaseUrl: "", imageGenApiKey: "", imageGenModel: "", videoGenBaseUrl: "https://video.example.test/v1", videoGenApiKey: "ipc-video-secret", videoGenModel: "vid-model" };
  const { fetch, calls } = queuedThenDone("job-ipc");
  const harness = createIpcHarness(settings, fetch);
  const result = await harness.invoke("media-gen:video", {
    prompt: "animate frames", durationSeconds: 7, size: "1280x720", aspectRatio: "16:9",
    firstFrame: { name: " first.png ", dataUrl: PNG_DATA_URL },
    lastFrame: { name: "last.jpg", dataUrl: JPEG_DATA_URL },
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.kind, "video");
  assert.equal(result.videoUrl, "https://cdn.example.test/job-ipc.mp4");
  assert.equal(harness.captured.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(harness.captured[0].firstFrame)), { dataUrl: PNG_DATA_URL, name: "first.png" });
  assert.deepEqual(JSON.parse(JSON.stringify(harness.captured[0].lastFrame)), { dataUrl: JPEG_DATA_URL, name: "last.jpg" });
  assert.equal(harness.captured[0].prompt, "animate frames");
  assert.equal(harness.captured[0].durationSeconds, 7);
  assert.equal(calls.length, 2);
  const form = calls[0].init.body;
  assert.ok(form instanceof FormData);
  assert.equal(headerKeys(calls[0].init.headers).includes("content-type"), false);
  assert.equal(calls[0].init.headers.Authorization, "Bearer ipc-video-secret");
  assert.equal(form.get("first_frame").name, "first.png");
  assert.equal(form.get("first_frame").type, "image/png");
  assert.equal(form.get("last_frame").name, "last.jpg");
  assert.equal(form.get("last_frame").type, "image/jpeg");
  assert.equal(JSON.stringify(result).includes("ipc-video-secret"), false);
  assert.equal(JSON.stringify(result).includes(PNG_B64), false);

  const noFrames = await harness.invoke("media-gen:video", { prompt: "no frames" });
  assert.equal(noFrames.ok, true, JSON.stringify(noFrames));
  assert.equal(harness.captured.length, 2);
  assert.equal("firstFrame" in harness.captured[1], false);
  assert.equal("lastFrame" in harness.captured[1], false);
  assert.equal(calls.length, 4);
  const callsBeforeMalformed = calls.length;
  const malformed = await harness.invoke("media-gen:video", { prompt: "bad", firstFrame: "data:image/png;base64," + PNG_B64, lastFrame: ["not", "an", "object"] });
  assert.equal(malformed.ok, false);
  assert.equal(malformed.error.category, "validation");
  assert.equal(malformed.error.code, "reference_image_invalid");
  assert.equal(malformed.attempts.length, 0);
  assert.deepEqual(JSON.parse(JSON.stringify(harness.captured[2].firstFrame)), { dataUrl: "" });
  assert.deepEqual(JSON.parse(JSON.stringify(harness.captured[2].lastFrame)), { dataUrl: "" });
  const nulled = await harness.invoke("media-gen:video", { prompt: "bad", firstFrame: null, lastFrame: { name: "ignored.jpg" } });
  assert.equal(nulled.ok, false);
  assert.equal(nulled.error.code, "reference_image_invalid");
  assert.deepEqual(JSON.parse(JSON.stringify(harness.captured[3].firstFrame)), { dataUrl: "" });
  assert.deepEqual(JSON.parse(JSON.stringify(harness.captured[3].lastFrame)), { dataUrl: "", name: "ignored.jpg" });
  assert.equal(calls.length, callsBeforeMalformed, "malformed frames must not reach the provider");
});

test("media.generate_video reads firstFramePath and lastFramePath into multipart without leaking base64", async () => {
  await withTempDir(async (dir) => {
    mkdirSync(join(dir, "assets"), { recursive: true });
    writeFileSync(join(dir, "assets", "first.png"), PNG_BYTES);
    writeFileSync(join(dir, "assets", "last.jpg"), JPEG_BYTES);
    const { fetch, calls } = queuedThenDone("job-tool");
    configureTools(dir);
    configureMediaGenerationTools({
      resolveConfig: () => ({ baseUrl: "https://video.example.test/v1", apiKey: "tool-video-secret", model: "vid-model" }),
      fetch,
      poll: { maxAttempts: 3, intervalMs: 1, maxTotalMs: 1000 },
    });
    try {
      const result = await callLocalTool("media.generate_video", { prompt: "animate frames", firstFramePath: "assets/first.png", lastFramePath: "assets/last.jpg" });
      assert.equal(result.ok, true, JSON.stringify(result));
      assert.equal(result.result.ok, true, JSON.stringify(result.result));
      assert.equal(result.result.videoUrl, "https://cdn.example.test/job-tool.mp4");
      assert.equal(result.result.error, undefined);
      assert.equal(result.result.attempts.total, 2);
      assert.equal(calls.length, 2);
      assert.equal(calls[0].url, "https://video.example.test/v1/videos/generations");
      assert.equal(headerKeys(calls[0].init.headers).includes("content-type"), false);
      assert.equal(calls[0].init.headers.Authorization, "Bearer tool-video-secret");
      const form = calls[0].init.body;
      assert.ok(form instanceof FormData);
      assert.equal(form.get("prompt"), "animate frames");
      const first = form.get("first_frame");
      assert.equal(first.name, "first.png");
      assert.equal(first.type, "image/png");
      assert.deepEqual(Buffer.from(await first.arrayBuffer()), PNG_BYTES);
      const last = form.get("last_frame");
      assert.equal(last.name, "last.jpg");
      assert.equal(last.type, "image/jpeg");
      assert.deepEqual(Buffer.from(await last.arrayBuffer()), JPEG_BYTES);
      const serialized = JSON.stringify(result);
      assert.equal(serialized.includes(PNG_B64), false);
      assert.equal(serialized.includes(JPEG_B64), false);
      assert.equal(serialized.includes("data:image"), false);
      assert.equal(serialized.includes("tool-video-secret"), false);
    } finally {
      configureMediaGenerationTools(null);
      configureTools(process.cwd());
    }
  });
});

test("media.generate_video rejects escapes, URLs, bad types and oversized frame files without calling the provider", async () => {
  await withTempDir(async (dir) => {
    await withTempDir(async (outsideDir) => {
      mkdirSync(join(dir, "assets"), { recursive: true });
      writeFileSync(join(dir, "plain.png"), Buffer.from("not an image"));
      writeFileSync(join(dir, "ref.gif"), Buffer.from("GIF89a...."));
      writeFileSync(join(dir, "mismatch.jpg"), PNG_BYTES);
      writeFileSync(join(dir, "empty.png"), Buffer.alloc(0));
      writeFileSync(join(dir, "huge.png"), Buffer.concat([PNG_BYTES, Buffer.alloc(MAX_REFERENCE_IMAGE_BYTES)]));
      const outsideFile = join(outsideDir, "outside.png");
      writeFileSync(outsideFile, PNG_BYTES);
      let called = 0;
      const fetch = async () => { called += 1; return okReply({ id: "job-no", status: "succeeded", video_url: "https://cdn.example.test/no.mp4" }); };
      configureTools(dir);
      configureMediaGenerationTools({ resolveConfig: () => ({ baseUrl: "https://video.example.test/v1", apiKey: "tool-video-secret", model: "vid-model" }), fetch });
      try {
        const cases = [
          [outsideFile, "out_of_scope"],
          [relative(dir, outsideFile), "out_of_scope"],
          ["https://example.test/frame.png", "reference_image_path_invalid"],
          ["data:image/png;base64," + PNG_B64, "reference_image_path_invalid"],
          ["", "reference_image_path_invalid"],
          [7, "reference_image_path_invalid"],
          ["missing.png", "not_found"],
          ["assets", "not_a_file"],
          ["empty.png", "reference_image_invalid"],
          ["plain.png", "reference_image_invalid"],
          ["ref.gif", "reference_image_unsupported"],
          ["mismatch.jpg", "reference_image_type_mismatch"],
          ["huge.png", "reference_image_too_large"],
        ];
        for (const field of ["firstFramePath", "lastFramePath"]) {
          for (const [value, code] of cases) {
            const result = await callLocalTool("media.generate_video", { prompt: "animate", [field]: value });
            assert.equal(result.ok, false, field + " " + String(value));
            assert.equal(result.error, code, field + " " + String(value) + " -> " + JSON.stringify(result));
            assert.equal(JSON.stringify(result).includes(PNG_B64), false);
          }
        }
        const mixed = await callLocalTool("media.generate_video", { prompt: "animate", firstFramePath: "mismatch.jpg", lastFramePath: "https://example.test/frame.png" });
        assert.equal(mixed.ok, false);
        assert.equal(mixed.error, "reference_image_type_mismatch");
        assert.equal(called, 0, "rejected frames must never reach the provider");
      } finally {
        configureMediaGenerationTools(null);
        configureTools(process.cwd());
      }
    });
  });
});

test("media.generate_video accepts frame files inside an access-granted folder", async () => {
  await withTempDir(async (dir) => {
    await withTempDir(async (outside) => {
      const grantedFile = join(outside, "granted.jpg");
      writeFileSync(grantedFile, JPEG_BYTES);
      const { fetch, calls } = immediateSuccess("job-grant");
      configureTools(dir);
      grantAccess(realpathSync(outside), "write");
      configureMediaGenerationTools({ resolveConfig: () => ({ baseUrl: "https://video.example.test/v1", apiKey: "tool-video-secret", model: "vid-model" }), fetch });
      try {
        const result = await callLocalTool("media.generate_video", { prompt: "animate", firstFramePath: grantedFile });
        assert.equal(result.ok, true, JSON.stringify(result));
        assert.equal(result.result.ok, true, JSON.stringify(result.result));
        const form = calls[0].init.body;
        assert.ok(form instanceof FormData);
        const first = form.get("first_frame");
        assert.equal(first.type, "image/jpeg");
        assert.equal(first.name, "granted.jpg");
      } finally {
        configureMediaGenerationTools(null);
        configureTools(process.cwd());
      }
    });
  });
});

test("media.generate_video schema and shared protocol expose frame inputs without changing result shapes", () => {
  const def = listToolDefs().find((item) => item.name === "media.generate_video");
  assert.ok(def);
  assert.equal(def.schema.properties.firstFramePath.type, "string");
  assert.equal(def.schema.properties.lastFramePath.type, "string");
  assert.deepEqual(def.schema.required, ["prompt"]);
  assert.equal(def.schema.properties.durationSeconds.minimum, 1);
  const protocol = readFileSync(join(ROOT, "src/shared/protocol.ts"), "utf8");
  assert.ok(protocol.includes("export type MediaGenVideoInput = { prompt: string; durationSeconds?: number; size?: string; aspectRatio?: string; model?: string; firstFrame?: MediaGenReferenceImage; lastFrame?: MediaGenReferenceImage };"));
  assert.ok(protocol.includes("export type MediaGenReferenceImage = { name?: string; dataUrl: string };"));
  const resultStart = protocol.indexOf("export type MediaGenVideoResult =");
  const resultEnd = protocol.indexOf("export type MediaGenApi =", resultStart);
  assert.ok(resultStart >= 0 && resultEnd > resultStart);
  const resultBlock = protocol.slice(resultStart, resultEnd);
  assert.ok(resultBlock.includes("status: \"succeeded\""));
  assert.equal(resultBlock.includes("firstFrame"), false);
  assert.equal(resultBlock.includes("lastFrame"), false);
  const preload = readFileSync(join(ROOT, "src/preload/preload.ts"), "utf8");
  assert.ok(preload.includes("ipcRenderer.invoke(\"media-gen:video\", input)"));
});
