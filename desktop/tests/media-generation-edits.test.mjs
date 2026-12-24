import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync, realpathSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import { stripTypeScriptTypes } from "node:module";
import vm from "node:vm";
import {
  MAX_REFERENCE_IMAGE_BYTES, OPENAI_IMAGE_PROVIDER_KIND,
  buildImageRequest, generateImage, validateImageRequest,
} from "../src/main/media-generation.ts";
import {
  callLocalTool, configureMediaGenerationTools, configureTools, listToolDefs,
} from "../src/main/agent-tools.ts";
import { grantAccess } from "../src/main/access-grants.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00]);
const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
const WEBP_BYTES = Buffer.concat([Buffer.from("RIFF"), Buffer.from([0x0c, 0x00, 0x00, 0x00]), Buffer.from("WEBPVP8 "), Buffer.from([0x00, 0x00, 0x00, 0x00])]);
const PNG_B64 = PNG_BYTES.toString("base64");
const PNG_DATA_URL = "data:image/png;base64," + PNG_B64;

function makeProvider(overrides = {}) {
  return { id: "prov-img", kind: OPENAI_IMAGE_PROVIDER_KIND, baseUrl: "https://api.example.test/v1", apiKey: "test-secret-key", model: "img-model", ...overrides };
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
async function withTempDir(fn) {
  const dir = await mkdtemp(join(tmpdir(), "orbit-media-edits-"));
  try { return await fn(dir); } finally { await rm(dir, { recursive: true, force: true, maxRetries: 3 }); }
}
async function withJsonServer(handler, fn) {
  const requests = [];
  const server = createServer((req, res) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const raw = Buffer.concat(chunks);
      const record = { method: req.method, url: req.url, headers: req.headers, raw, bodyText: raw.toString("utf8") };
      requests.push(record);
      try { handler(record, res); } catch (error) { res.writeHead(500); res.end(String(error)); }
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  try { return await fn({ baseUrl: "http://127.0.0.1:" + port, requests }); }
  finally { server.closeAllConnections?.(); await new Promise((resolve) => server.close(resolve)); }
}

test("generateImage with referenceImage sends multipart FormData to /images/edits and parses b64_json", async () => {
  const { fetch, calls } = recorder(() => okReply({ data: [{ b64_json: PNG_B64, revised_prompt: "edited" }] }));
  const provider = makeProvider({ headers: { "Content-Type": "application/json", "X-Trace": "edit-1" } });
  const result = await generateImage({
    prompt: "  make the sky blue  ",
    count: 2,
    size: "1024x1024",
    referenceImage: { dataUrl: PNG_DATA_URL, name: "../../Evil Name.png" },
  }, { provider, fetch });
  assert.equal(result.ok, true, JSON.stringify(result.error));
  assert.equal(result.model, "img-model");
  assert.equal(result.images.length, 1);
  assert.equal(result.images[0].source, "b64_json");
  assert.equal(result.images[0].mimeType, "image/png");
  assert.ok(result.images[0].dataUrl.startsWith("data:image/png;base64,"));
  assert.equal(result.images[0].revisedPrompt, "edited");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.example.test/v1/images/edits");
  assert.equal(calls[0].init.method, "POST");
  const headers = calls[0].init.headers;
  assert.equal(headerKeys(headers).includes("content-type"), false, "fetch must set the multipart boundary itself");
  assert.equal(headers.Authorization, "Bearer test-secret-key");
  assert.equal(headers["X-Trace"], "edit-1");
  const form = calls[0].init.body;
  assert.ok(form instanceof FormData);
  assert.equal(form.get("model"), "img-model");
  assert.equal(form.get("prompt"), "make the sky blue");
  assert.equal(form.get("n"), "2");
  assert.equal(form.get("size"), "1024x1024");
  assert.equal(form.get("response_format"), "b64_json");
  assert.equal(form.get("quality"), null);
  const file = form.get("image");
  assert.ok(file instanceof Blob);
  assert.equal(file.name, "Evil_Name.png");
  assert.equal(file.type, "image/png");
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), PNG_BYTES);
  assert.equal(JSON.stringify(result).includes("test-secret-key"), false);
});

