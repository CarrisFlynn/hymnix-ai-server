import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import {
  callLocalTool, configureMediaTools, configureTools, hasLocalTool, isDangerousTool,
  listToolDefs, mediaProvidersFromGateway,
} from "../src/main/agent-tools.ts";
import { MEDIA_LIMITS } from "../src/main/media-lens.ts";

afterEach(() => { configureMediaTools(null); });

async function withTempDir(fn) {
  const dir = await mkdtemp(join(tmpdir(), "orbit-media-tools-"));
  try { return await fn(dir); } finally { await rm(dir, { recursive: true, force: true, maxRetries: 3 }); }
}
function ok(stdout = "") {
  return { ok: true, exitCode: 0, stdout: Buffer.isBuffer(stdout) ? stdout : Buffer.from(String(stdout)), stderr: Buffer.alloc(0) };
}
function versionReply(spec) { return ok(spec.command + " version 7.1"); }
function pngBytes(width, height) {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8); b.write("IHDR", 12, "ascii"); b.writeUInt32BE(width, 16); b.writeUInt32BE(height, 20); b[24] = 8; b[25] = 6;
  return b;
}
function jpegBytes(width = 160, height = 90) {
  const body = Buffer.from([8, (height >> 8) & 0xff, height & 0xff, (width >> 8) & 0xff, width & 0xff, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0]);
  const app0 = Buffer.concat([Buffer.from([0xff, 0xe0, 0x00, 0x10]), Buffer.alloc(14)]);
  const sof = Buffer.concat([Buffer.from([0xff, 0xc0, 0x00, 0x11]), body]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof, Buffer.from([0xff, 0xd9])]);
}
function videoRunner() {
  return async (spec) => {
    if (spec.args.includes("-version")) return versionReply(spec);
    if (spec.command === "ffprobe") {
      return ok(JSON.stringify({
        streams: [
          { index: 0, codec_type: "video", codec_name: "h264", width: 1280, height: 720, avg_frame_rate: "30/1", duration: "10.0" },
          { index: 1, codec_type: "audio", codec_name: "aac", channels: 2, sample_rate: "48000", duration: "10.0" },
        ],
        format: { format_name: "mp4", duration: "10.0", size: "123" },
      }));
    }
    if (spec.command === "ffmpeg" && spec.args.includes("-ss")) return ok(jpegBytes());
    throw new Error("unexpected command: " + spec.command + " " + spec.args.join(" "));
  };
}
function audioRunner() {
  return async (spec) => {
    if (spec.args.includes("-version")) return versionReply(spec);
    if (spec.command === "ffprobe") {
      return ok(JSON.stringify({
        streams: [{ index: 0, codec_type: "audio", codec_name: "pcm_s16le", channels: 2, sample_rate: "44100" }],
        format: { duration: "4.5", format_name: "wav" },
      }));
    }
    throw new Error("unexpected command: " + spec.command);
  };
}
function profile(baseUrl, apiKey = "test-key", tasks = ["vision"]) {
  return { id: "media-provider", kind: "openai", baseUrl, apiKey, model: "media-model", tasks, enabled: true };
}

test("media tools are registered as read-only tools with explicit schemas", () => {
  const defs = listToolDefs();
  const expected = [["media.read_image", "describe"], ["media.read_video", "describe"], ["media.read_audio", "transcribe"]];
  for (const [name, flag] of expected) {
    const def = defs.find((item) => item.name === name);
    assert.ok(def, name + " should be registered");
    assert.equal(hasLocalTool(name), true);
    assert.equal(isDangerousTool(name), false, name + " must stay read-only");
    assert.deepEqual(def.schema.required, ["path"]);
    assert.equal(def.schema.properties[flag].type, "boolean");
    assert.equal(def.schema.properties.path.type, "string");
  }
  const video = defs.find((item) => item.name === "media.read_video");
  assert.equal(video.schema.properties.max_frames.type, "number");
  assert.equal(video.schema.properties.timestamps.maxItems, MEDIA_LIMITS.maxVideoFrames);
});

