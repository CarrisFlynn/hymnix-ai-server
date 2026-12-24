import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { mkdtemp, rm, readFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import { stripTypeScriptTypes } from "node:module";
import vm from "node:vm";
import {
  callLocalTool, configureMediaGenerationTools, configureTools, hasLocalTool, isDangerousTool,
  listToolDefs, mediaGenerationProviderConfig,
} from "../src/main/agent-tools.ts";
import { generateImage, generateVideo } from "../src/main/media-generation.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PNG_B64 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5]).toString("base64");

async function withTempDir(fn) {
  const dir = await mkdtemp(join(tmpdir(), "orbit-media-gen-"));
  try { return await fn(dir); } finally { await rm(dir, { recursive: true, force: true, maxRetries: 3 }); }
}

async function withServer(handler, fn) {
  const requests = [];
  const server = createServer((req, res) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const bodyText = Buffer.concat(chunks).toString("utf8");
      const record = { method: req.method, url: req.url, headers: req.headers, body: bodyText ? JSON.parse(bodyText) : undefined };
      requests.push(record);
      try { handler(record, res, requests); } catch (error) { res.writeHead(500); res.end(String(error)); }
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  try { return await fn({ baseUrl: "http://127.0.0.1:" + port, requests }); }
  finally { server.closeAllConnections?.(); await new Promise((resolve) => server.close(resolve)); }
}

function jsonReply(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

function extractIpcBlock() {
  const text = readFileSync(join(ROOT, "src/main/main.ts"), "utf8");
  const start = text.indexOf("// ---------- media generation IPC ----------");
  const end = text.indexOf("// ---------- end media generation IPC ----------");
  assert.ok(start >= 0 && end > start, "main.ts must delimit the media generation IPC block");
  return text.slice(start, end + "// ---------- end media generation IPC ----------".length);
}

function createIpcHarness(settings) {
  const handlers = new Map();
  const current = { ...settings };
  const script = stripTypeScriptTypes(extractIpcBlock(), { mode: "strip" });
  const context = vm.createContext({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    assertSender: () => {},
    readSettings: () => ({ ...current }),
    generateImage, generateVideo, mediaGenerationProviderConfig, AbortSignal,
  });
  new vm.Script(script + "\nregisterMediaGenIpc();", { filename: "main-media-gen-ipc.js" }).runInContext(context);
  const invoke = async (channel, input) => {
    const handler = handlers.get(channel);
    assert.ok(handler, "missing IPC handler: " + channel);
    const value = await handler({ sender: { getURL: () => "app://hymnix/index.html" } }, input);
    return value === undefined ? value : JSON.parse(JSON.stringify(value));
  };
  return { handlers, invoke };
}

test("media generation provider config parses settings and allows keyless loopback", () => {
  const image = mediaGenerationProviderConfig("image", { baseUrl: " https://api.example.test/v1 ", apiKey: " secret-key ", model: " img-model " });
  assert.equal(image.id, "configured-image");
  assert.equal(image.kind, "openai-image");
  assert.equal(image.baseUrl, "https://api.example.test/v1");
  assert.equal(image.apiKey, "secret-key");
  assert.equal(image.model, "img-model");
  assert.equal(image.requiresApiKey, undefined);
  const loopback = mediaGenerationProviderConfig("image", { baseUrl: "http://127.0.0.1:9999/v1", apiKey: "", model: "local" });
  assert.equal(loopback.requiresApiKey, false);
  const video = mediaGenerationProviderConfig("video", { baseUrl: "http://localhost:9999/v1", apiKey: "v-key", model: "v-model" });
  assert.equal(video.id, "configured-video");
  assert.equal(video.kind, "async-video");
  assert.equal(video.requiresApiKey, false);
  const empty = mediaGenerationProviderConfig("image", null);
  assert.equal(empty.baseUrl, "");
  assert.equal(empty.model, "");
});

test("media generation tools are registered with bounded schemas", () => {
  const defs = listToolDefs();
  const image = defs.find((item) => item.name === "media.generate_image");
  const video = defs.find((item) => item.name === "media.generate_video");
  assert.ok(image && video);
  assert.equal(hasLocalTool("media.generate_image"), true);
  assert.equal(hasLocalTool("media.generate_video"), true);
  assert.equal(isDangerousTool("media.generate_image"), false);
  assert.equal(isDangerousTool("media.generate_video"), false);
  assert.deepEqual(image.schema.required, ["prompt"]);
  assert.deepEqual(video.schema.required, ["prompt"]);
  assert.equal(image.schema.properties.prompt.type, "string");
  assert.equal(image.schema.properties.size.type, "string");
  assert.equal(image.schema.properties.count.minimum, 1);
  assert.equal(image.schema.properties.count.maximum, 4);
  assert.equal(image.schema.properties.model.type, "string");
  assert.equal(video.schema.properties.durationSeconds.minimum, 1);
  assert.equal(video.schema.properties.durationSeconds.maximum, 30);
  assert.equal(video.schema.properties.aspectRatio.type, "string");
  assert.equal(video.schema.properties.size.type, "string");
  assert.equal(video.schema.properties.model.type, "string");
});

test("missing generation config fails with provider_unconfigured for both tools", async () => {
  await withTempDir(async (dir) => {
    configureTools(dir);
    configureMediaGenerationTools({ resolveConfig: () => ({ baseUrl: "", apiKey: "", model: "" }) });
    const image = await callLocalTool("media.generate_image", { prompt: "a cat" });
    assert.equal(image.ok, false);
    assert.equal(image.error, "provider_unconfigured");
    const video = await callLocalTool("media.generate_video", { prompt: "a cat" });
    assert.equal(video.ok, false);
    assert.equal(video.error, "provider_unconfigured");
    configureMediaGenerationTools(null);
    const noRuntime = await callLocalTool("media.generate_image", { prompt: "a cat" });
    assert.equal(noRuntime.ok, false);
    assert.equal(noRuntime.error, "provider_unconfigured");
  });
});

test("media.generate_image saves data-URL images under .orbit/generated with bounded unique names", async () => {
  await withTempDir(async (dir) => {
    await withServer((request, res) => {
      if (request.method === "POST" && request.url === "/v1/images/generations") {
        jsonReply(res, 200, { data: [{ b64_json: PNG_B64 }, { b64_json: PNG_B64 }] });
      } else jsonReply(res, 404, { error: "not found" });
    }, async ({ baseUrl, requests }) => {
      configureTools(dir);
      configureMediaGenerationTools({ resolveConfig: () => ({ baseUrl: baseUrl + "/v1", apiKey: "", model: "test-image-model" }) });
      const result = await callLocalTool("media.generate_image", { prompt: "  two cats  ", size: "1024x1024", count: 2 });
      assert.equal(result.ok, true, JSON.stringify(result));
      assert.equal(result.result.ok, true, JSON.stringify(result.result));
      assert.equal(result.result.files.length, 2);
      assert.notEqual(result.result.files[0], result.result.files[1]);
      for (const file of result.result.files) {
        assert.match(file, /^\.orbit\/generated\/image-\d+-[0-9a-f]{8}-\d+\.png$/);
        assert.equal(existsSync(join(dir, file)), true);
        const bytes = await readFile(join(dir, file));
        assert.equal(bytes.toString("base64"), PNG_B64);
      }
      assert.equal(result.result.urls, undefined);
      assert.equal(result.result.attempts.total, 1);
      assert.equal(result.result.attempts.success, 1);
      assert.equal(JSON.stringify(result.result).includes("data:image"), false);
      assert.equal(JSON.stringify(result.result).includes(PNG_B64), false);
      assert.equal(requests.length, 1);
      assert.equal(requests[0].url, "/v1/images/generations");
      assert.equal(requests[0].body.model, "test-image-model");
      assert.equal(requests[0].body.prompt, "two cats");
      assert.equal(requests[0].body.n, 2);
    });
  });
});

test("media.generate_image returns URL-only images in urls without downloading", async () => {
  await withTempDir(async (dir) => {
    await withServer((request, res) => {
      if (request.method === "POST" && request.url === "/v1/images/generations") {
        jsonReply(res, 200, { data: [{ url: "http://127.0.0.1:1/never-downloaded.png" }] });
      } else jsonReply(res, 500, { error: "should not fetch image url" });
    }, async ({ baseUrl, requests }) => {
      configureTools(dir);
      configureMediaGenerationTools({ resolveConfig: () => ({ baseUrl: baseUrl + "/v1", apiKey: "", model: "test-image-model" }) });
      const result = await callLocalTool("media.generate_image", { prompt: "url only" });
      assert.equal(result.ok, true, JSON.stringify(result));
      assert.equal(result.result.ok, true);
      assert.deepEqual(result.result.files, []);
      assert.deepEqual(result.result.urls, ["http://127.0.0.1:1/never-downloaded.png"]);
      assert.equal(requests.length, 1);
      assert.equal(existsSync(join(dir, ".orbit")), false);
    });
  });
});

test("media-gen:image IPC returns safe image results, redacts the API key, and handles missing config", async () => {
  await withTempDir(async (dir) => {
    await withServer((request, res) => {
      if (request.headers.authorization === "Bearer sk-secret-image-key") {
        jsonReply(res, 200, { data: [{ b64_json: PNG_B64 }] });
      } else {
        jsonReply(res, 401, { error: { message: "bad credential sk-secret-image-key" } });
      }
    }, async ({ baseUrl, requests }) => {
      const harness = createIpcHarness({
        imageGenBaseUrl: baseUrl + "/v1", imageGenApiKey: "sk-secret-image-key", imageGenModel: "img-model",
        videoGenBaseUrl: "", videoGenApiKey: "", videoGenModel: "",
      });
      const result = await harness.invoke("media-gen:image", { prompt: "a cat", size: "1024x1024", count: 1 });
      assert.equal(result.ok, true, JSON.stringify(result));
      assert.equal(result.kind, "image");
      assert.equal(result.providerId, "configured-image");
      assert.equal(result.model, "img-model");
      assert.equal(result.images.length, 1);
      assert.equal(result.images[0].mimeType, "image/png");
      assert.ok(result.images[0].dataUrl.startsWith("data:image/png;base64,"));
      assert.equal(result.images[0].b64Json, undefined);
      assert.equal(result.attempts[0].outcome, "success");
      assert.deepEqual(result.errors, []);
      assert.equal(JSON.stringify(result).includes("sk-secret-image-key"), false);
      assert.equal(requests[0].url, "/v1/images/generations");
      assert.equal(requests[0].headers.authorization, "Bearer sk-secret-image-key");
      assert.equal(requests[0].body.model, "img-model");
      assert.equal(requests[0].body.n, 1);
      // A key echoed back by an upstream 401 must never reach the renderer.
      const unauthorized = createIpcHarness({
        imageGenBaseUrl: baseUrl + "/v1", imageGenApiKey: "sk-wrong-key", imageGenModel: "img-model",
        videoGenBaseUrl: "", videoGenApiKey: "", videoGenModel: "",
      });
      const failure = await unauthorized.invoke("media-gen:image", { prompt: "a cat" });
      assert.equal(failure.ok, false);
      assert.equal(failure.error.category, "auth");
      assert.equal(JSON.stringify(failure).includes("sk-wrong-key"), false);
      assert.equal(failure.attempts.length, 1);
      // Missing configuration is a typed provider_unconfigured failure, not a success.
      const missing = createIpcHarness({ imageGenBaseUrl: "", imageGenApiKey: "", imageGenModel: "", videoGenBaseUrl: "", videoGenApiKey: "", videoGenModel: "" });
      const unconfigured = await missing.invoke("media-gen:image", { prompt: "a cat" });
      assert.equal(unconfigured.ok, false);
      assert.equal(unconfigured.error.category, "provider_unconfigured");
      assert.deepEqual(unconfigured.images, []);
    });
  });
});

test("media-gen:video IPC uses the default async protocol and returns the video URL safely", async () => {
  await withTempDir(async () => {
    await withServer((request, res) => {
      if (request.method === "POST" && request.url === "/v1/videos/generations") {
        jsonReply(res, 200, { id: "job-42", status: "queued" });
      } else if (request.method === "GET" && request.url === "/v1/videos/generations/job-42") {
        jsonReply(res, 200, { status: "succeeded", video_url: "https://cdn.example.test/out.mp4" });
      } else jsonReply(res, 404, { error: "unexpected request" });
    }, async ({ baseUrl, requests }) => {
      const secret = "sk-secret-video-key";
      const harness = createIpcHarness({
        imageGenBaseUrl: "", imageGenApiKey: "", imageGenModel: "",
        videoGenBaseUrl: baseUrl + "/v1", videoGenApiKey: secret, videoGenModel: "vid-model",
      });
      const result = await harness.invoke("media-gen:video", { prompt: "rolling waves", durationSeconds: 4, aspectRatio: "16:9" });
      assert.equal(result.ok, true, JSON.stringify(result));
      assert.equal(result.kind, "video");
      assert.equal(result.providerId, "configured-video");
      assert.equal(result.model, "vid-model");
      assert.equal(result.jobId, "job-42");
      assert.equal(result.status, "succeeded");
      assert.equal(result.videoUrl, "https://cdn.example.test/out.mp4");
      assert.equal(result.polls, 1);
      assert.equal(JSON.stringify(result).includes(secret), false);
      assert.equal(requests.length, 2);
      assert.equal(requests[0].method, "POST");
      assert.equal(requests[0].url, "/v1/videos/generations");
      assert.equal(requests[0].headers.authorization, "Bearer " + secret);
      assert.equal(requests[0].body.model, "vid-model");
      assert.equal(requests[0].body.prompt, "rolling waves");
      assert.equal(requests[0].body.duration, 4);
      assert.equal(requests[0].body.aspect_ratio, "16:9");
      assert.equal(requests[1].method, "GET");
      assert.equal(requests[1].url, "/v1/videos/generations/job-42");
    });
  });
});

test("preload/protocol expose the typed mediaGen bridge and settings fields", () => {
  const preload = readFileSync(join(ROOT, "src/preload/preload.ts"), "utf8");
  const protocol = readFileSync(join(ROOT, "src/shared/protocol.ts"), "utf8");
  assert.ok(preload.includes("mediaGen:"));
  assert.ok(preload.includes("ipcRenderer.invoke(\"media-gen:image\", input)"));
  assert.ok(protocol.includes("mediaGen: MediaGenApi;"));
  assert.ok(protocol.includes("export type MediaGenApi = {"));
  assert.ok(protocol.includes("image(input: MediaGenImageInput): Promise<MediaGenImageResult>;"));
  for (const field of ["imageGenBaseUrl", "imageGenApiKey", "imageGenModel", "videoGenBaseUrl", "videoGenApiKey", "videoGenModel"]) {
    assert.ok(protocol.includes(field + ": string;"), "protocol AppSettings missing " + field);
  }
  const main = readFileSync(join(ROOT, "src/main/main.ts"), "utf8");
  assert.ok(main.includes("registerMediaGenIpc();"));
  assert.ok(main.includes("configureMediaGenerationTools({ resolveConfig: (kind) => readMediaGenerationSettings(kind) });"));
});