test("reference image accepts png, jpeg and webp data URLs with matching multipart mime and filename", async () => {
  const cases = [
    ["data:image/png;base64," + PNG_BYTES.toString("base64"), "image/png", "image.png"],
    ["DATA:IMAGE/JPEG;BASE64," + JPEG_BYTES.toString("base64"), "image/jpeg", "photo.jpg"],
    ["data:image/webp;base64," + WEBP_BYTES.toString("base64"), "image/webp", "pic.webp"],
  ];
  for (const [dataUrl, mime, name] of cases) {
    const { fetch, calls } = recorder(() => okReply({ data: [{ b64_json: PNG_B64 }] }));
    const result = await generateImage({ prompt: "edit", referenceImage: { dataUrl, name } }, { provider: makeProvider(), fetch });
    assert.equal(result.ok, true, mime + " " + JSON.stringify(result.error));
    const form = calls[0].init.body;
    const file = form.get("image");
    assert.equal(file.type, mime);
    assert.equal(file.name, name);
    assert.equal(form.get("response_format"), "b64_json");
  }
});

test("reference image validation rejects malformed, unsupported, empty, invalid-base64 and oversized payloads", async () => {
  let called = 0;
  const fetch = async () => { called += 1; return okReply({ data: [{ b64_json: PNG_B64 }] }); };
  const oversized = "data:image/png;base64," + Buffer.alloc(MAX_REFERENCE_IMAGE_BYTES + 1).toString("base64");
  const cases = [
    [null, "reference_image_invalid"],
    ["data:image/png;base64," + PNG_B64, "reference_image_invalid"],
    [{}, "reference_image_invalid"],
    [{ dataUrl: "https://example.test/ref.png" }, "reference_image_invalid"],
    [{ dataUrl: "data:image/png,raw" }, "reference_image_invalid"],
    [{ dataUrl: "data:image/gif;base64," + Buffer.from("GIF89a").toString("base64") }, "reference_image_unsupported_type"],
    [{ dataUrl: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" }, "reference_image_unsupported_type"],
    [{ dataUrl: "data:image/png;base64," }, "reference_image_empty"],
    [{ dataUrl: "data:image/png;base64,!!!!" }, "reference_image_invalid_base64"],
    [{ dataUrl: "data:image/png;base64,AAA" }, "reference_image_invalid_base64"],
    [{ dataUrl: oversized }, "reference_image_too_large"],
  ];
  for (const [referenceImage, code] of cases) {
    const result = await generateImage({ prompt: "edit", referenceImage }, { provider: makeProvider(), fetch });
    assert.equal(result.ok, false, code);
    assert.equal(result.error.category, "validation", code);
    assert.equal(result.error.code, code, JSON.stringify(result.error));
    assert.equal(result.attempts.length, 0, code);
    assert.equal(result.errors[0].code, code);
  }
  assert.equal(called, 0);
  assert.equal(validateImageRequest({ prompt: "x", referenceImage: { dataUrl: PNG_DATA_URL } }).ok, true);
  assert.equal(validateImageRequest({ prompt: "x", referenceImage: { dataUrl: "data:image/gif;base64,AAAA" } }).ok, false);
});

test("image edit endpoints use /images/edits, honor imageEditUrl templates and enforce endpoint rules", async () => {
  {
    const { fetch, calls } = recorder(() => okReply({ data: [{ url: "https://cdn.example.test/edited.webp" }] }));
    const custom = makeProvider({ imageEditUrl: "https://edits.example.test/render/{model}?v=2" });
    const result = await generateImage({ prompt: "edit", output: "url", referenceImage: { dataUrl: PNG_DATA_URL } }, { provider: custom, fetch });
    assert.equal(result.ok, true);
    assert.equal(calls[0].url, "https://edits.example.test/render/img-model?v=2");
    assert.equal(calls[0].init.body.get("response_format"), "url");
    assert.equal(result.images[0].source, "url");
    assert.equal(result.images[0].url, "https://cdn.example.test/edited.webp");
    assert.equal(result.images[0].mimeType, "image/webp");
  }
  {
    const { fetch, calls } = recorder(() => okReply({ data: [{ b64_json: PNG_B64 }] }));
    const custom = makeProvider({ imageEditUrl: "custom/edits/{model}" });
    const result = await generateImage({ prompt: "edit", referenceImage: { dataUrl: PNG_DATA_URL } }, { provider: custom, fetch });
    assert.equal(result.ok, true);
    assert.equal(calls[0].url, "https://api.example.test/v1/custom/edits/img-model");
  }
  {
    let called = 0;
    const fetch = async () => { called += 1; return okReply({ data: [{ b64_json: PNG_B64 }] }); };
    const insecure = await generateImage({ prompt: "edit", referenceImage: { dataUrl: PNG_DATA_URL } }, { provider: makeProvider({ baseUrl: "http://api.example.test/v1" }), fetch });
    assert.equal(insecure.ok, false);
    assert.equal(insecure.error.category, "validation");
    assert.equal(insecure.error.code, "insecure_endpoint");
    assert.equal(insecure.attempts.length, 0);
    const ftp = await generateImage({ prompt: "edit", referenceImage: { dataUrl: PNG_DATA_URL } }, { provider: makeProvider({ imageEditUrl: "ftp://edits.example.test/edit" }), fetch });
    assert.equal(ftp.ok, false);
    assert.equal(ftp.error.code, "unsupported_protocol");
    const creds = await generateImage({ prompt: "edit", referenceImage: { dataUrl: PNG_DATA_URL } }, { provider: makeProvider({ imageEditUrl: "https://user:pass@edits.example.test/edit" }), fetch });
    assert.equal(creds.ok, false);
    assert.equal(creds.error.code, "credentials_in_url");
    assert.equal(called, 0);
  }
  {
    const { fetch, calls } = recorder(() => okReply({ data: [{ b64_json: PNG_B64 }] }));
    const local = makeProvider({ baseUrl: "http://127.0.0.1:8080/v1", apiKey: undefined, requiresApiKey: false });
    const result = await generateImage({ prompt: "edit", referenceImage: { dataUrl: PNG_DATA_URL } }, { provider: local, fetch });
    assert.equal(result.ok, true);
    assert.equal(calls[0].url, "http://127.0.0.1:8080/v1/images/edits");
    assert.equal(headerKeys(calls[0].init.headers).includes("authorization"), false);
  }
});

test("text-to-image JSON /images/generations behavior is unchanged without a reference image", async () => {
  const { fetch, calls } = recorder(() => okReply({ data: [{ b64_json: PNG_B64 }] }));
  const custom = makeProvider({ imageEditUrl: "https://edits.example.test/should-not-be-used" });
  const result = await generateImage({ prompt: "  plain cat  ", size: "1024x1024", count: 1 }, { provider: custom, fetch });
  assert.equal(result.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.example.test/v1/images/generations");
  assert.equal(typeof calls[0].init.body, "string");
  assert.equal(calls[0].init.headers["Content-Type"], "application/json");
  assert.deepEqual(JSON.parse(calls[0].init.body), { model: "img-model", prompt: "plain cat", n: 1, size: "1024x1024", response_format: "b64_json" });
  const spec = buildImageRequest(makeProvider({ imageUrl: "/custom/gen" }), { prompt: "p" });
  assert.equal(spec.url, "https://api.example.test/v1/custom/gen");
  assert.equal(typeof spec.headers["Content-Type"], "string");
  assert.equal(typeof spec.body, "string");
});

function extractIpcBlock() {
  const text = readFileSync(join(ROOT, "src/main/main.ts"), "utf8");
  const start = text.indexOf("// ---------- media generation IPC ----------");
  const end = text.indexOf("// ---------- end media generation IPC ----------");
  assert.ok(start >= 0 && end > start, "main.ts must delimit the media generation IPC block");
  return text.slice(start, end + "// ---------- end media generation IPC ----------".length);
}
function createIpcHarness(settings) {
  const handlers = new Map();
  const script = stripTypeScriptTypes(extractIpcBlock(), { mode: "strip" });
  const context = vm.createContext({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    assertSender: () => {},
    readSettings: () => ({ ...settings }),
    generateImage,
    generateVideo: async () => ({ ok: false }),
    mediaGenerationProviderConfig: (kind, config) => ({ id: "configured-" + kind, kind: kind === "image" ? OPENAI_IMAGE_PROVIDER_KIND : "async-video", baseUrl: config.baseUrl, model: config.model, apiKey: config.apiKey }),
    AbortSignal,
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

test("media-gen:image IPC forwards referenceImage into multipart /images/edits and never exposes the API key", async () => {
  await withJsonServer((req, res) => {
    const contentType = String(req.headers["content-type"] || "");
    if (req.method === "POST" && req.url === "/v1/images/edits" && contentType.startsWith("multipart/form-data; boundary=")) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ data: [{ b64_json: PNG_B64 }] }));
    } else {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "unexpected request" }));
    }
  }, async ({ baseUrl, requests }) => {
    const secret = "sk-secret-edit-key";
    const harness = createIpcHarness({ imageGenBaseUrl: baseUrl + "/v1", imageGenApiKey: secret, imageGenModel: "img-model", videoGenBaseUrl: "", videoGenApiKey: "", videoGenModel: "" });
    const result = await harness.invoke("media-gen:image", {
      prompt: "edit me", size: "1024x1024", count: 1,
      referenceImage: { name: "ref.png", dataUrl: PNG_DATA_URL },
    });
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.images.length, 1);
    assert.ok(result.images[0].dataUrl.startsWith("data:image/png;base64,"));
    assert.equal(result.images[0].b64Json, undefined);
    assert.equal(JSON.stringify(result).includes(secret), false);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].method, "POST");
    assert.equal(requests[0].url, "/v1/images/edits");
    assert.equal(requests[0].headers.authorization, "Bearer " + secret);
    const contentType = requests[0].headers["content-type"];
    assert.match(contentType, /^multipart\/form-data; boundary=/);
    assert.equal(String(contentType).includes("application/json"), false);
    assert.match(requests[0].bodyText, /name="model"\r\n\r\nimg-model/);
    assert.match(requests[0].bodyText, /name="prompt"\r\n\r\nedit me/);
    assert.match(requests[0].bodyText, /name="n"\r\n\r\n1/);
    assert.match(requests[0].bodyText, /name="size"\r\n\r\n1024x1024/);
    assert.match(requests[0].bodyText, /name="response_format"\r\n\r\nb64_json/);
    assert.match(requests[0].bodyText, /name="image"; filename="ref\.png"\r\nContent-Type: image\/png/);
    assert.ok(requests[0].raw.includes(PNG_BYTES), "multipart body must contain decoded reference bytes");

    const bad = await harness.invoke("media-gen:image", { prompt: "edit me", referenceImage: { dataUrl: "data:image/gif;base64,AAAA" } });
    assert.equal(bad.ok, false);
    assert.equal(bad.error.category, "validation");
    assert.equal(bad.error.code, "reference_image_unsupported_type");
    assert.deepEqual(bad.images, []);
    const malformed = await harness.invoke("media-gen:image", { prompt: "edit me", referenceImage: "data:image/png;base64," + PNG_B64 });
    assert.equal(malformed.ok, false);
    assert.equal(malformed.error.category, "validation");
    assert.equal(malformed.error.code, "reference_image_invalid");
    assert.equal(requests.length, 1, "invalid references must not reach the provider");
    assert.equal(JSON.stringify(bad).includes(secret), false);
    assert.equal(JSON.stringify(malformed).includes(secret), false);
  });
});