test("media.read_image returns compact metadata, rejects outside paths, and honors a pre-aborted signal", async () => {
  await withTempDir(async (dir) => {
    const ws = join(dir, "ws"), outside = join(dir, "outside");
    await mkdir(ws); await mkdir(outside);
    await writeFile(join(ws, "pic.png"), pngBytes(80, 60));
    await writeFile(join(outside, "secret.png"), pngBytes(20, 20));
    configureTools(ws);
    configureMediaTools(null);
    const result = await callLocalTool("media.read_image", { path: "pic.png" });
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.result.kind, "image");
    assert.equal(result.result.mime, "image/png");
    assert.equal(result.result.width, 80);
    assert.equal(result.result.height, 60);
    assert.equal(result.result.bytes, 33);
    assert.equal(JSON.stringify(result.result).includes("dataBase64"), false);
    assert.equal(JSON.stringify(result.result).includes("data:image"), false);
    assert.ok(result.result.failures.some((item) => item.code === "no_vision_provider"));

    const escaped = await callLocalTool("media.read_image", { path: join(outside, "secret.png") });
    assert.equal(escaped.ok, false);
    assert.equal(escaped.error, "out_of_scope");

    const missing = await callLocalTool("media.read_image", { path: "missing.png" });
    assert.equal(missing.ok, false);
    assert.equal(missing.error, "file_not_found");

    const aborted = await callLocalTool("media.read_image", { path: "pic.png" }, { signal: AbortSignal.abort() });
    assert.equal(aborted.ok, false);
    assert.equal(aborted.error, "aborted");
  });
});

test("media.read_image describe fails explicitly with no vision provider and records provider auth failures", async () => {
  await withTempDir(async (dir) => {
    await writeFile(join(dir, "pic.png"), pngBytes(80, 60));
    configureTools(dir);
    configureMediaTools(null);
    const missing = await callLocalTool("media.read_image", { path: "pic.png", describe: true });
    assert.equal(missing.ok, false);
    assert.equal(missing.error, "no_vision_provider");
    assert.match(String(missing.hint), /vision provider/i);

    const requests = [];
    const server = createServer((req, res) => {
      const chunks = [];
      req.on("data", (chunk) => chunks.push(chunk));
      req.on("end", () => {
        requests.push({ url: req.url, auth: req.headers.authorization || "", body: Buffer.concat(chunks).toString("utf8") });
        if (req.headers.authorization !== "Bearer test-key") {
          res.writeHead(401, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: { message: "bad key" } }));
          return;
        }
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { message: "not found" } }));
      });
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const address = server.address();
      const baseUrl = "http://127.0.0.1:" + address.port + "/v1";
      configureMediaTools({ resolveProviders: async () => [profile(baseUrl, "bad-key")] });
      const denied = await callLocalTool("media.read_image", { path: "pic.png", describe: true });
      assert.equal(denied.ok, true, JSON.stringify(denied));
      assert.equal("description" in denied.result, false, "no description may be invented on provider failure");
      assert.ok(denied.result.failures.some((item) => item.stage === "describe" && item.code === "auth"), JSON.stringify(denied.result.failures));
      assert.equal(requests.length, 1);
      assert.equal(requests[0].url, "/v1/chat/completions");
      assert.equal(requests[0].auth, "Bearer bad-key");
      assert.match(requests[0].body, /data:image\/png;base64/);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

test("media.read_video reports missing ffmpeg explicitly", async () => {
  await withTempDir(async (dir) => {
    await writeFile(join(dir, "clip.mp4"), Buffer.from("synthetic video"));
    configureTools(dir);
    configureMediaTools({
      runner: async (spec) => {
        if (spec.args.includes("-version")) {
          if (spec.command === "ffmpeg") return { ok: false, exitCode: null, stdout: Buffer.alloc(0), stderr: Buffer.alloc(0), errorCode: "ENOENT", error: "spawn ffmpeg ENOENT" };
          return versionReply(spec);
        }
        throw new Error("metadata should not be probed while ffmpeg is unavailable");
      },
    });
    const result = await callLocalTool("media.read_video", { path: "clip.mp4" });
    assert.equal(result.ok, false);
    assert.equal(result.error, "ffmpeg_missing");
    assert.match(String(result.hint), /ffmpeg/i);
  });
});

test("media.read_video returns bounded frame metadata with no base64, and describe needs a vision provider", async () => {
  await withTempDir(async (dir) => {
    await writeFile(join(dir, "clip.mp4"), Buffer.from("synthetic video"));
    configureTools(dir);
    configureMediaTools({ runner: videoRunner() });
    const noProvider = await callLocalTool("media.read_video", { path: "clip.mp4", describe: true });
    assert.equal(noProvider.ok, false);
    assert.equal(noProvider.error, "no_vision_provider");

    const result = await callLocalTool("media.read_video", { path: "clip.mp4", max_frames: 99 });
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.result.kind, "video");
    assert.equal(result.result.mime, "video/mp4");
    assert.equal(result.result.durationSeconds, 10);
    assert.equal(result.result.width, 1280);
    assert.equal(result.result.height, 720);
    assert.equal(result.result.frames.length, MEDIA_LIMITS.maxVideoFrames);
    const serialized = JSON.stringify(result.result);
    assert.equal(serialized.includes("dataBase64"), false);
    assert.equal(serialized.includes("base64"), false);
    assert.ok(result.result.frames.every((frame) => typeof frame.timestampSeconds === "number" && typeof frame.width === "number" && frame.bytes > 0));
    assert.ok(result.result.failures.some((item) => item.code === "no_vision_provider"));
  });
});

