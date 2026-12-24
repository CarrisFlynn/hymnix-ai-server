import { test } from "node:test";
import assert from "node:assert/strict";
import { buildImageRequest, generateImage, minimaxAspectRatio, MINIMAX_IMAGE_PROVIDER_KIND, OPENAI_IMAGE_PROVIDER_KIND } from "../src/main/media-generation.ts";
import { mediaGenerationProviderConfig } from "../src/main/agent-tools.ts";

const TINY_PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=";
const minimax = mediaGenerationProviderConfig("image", { baseUrl: "https://api.minimax.io/v1", apiKey: "test-key", model: "image-01" });
const okResponse = (payload) => async () => ({ ok: true, status: 200, text: async () => JSON.stringify(payload) });

test("MiniMax image protocol is auto-selected from the host and keeps other providers on OpenAI-compatible", () => {
  assert.equal(minimax.kind, MINIMAX_IMAGE_PROVIDER_KIND);
  assert.equal(mediaGenerationProviderConfig("image", { baseUrl: "https://api.minimaxi.com/v1", model: "image-01" }).kind, MINIMAX_IMAGE_PROVIDER_KIND);
  assert.equal(mediaGenerationProviderConfig("image", { baseUrl: "https://api.openai.com/v1", model: "gpt-image-1" }).kind, OPENAI_IMAGE_PROVIDER_KIND);
  assert.equal(mediaGenerationProviderConfig("video", { baseUrl: "https://api.minimax.io/v1", model: "video-01" }).kind, "async-video");
});

test("MiniMax image request uses /image_generation, aspect ratio mapping and subject_reference", () => {
  const request = buildImageRequest(minimax, { prompt: "a cat", size: "1024x1024", count: 2, responseFormat: "b64_json" });
  assert.equal(request.url, "https://api.minimax.io/v1/image_generation");
  assert.equal(request.headers.Authorization, "Bearer test-key");
  const body = JSON.parse(request.body);
  assert.equal(body.model, "image-01");
  assert.equal(body.prompt, "a cat");
  assert.equal(body.aspect_ratio, "1:1");
  assert.equal(body.response_format, "base64");
  assert.equal(body.n, 2);
  assert.equal(body.prompt_optimizer, true);
  assert.equal(minimaxAspectRatio("1024x1536"), "2:3");
  assert.equal(minimaxAspectRatio("1536x1024"), "3:2");
  assert.equal(minimaxAspectRatio("1792x1024"), "16:9");
  const withRef = buildImageRequest(minimax, { prompt: "a cat", referenceImage: { dataUrl: "data:image/png;base64," + TINY_PNG, name: "ref.png" } });
  const refBody = JSON.parse(withRef.body);
  assert.equal(refBody.subject_reference[0].type, "character");
  assert.equal(refBody.subject_reference[0].image_file, "data:image/png;base64," + TINY_PNG);
  assert.throws(() => buildImageRequest(minimax, { prompt: "a cat", quality: "high" }), /quality|style|MiniMax/i);
});

test("MiniMax image responses parse base64, urls and base_resp failures", async () => {
  const result = await generateImage({ prompt: "a cat", count: 1 }, {
    provider: minimax,
    fetch: okResponse({ base_resp: { status_code: 0, status_msg: "success" }, data: { image_base64: [TINY_PNG] } }),
  });
  assert.equal(result.ok, true);
  assert.equal(result.images[0].mimeType, "image/png");
  assert.ok(result.images[0].dataUrl.startsWith("data:image/png;base64,"));
  const urlResult = await generateImage({ prompt: "a cat", count: 1, output: "url" }, {
    provider: minimax,
    fetch: okResponse({ base_resp: { status_code: 0 }, data: { image_urls: ["https://img.example/a.png"] } }),
  });
  assert.equal(urlResult.ok, true);
  assert.equal(urlResult.images[0].url, "https://img.example/a.png");
  const failed = await generateImage({ prompt: "a cat", count: 1 }, {
    provider: minimax,
    fetch: okResponse({ base_resp: { status_code: 1004, status_msg: "invalid api key" }, data: {} }),
  });
  assert.equal(failed.ok, false);
  assert.equal(failed.error.category, "client");
  assert.equal(failed.error.code, "minimax_status_1004");
  assert.match(failed.error.message, /invalid api key/);
});