test("media.generate_image tool reads referenceImagePath and sends multipart edit without leaking base64", async () => {
  await withTempDir(async (dir) => {
    mkdirSync(join(dir, "assets"), { recursive: true });
    writeFileSync(join(dir, "assets", "ref.png"), PNG_BYTES);
    const captured = [];
    const fetch = async (url, init) => {
      captured.push({ url, init });
      return { ok: true, status: 200, text: async () => JSON.stringify({ data: [{ b64_json: PNG_B64 }] }) };
    };
    configureTools(dir);
    configureMediaGenerationTools({ resolveConfig: () => ({ baseUrl: "https://api.example.test/v1", apiKey: "tool-secret-key", model: "img-model" }), fetch });
    try {
      const result = await callLocalTool("media.generate_image", { prompt: "apply watercolor style", referenceImagePath: "assets/ref.png" });
      assert.equal(result.ok, true, JSON.stringify(result));
      assert.equal(result.result.ok, true);
      assert.equal(result.result.files.length, 1);
      assert.match(result.result.files[0], /^\.orbit\/generated\/image-/);
      assert.equal(captured.length, 1);
      assert.equal(captured[0].url, "https://api.example.test/v1/images/edits");
      assert.equal(captured[0].init.headers["Content-Type"], undefined);
      const form = captured[0].init.body;
      assert.ok(form instanceof FormData);
      assert.equal(form.get("prompt"), "apply watercolor style");
      const file = form.get("image");
      assert.equal(file.name, "ref.png");
      assert.equal(file.type, "image/png");
      assert.deepEqual(Buffer.from(await file.arrayBuffer()), PNG_BYTES);
      const serialized = JSON.stringify(result);
      assert.equal(serialized.includes(PNG_B64), false);
      assert.equal(serialized.includes("data:image"), false);
      assert.equal(serialized.includes("tool-secret-key"), false);
    } finally {
      configureMediaGenerationTools(null);
      configureTools(process.cwd());
    }
  });
});