test("media.read_audio is metadata-only by default and fails explicitly when transcription has no provider", async () => {
  await withTempDir(async (dir) => {
    await writeFile(join(dir, "voice.wav"), Buffer.from("synthetic audio"));
    configureTools(dir);
    configureMediaTools({ runner: audioRunner() });
    const meta = await callLocalTool("media.read_audio", { path: "voice.wav" });
    assert.equal(meta.ok, true, JSON.stringify(meta));
    assert.equal(meta.result.kind, "audio");
    assert.equal(meta.result.mime, "audio/wav");
    assert.equal(meta.result.durationSeconds, 4.5);
    assert.equal(meta.result.streams.length, 1);
    assert.equal(meta.result.streams[0].channels, 2);
    assert.equal("transcript" in meta.result, false);
    assert.equal(meta.result.failures.some((item) => item.code === "no_transcriber"), false);

    const noProvider = await callLocalTool("media.read_audio", { path: "voice.wav", transcribe: true });
    assert.equal(noProvider.ok, false);
    assert.equal(noProvider.error, "no_transcriber");
    assert.match(String(noProvider.hint), /audio transcriber/i);
  });
});

test("provider builder puts the active profile first, scopes audio to OpenAI-compatible profiles, and allows keyless loopback", () => {
  const candidates = mediaProvidersFromGateway(
    { kind: "openai", base_url: "https://api.example.com/v1", model: "vision-a", api_key: "k0", provider_id: "p1" },
    [
      { id: "p2", kind: "anthropic", base_url: "https://api.anthropic.com", api_key: "k2", models: ["claude-x", "claude-y"] },
      { id: "p3", kind: "ollama", base_url: "http://127.0.0.1:11434", models: ["llava"] },
      { id: "p1", kind: "openai", base_url: "https://api.example.com/v1", api_key: "k0", models: ["vision-a", "vision-b"] },
    ],
  );
  assert.deepEqual(candidates.map((item) => item.id), ["active:vision-a", "p2:claude-x", "p3:llava", "p2:claude-y", "p1:vision-b"]);
  assert.deepEqual(candidates[3].tasks, ["vision"]);
  assert.deepEqual(candidates[0].tasks, ["vision", "audio"]);
  assert.deepEqual(candidates[1].tasks, ["vision"]);
  assert.equal(candidates[1].apiKeyOptional, undefined);
  assert.deepEqual(candidates[2].tasks, ["vision"]);
  assert.equal(candidates[2].apiKeyOptional, true);
  assert.equal(candidates[2].apiKey, "");
});

