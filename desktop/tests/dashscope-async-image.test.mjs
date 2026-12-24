import { test } from "node:test";
import assert from "node:assert/strict";
import { buildImageRequest, generateImage, DASHSCOPE_ASYNC_IMAGE_PROVIDER_KIND, DASHSCOPE_IMAGE_PROVIDER_KIND } from "../src/main/media-generation.ts";
import { mediaGenerationProviderConfig } from "../src/main/agent-tools.ts";

const TINY_PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=";
const provider = mediaGenerationProviderConfig("image", { baseUrl: "https://dashscope-intl.aliyuncs.com/api/v1", apiKey: "test-key", model: "qwen-image-plus" });
const jsonResponse = (payload, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(payload) });

test("DashScope Qwen image plus/base models auto-select the async protocol", () => {
  assert.equal(provider.kind, DASHSCOPE_ASYNC_IMAGE_PROVIDER_KIND);
  assert.equal(mediaGenerationProviderConfig("image", { baseUrl: "https://dashscope.aliyuncs.com/api/v1", model: "qwen-image" }).kind, DASHSCOPE_ASYNC_IMAGE_PROVIDER_KIND);
  assert.equal(mediaGenerationProviderConfig("image", { baseUrl: "https://dashscope.aliyuncs.com/api/v1", model: "qwen-image-max" }).kind, DASHSCOPE_IMAGE_PROVIDER_KIND);
  assert.equal(mediaGenerationProviderConfig("image", { baseUrl: "https://dashscope.aliyuncs.com/api/v1", model: "wan2.6-t2i" }).kind, DASHSCOPE_IMAGE_PROVIDER_KIND);
});

test("DashScope async submit sets X-DashScope-Async and input.prompt", () => {
  const request = buildImageRequest(provider, { prompt: "a poster", size: "1024x1024", count: 2 });
  assert.equal(request.url, "https://dashscope-intl.aliyuncs.com/api/v1/services/aigc/text2image/image-synthesis");
  assert.equal(request.headers["X-DashScope-Async"], "enable");
  assert.equal(request.headers.Authorization, "Bearer test-key");
  const body = JSON.parse(request.body);
  assert.equal(body.model, "qwen-image-plus");
  assert.equal(body.input.prompt, "a poster");
  assert.equal(body.parameters.size, "1280*1280");
  assert.equal(body.parameters.n, 2);
  assert.equal(body.parameters.prompt_extend, true);
  assert.equal(body.parameters.watermark, false);
  assert.throws(() => buildImageRequest(provider, { prompt: "a poster", referenceImage: { dataUrl: "data:image/png;base64," + TINY_PNG } }), /referenceImage|DashScope/i);
});

test("DashScope async image submit polls tasks and parses results", async () => {
  const calls = [];
  const outcomes = [
    jsonResponse({ output: { task_id: "task-1", task_status: "PENDING" } }),
    jsonResponse({ output: { task_status: "RUNNING" } }),
    jsonResponse({ output: { task_status: "SUCCEEDED", results: [{ url: "https://img.example/poster.png" }] } }),
  ];
  const result = await generateImage({ prompt: "a poster", count: 1 }, {
    provider,
    poll: { maxAttempts: 5, intervalMs: 1, maxTotalMs: 5000 },
    sleep: async () => {},
    fetch: async (url, init) => { calls.push({ url, method: init.method }); return outcomes.shift(); },
  });
  assert.equal(result.ok, true);
  assert.equal(result.images[0].url, "https://img.example/poster.png");
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[1].url, "https://dashscope-intl.aliyuncs.com/api/v1/tasks/task-1");
  assert.equal(calls[1].method, "GET");
  assert.ok(result.attempts.some((a) => a.phase === "poll" && a.outcome === "pending"));
  assert.ok(result.attempts.some((a) => a.phase === "poll" && a.outcome === "success"));
});

test("DashScope async task failures and missing task ids are reported", async () => {
  const outcomes = [
    jsonResponse({ output: { task_id: "task-2", task_status: "PENDING" } }),
    jsonResponse({ output: { task_status: "FAILED", message: "content blocked" } }),
  ];
  const failed = await generateImage({ prompt: "a poster", count: 1 }, {
    provider,
    poll: { maxAttempts: 5, intervalMs: 1, maxTotalMs: 5000 },
    sleep: async () => {},
    fetch: async () => outcomes.shift(),
  });
  assert.equal(failed.ok, false);
  assert.equal(failed.error.category, "job_failed");
  assert.match(failed.error.message, /content blocked/);
  const missing = await generateImage({ prompt: "a poster", count: 1 }, {
    provider,
    fetch: async () => jsonResponse({ output: { task_status: "PENDING" } }),
  });
  assert.equal(missing.ok, false);
  assert.equal(missing.error.code, "missing_task_id");
});