test("media.generate_image tool rejects escapes, URLs, bad types and oversized reference files without calling the provider", async () => {
  await withTempDir(async (dir) => {
    await withTempDir(async (outsideDir) => {
      writeFileSync(join(dir, "plain.png"), Buffer.from("not an image"));
      writeFileSync(join(dir, "ref.gif"), Buffer.from("GIF89a...."));
      writeFileSync(join(dir, "mismatch.jpg"), PNG_BYTES);
      writeFileSync(join(dir, "huge.png"), Buffer.concat([PNG_BYTES, Buffer.alloc(MAX_REFERENCE_IMAGE_BYTES)]));
      let called = 0;
      const fetch = async () => { called += 1; return { ok: true, status: 200, text: async () => JSON.stringify({ data: [{ b64_json: PNG_B64 }] }) }; };
      configureTools(dir);
      configureMediaGenerationTools({ resolveConfig: () => ({ baseUrl: "https://api.example.test/v1", apiKey: "tool-secret-key", model: "img-model" }), fetch });
      try {
        const outsideFile = join(outsideDir, "outside.png");
        writeFileSync(outsideFile, PNG_BYTES);
        const cases = [
          [outsideFile, "out_of_scope"],
          [relative(dir, outsideFile), "out_of_scope"],
          ["https://example.test/ref.png", "reference_image_path_invalid"],
          ["data:image/png;base64," + PNG_B64, "reference_image_path_invalid"],
          ["", "reference_image_path_invalid"],
          [7, "reference_image_path_invalid"],
          ["missing.png", "not_found"],
          ["plain.png", "reference_image_invalid"],
          ["ref.gif", "reference_image_unsupported"],
          ["mismatch.jpg", "reference_image_type_mismatch"],
          ["huge.png", "reference_image_too_large"],
        ];
        for (const [referenceImagePath, code] of cases) {
          const result = await callLocalTool("media.generate_image", { prompt: "edit", referenceImagePath });
          assert.equal(result.ok, false, String(referenceImagePath));
          assert.equal(result.error, code, String(referenceImagePath) + " -> " + JSON.stringify(result));
          assert.equal(JSON.stringify(result).includes(PNG_B64), false);
        }
        assert.equal(called, 0);
      } finally {
        configureMediaGenerationTools(null);
        configureTools(process.cwd());
      }
    });
  });
});

