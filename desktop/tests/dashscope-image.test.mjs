import { test } from "node:test";
import assert from "node:assert/strict";
import { buildImageRequest, generateImage, dashscopeImageSize, DASHSCOPE_ASYNC_IMAGE_PROVIDER_KIND, DASHSCOPE_IMAGE_PROVIDER_KIND, OPENAI_IMAGE_PROVIDER_KIND } from "../src/main/media-generation.ts";
import { mediaGenerationProviderConfig } from "../src/main/agent-tools.ts";

const TINY_PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=";
const dashscope = mediaGenerationProviderConfig("image", { baseUrl: "https://dashscope-intl.aliyuncs.com/api/v1", apiKey: "test-key", model: "wan2.6-t2i" });
const okResponse = (payload) => async () => ({ ok: true, status: 200, text: async () => JSON.stringify(payload) });

test("DashScope sync image protocol is auto-selected for dashscope hosts with Wan or Qwen sync models", () => {
  assert.equal(dashscope.kind, DASHSCOPE_IMAGE_PROVIDER_KIND);
  assert.equal(mediaGenerationProviderConfig("image", { baseUrl: "https://dashscope.aliyuncs.com/api/v1", model: "wan2.6-t2i" }).kind, DASHSCOPE_IMAGE_PROVIDER_KIND);
  assert.equal(mediaGenerationProviderConfig("image", { baseUrl: "https://dashscope.aliyuncs.com/api/v1", model: "qwen-image-plus" }).kind, DASHSCOPE_ASYNC_IMAGE_PROVIDER_KIND);
  assert.equal(mediaGenerationProviderConfig("image", { baseUrl: "https://example.com/api/v1", model: "wan2.6-t2i" }).kind, OPENAI_IMAGE_PROVIDER_KIND);
  assert.equal(mediaGenerationProviderConfig("image", { baseUrl: "https://dashscope.aliyuncs.com/api/v1", model: "qwen-image-2.0-pro" }).kind, DASHSCOPE_IMAGE_PROVIDER_KIND);
  assert.equal(mediaGenerationProviderConfig("image", { baseUrl: "https://dashscope.aliyuncs.com/api/v1", model: "qwen-image-max" }).kind, DASHSCOPE_IMAGE_PROVIDER_KIND);
});

test("DashScope sync request builds /api/v1/services/aigc/multimodal-generation/generation with mapped size", () => {
  const request = buildImageRequest(dashscope, { prompt: "a cozy shop", size: "1024x1024", count: 2 });
  assert.equal(request.url, "https://dashscope-intl.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation");
  assert.equal(request.headers.Authorization, "Bearer test-key");
  const body = JSON.parse(request.body);
  assert.equal(body.model, "wan2.6-t2i");
  assert.equal(body.input.messages[0].role, "user");
  assert.equal(body.input.messages[0].content[0].text, "a cozy shop");
  assert.equal(body.parameters.size, "1280*1280");
  assert.equal(body.parameters.n, 2);
  assert.equal(body.parameters.prompt_extend, true);
  assert.equal(body.parameters.watermark, false);
  assert.equal(dashscopeImageSize("1024x1536"), "1024*1536");
  assert.equal(dashscopeImageSize("1536x1024"), "1536*1024");
  assert.equal(dashscopeImageSize("1792x1024"), "1696*960");
  const bareBase = buildImageRequest({ ...dashscope, baseUrl: "https://dashscope-intl.aliyuncs.com" }, { prompt: "a cozy shop" });
  assert.equal(bareBase.url, "https://dashscope-intl.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation");
  assert.throws(() => buildImageRequest(dashscope, { prompt: "a cozy shop", referenceImage: { dataUrl: "data:image/png;base64," + TINY_PNG } }), /referenceImage|DashScope/i);
});

test("DashScope sync responses parse output image URLs and error payloads", async () => {
  const result = await generateImage({ prompt: "a cozy shop", count: 1 }, {
    provider: dashscope,
    fetch: okResponse({ output: { choices: [{ message: { content: [{ image: "https://img.example/shop.png" }] } }] } }),
  });
  assert.equal(result.ok, true);
  assert.equal(result.images[0].url, "https://img.example/shop.png");
  assert.equal(result.images[0].source, "url");
  const failed = await generateImage({ prompt: "a cozy shop", count: 1 }, {
    provider: dashscope,
    fetch: okResponse({ code: "InvalidParameter", message: "bad size", request_id: "r1" }),
  });
  assert.equal(failed.ok, false);
  assert.equal(failed.error.category, "client");
  assert.equal(failed.error.code, "dashscope_InvalidParameter");
  const empty = await generateImage({ prompt: "a cozy shop", count: 1 }, {
    provider: dashscope,
    fetch: okResponse({ output: { choices: [] } }),
  });
  assert.equal(empty.ok, false);
  assert.equal(empty.error.category, "invalid_response");
});

test("DashScope Qwen sync models accept reference images in multimodal content", () => {
  const qwen = mediaGenerationProviderConfig("image", { baseUrl: "https://dashscope.aliyuncs.com/api/v1", apiKey: "test-key", model: "qwen-image-2.0-pro" });
  const request = buildImageRequest(qwen, { prompt: "make it watercolor", size: "1024x1024", referenceImage: { dataUrl: "data:image/png;base64," + TINY_PNG } });
  assert.equal(request.url, "https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation");
  const body = JSON.parse(request.body);
  assert.deepEqual(body.input.messages[0].content, [{ image: "data:image/png;base64," + TINY_PNG }, { text: "make it watercolor" }]);
  assert.equal(body.parameters.size, "1280*1280");
  const textOnly = JSON.parse(buildImageRequest(qwen, { prompt: "a poster" }).body);
  assert.deepEqual(textOnly.input.messages[0].content, [{ text: "a poster" }]);
});

test("DashScope Wan2.6-image editing accepts references with text-first content and interleave off", () => {
  const wan = mediaGenerationProviderConfig("image", { baseUrl: "https://dashscope-intl.aliyuncs.com/api/v1", apiKey: "test-key", model: "wan2.6-image" });
  assert.equal(wan.kind, DASHSCOPE_IMAGE_PROVIDER_KIND);
  const request = buildImageRequest(wan, { prompt: "combine styles", size: "1024x1024", referenceImages: [{ dataUrl: "data:image/png;base64," + TINY_PNG }, { dataUrl: "data:image/png;base64," + TINY_PNG }] });
  const body = JSON.parse(request.body);
  assert.deepEqual(body.input.messages[0].content, [{ text: "combine styles" }, { image: "data:image/png;base64," + TINY_PNG }, { image: "data:image/png;base64," + TINY_PNG }]);
  assert.equal(body.parameters.size, "1K");
  assert.equal(body.parameters.enable_interleave, false);
  assert.equal(body.parameters.watermark, false);
  const t2i = JSON.parse(buildImageRequest(wan, { prompt: "a poster" }).body);
  assert.deepEqual(t2i.input.messages[0].content, [{ text: "a poster" }]);
});
