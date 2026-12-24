import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildImageRequest, validateImageRequest, MAX_REFERENCE_IMAGES } from "../src/main/media-generation.ts";
import { mediaGenerationProviderConfig, callLocalTool, configureTools, configureMediaGenerationTools } from "../src/main/agent-tools.ts";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]);
const REF = "data:image/png;base64," + PNG.toString("base64");
const openai = mediaGenerationProviderConfig("image", { baseUrl: "https://api.example.test/v1", apiKey: "k", model: "gpt-image-1" });

test("OpenAI-compatible edits use image for one reference and image[] for multiple", () => {
  const single = buildImageRequest(openai, { prompt: "edit", referenceImage: { dataUrl: REF, name: "a.png" } });
  assert.equal(single.body.getAll("image").length, 1);
  assert.equal(single.body.getAll("image[]").length, 0);
  const multiple = buildImageRequest(openai, { prompt: "edit", referenceImages: [{ dataUrl: REF, name: "a.png" }, { dataUrl: REF, name: "b.png" }] });
  const files = multiple.body.getAll("image[]");
  assert.equal(files.length, 2);
  assert.deepEqual(files.map((file) => file.name), ["a.png", "b.png"]);
  assert.equal(multiple.body.get("image"), null);
});

test("multiple references feed Qwen sync content and are rejected by MiniMax image", () => {
  const qwen = mediaGenerationProviderConfig("image", { baseUrl: "https://dashscope.aliyuncs.com/api/v1", apiKey: "k", model: "qwen-image-2.0-pro" });
  const request = buildImageRequest(qwen, { prompt: "combine", referenceImages: [{ dataUrl: REF, name: "a.png" }, { dataUrl: REF, name: "b.png" }] });
  const content = JSON.parse(request.body).input.messages[0].content;
  assert.deepEqual(content, [{ image: REF }, { image: REF }, { text: "combine" }]);
  const minimax = mediaGenerationProviderConfig("image", { baseUrl: "https://api.minimax.io/v1", apiKey: "k", model: "image-01" });
  assert.throws(() => buildImageRequest(minimax, { prompt: "edit", referenceImages: [{ dataUrl: REF }, { dataUrl: REF }] }), /one reference|multiple|MiniMax/i);
});

test("reference image count over the limit is rejected", () => {
  const refs = Array.from({ length: MAX_REFERENCE_IMAGES + 1 }, () => ({ dataUrl: REF }));
  const result = validateImageRequest({ prompt: "edit", referenceImages: refs });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((message) => /At most 4 reference images/i.test(message)));
});

test("media.generate_image reads referenceImagePaths and sends both files as image[]", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hx-multi-ref-"));
  const captured = [];
  configureTools(dir);
  configureMediaGenerationTools({
    resolveConfig: () => ({ baseUrl: "https://api.example.test/v1", apiKey: "k", model: "gpt-image-1" }),
    fetch: async (url, init) => { captured.push({ url, init }); return { ok: true, status: 200, text: async () => JSON.stringify({ data: [{ b64_json: PNG.toString("base64") }] }) }; },
  });
  try {
    writeFileSync(join(dir, "a.png"), PNG);
    writeFileSync(join(dir, "b.png"), PNG);
    const result = await callLocalTool("media.generate_image", { prompt: "combine both", referenceImagePaths: ["a.png", "b.png"] });
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.result.ok, true);
    assert.equal(captured.length, 1);
    assert.equal(captured[0].url, "https://api.example.test/v1/images/edits");
    const files = captured[0].init.body.getAll("image[]");
    assert.equal(files.length, 2);
    assert.deepEqual(files.map((file) => file.name), ["a.png", "b.png"]);
    assert.equal(JSON.stringify(result).includes("data:image"), false);
  } finally {
    configureMediaGenerationTools(null);
    configureTools(process.cwd());
    rmSync(dir, { recursive: true, force: true });
  }
});