test("media.generate_image tool allows a reference image inside an access-granted folder", async () => {
  await withTempDir(async (dir) => {
    await withTempDir(async (outside) => {
      const grantedFile = join(outside, "granted.webp");
      writeFileSync(grantedFile, WEBP_BYTES);
      let capturedForm = null;
      const fetch = async (url, init) => {
        capturedForm = init.body;
        return { ok: true, status: 200, text: async () => JSON.stringify({ data: [{ b64_json: PNG_B64 }] }) };
      };
      configureTools(dir);
      grantAccess(realpathSync(outside), "read");
      configureMediaGenerationTools({ resolveConfig: () => ({ baseUrl: "https://api.example.test/v1", apiKey: "tool-secret-key", model: "img-model" }), fetch });
      try {
        const result = await callLocalTool("media.generate_image", { prompt: "edit", referenceImagePath: grantedFile });
        assert.equal(result.ok, true, JSON.stringify(result));
        assert.equal(result.result.ok, true);
        assert.ok(capturedForm instanceof FormData);
        const file = capturedForm.get("image");
        assert.equal(file.type, "image/webp");
        assert.equal(file.name, "granted.webp");
      } finally {
        configureMediaGenerationTools(null);
        configureTools(process.cwd());
      }
    });
  });
});

test("media.generate_image schema and shared protocol expose reference image input without changing result shapes", () => {
  const def = listToolDefs().find((item) => item.name === "media.generate_image");
  assert.ok(def);
  assert.equal(def.schema.properties.referenceImagePath.type, "string");
  assert.deepEqual(def.schema.required, ["prompt"]);
  assert.equal(def.schema.properties.count.maximum, 4);
  const protocol = readFileSync(join(ROOT, "src/shared/protocol.ts"), "utf8");
  assert.ok(protocol.includes("export type MediaGenReferenceImage = { name?: string; dataUrl: string };"));
  assert.ok(protocol.includes("referenceImage?: MediaGenReferenceImage"));
  assert.ok(protocol.includes("export type MediaGenImageResult ="));
  const preload = readFileSync(join(ROOT, "src/preload/preload.ts"), "utf8");
  assert.ok(preload.includes("ipcRenderer.invoke(\"media-gen:image\", input)"));
});