test("provider HTTP integration describes images, transcribes audio, and never invents a description on failure", async () => {
  const requests = [];
  const server = createServer((req, res) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      requests.push({ url: req.url, auth: req.headers.authorization || "", contentType: req.headers["content-type"] || "", body });
      if (req.headers.authorization !== "Bearer test-key") {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { message: "bad key" } }));
        return;
      }
      if (req.url === "/v1/chat/completions") {
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        res.end('data: {"choices":[{"delta":{"content":"A synthetic test image."}}]}\n\ndata: [DONE]\n\n');
        return;
      }
      if (req.url === "/v1/audio/transcriptions") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ text: "hello orbit", language: "en", segments: [{ start: 0.1, end: 1.1, text: "hello" }, { start: 1.2, end: 2.0, text: "orbit" }] }));
        return;
      }
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { message: "not found" } }));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    const baseUrl = "http://127.0.0.1:" + address.port + "/v1";
    await withTempDir(async (dir) => {
      await writeFile(join(dir, "pic.png"), pngBytes(64, 48));
      await writeFile(join(dir, "voice.wav"), Buffer.from("synthetic audio"));
      configureTools(dir);
      configureMediaTools({
        runner: audioRunner(),
        resolveProviders: async (task) => [profile(baseUrl, "test-key", task === "audio" ? ["audio"] : ["vision"])],
      });

      const image = await callLocalTool("media.read_image", { path: "pic.png", describe: true, prompt: "focus on layout" });
      assert.equal(image.ok, true, JSON.stringify(image));
      assert.equal(image.result.description, "A synthetic test image.");
      assert.equal(image.result.failures.length, 0);
      const chat = requests.find((item) => item.url === "/v1/chat/completions");
      assert.ok(chat);
      assert.equal(chat.auth, "Bearer test-key");
      assert.match(chat.body.toString("utf8"), /data:image\/png;base64/);
      assert.match(chat.body.toString("utf8"), /focus on layout/);

      const audio = await callLocalTool("media.read_audio", { path: "voice.wav", transcribe: true });
      assert.equal(audio.ok, true, JSON.stringify(audio));
      assert.equal(audio.result.transcript.text, "hello orbit");
      assert.equal(audio.result.transcript.language, "en");
      assert.equal(audio.result.transcript.segments.length, 2);
      assert.equal(audio.result.transcript.segments[0].startSeconds, 0.1);
      assert.equal(audio.result.failures.length, 0);
      const upload = requests.find((item) => item.url === "/v1/audio/transcriptions");
      assert.ok(upload);
      assert.equal(upload.auth, "Bearer test-key");
      assert.match(upload.contentType, /^multipart\/form-data; boundary=/);
      const uploadBody = upload.body.toString("utf8");
      assert.match(uploadBody, /name="model"/);
      assert.match(uploadBody, /media-model/);
      assert.match(uploadBody, /filename="voice.wav"/);

      configureMediaTools({ resolveProviders: async () => [profile(baseUrl, "bad-key", ["vision"])] });
      const denied = await callLocalTool("media.read_image", { path: "pic.png", describe: true });
      assert.equal(denied.ok, true, JSON.stringify(denied));
      assert.equal("description" in denied.result, false);
      assert.ok(denied.result.failures.some((item) => item.stage === "describe" && item.code === "auth"));
    });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("media tools abort in-flight ffprobe work through the AbortSignal passed by callLocalTool", async () => {
  await withTempDir(async (dir) => {
    await writeFile(join(dir, "clip.mp4"), Buffer.from("synthetic video"));
    configureTools(dir);
    configureMediaTools({
      runner: async (spec) => {
        if (spec.args.includes("-version")) return versionReply(spec);
        if (spec.command === "ffprobe") {
          return await new Promise((resolve) => {
            const finish = () => resolve({ ok: false, exitCode: null, stdout: Buffer.alloc(0), stderr: Buffer.alloc(0), aborted: true, errorCode: "ABORT_ERR", error: "aborted" });
            if (spec.signal?.aborted) finish(); else spec.signal?.addEventListener("abort", finish, { once: true });
          });
        }
        throw new Error("unexpected command: " + spec.command);
      },
    });
    const controller = new AbortController();
    const pending = callLocalTool("media.read_video", { path: "clip.mp4" }, { signal: controller.signal });
    setTimeout(() => controller.abort(), 30);
    const result = await pending;
    assert.equal(result.ok, false);
    assert.equal(result.error, "aborted");
  });
});
