import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mediaGenerationProviderConfig, configureTools, configureMediaGenerationTools, callLocalTool } from "../src/main/agent-tools.ts";
import { OPENAI_IMAGE_PROVIDER_KIND, MINIMAX_IMAGE_PROVIDER_KIND, DASHSCOPE_IMAGE_PROVIDER_KIND, DASHSCOPE_ASYNC_IMAGE_PROVIDER_KIND } from "../src/main/media-generation.ts";

test("image protocol override forces the requested protocol and auto still detects by host", () => {
  const minimaxBase = "https://api.minimax.io/v1";
  assert.equal(mediaGenerationProviderConfig("image", { baseUrl: minimaxBase, model: "image-01" }).kind, MINIMAX_IMAGE_PROVIDER_KIND);
  assert.equal(mediaGenerationProviderConfig("image", { baseUrl: minimaxBase, model: "image-01", protocol: "openai" }).kind, OPENAI_IMAGE_PROVIDER_KIND);
  assert.equal(mediaGenerationProviderConfig("image", { baseUrl: "https://api.openai.com/v1", model: "gpt-image-1", protocol: "minimax" }).kind, MINIMAX_IMAGE_PROVIDER_KIND);
  assert.equal(mediaGenerationProviderConfig("image", { baseUrl: "https://proxy.example/v1", model: "wan2.6-image", protocol: "dashscope-sync" }).kind, DASHSCOPE_IMAGE_PROVIDER_KIND);
  assert.equal(mediaGenerationProviderConfig("image", { baseUrl: "https://proxy.example/v1", model: "qwen-image-plus", protocol: "dashscope-async" }).kind, DASHSCOPE_ASYNC_IMAGE_PROVIDER_KIND);
  assert.equal(mediaGenerationProviderConfig("image", { baseUrl: minimaxBase, model: "image-01", protocol: "unknown" }).kind, MINIMAX_IMAGE_PROVIDER_KIND);
});

test("video protocol override can force generic or MiniMax native", () => {
  const minimaxBase = "https://api.minimax.io/v1";
  assert.equal(mediaGenerationProviderConfig("video", { baseUrl: minimaxBase, model: "MiniMax-Hailuo-2.3" }).minimaxVideo, true);
  const generic = mediaGenerationProviderConfig("video", { baseUrl: minimaxBase, model: "MiniMax-Hailuo-2.3", protocol: "generic" });
  assert.equal(generic.minimaxVideo, undefined);
  assert.equal(generic.video, undefined);
  const forced = mediaGenerationProviderConfig("video", { baseUrl: "https://proxy.example/v1", model: "MiniMax-Hailuo-2.3", protocol: "minimax" });
  assert.equal(forced.minimaxVideo, true);
  assert.equal(forced.video.submitUrl, "/video_generation");
  assert.equal(forced.video.pollUrl, "/query/video_generation?task_id={jobId}");
});

test("media.generate_image tool honors a protocol override from settings", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hx-proto-override-"));
  const captured = [];
  const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=";
  configureTools(dir);
  configureMediaGenerationTools({
    resolveConfig: () => ({ baseUrl: "https://api.minimax.io/v1", apiKey: "k", model: "image-01", protocol: "openai" }),
    fetch: async (url, init) => { captured.push({ url, init }); return { ok: true, status: 200, text: async () => JSON.stringify({ data: [{ b64_json: PNG }] }) }; },
  });
  try {
    const result = await callLocalTool("media.generate_image", { prompt: "a cat" });
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(captured[0].url, "https://api.minimax.io/v1/images/generations");
  } finally {
    configureMediaGenerationTools(null);
    configureTools(process.cwd());
    rmSync(dir, { recursive: true, force: true });
  }
});
