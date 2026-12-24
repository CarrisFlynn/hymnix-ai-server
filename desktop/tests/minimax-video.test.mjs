import { test } from "node:test";
import assert from "node:assert/strict";
import { buildVideoSubmitRequest, buildVideoPollRequest, generateVideo } from "../src/main/media-generation.ts";
import { mediaGenerationProviderConfig } from "../src/main/agent-tools.ts";

const TINY_PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=";
const provider = mediaGenerationProviderConfig("video", { baseUrl: "https://api.minimax.io/v1", apiKey: "test-key", model: "MiniMax-Hailuo-2.3" });
const jsonResponse = (payload, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(payload) });

test("MiniMax video host configures its native submit, poll and file retrieve protocol", () => {
  assert.equal(provider.minimaxVideo, true);
  assert.equal(provider.video.submitUrl, "/video_generation");
  assert.equal(provider.video.pollUrl, "/query/video_generation?task_id={jobId}");
  assert.equal(provider.video.fileRetrieveUrl, "/files/retrieve?file_id={fileId}");
  const bare = mediaGenerationProviderConfig("video", { baseUrl: "https://api.minimax.io", apiKey: "test-key", model: "MiniMax-Hailuo-2.3" });
  assert.equal(buildVideoSubmitRequest(bare, { prompt: "a horse", durationSeconds: 6 }).url, "https://api.minimax.io/v1/video_generation");
  const openai = mediaGenerationProviderConfig("video", { baseUrl: "https://api.openai.com/v1", model: "sora" });
  assert.equal(openai.minimaxVideo, undefined);
});

test("MiniMax video submit sends model/prompt/duration and poll uses task_id", () => {
  const submit = buildVideoSubmitRequest(provider, { prompt: "a horse", durationSeconds: 6 });
  assert.equal(submit.url, "https://api.minimax.io/v1/video_generation");
  assert.equal(submit.method, "POST");
  assert.equal(submit.headers.Authorization, "Bearer test-key");
  const body = JSON.parse(submit.body);
  assert.equal(body.model, "MiniMax-Hailuo-2.3");
  assert.equal(body.prompt, "a horse");
  assert.equal(body.duration, 6);
  assert.equal(body.aspect_ratio, undefined);
  const poll = buildVideoPollRequest(provider, "job-9");
  assert.equal(poll.url, "https://api.minimax.io/v1/query/video_generation?task_id=job-9");
  assert.equal(poll.method, "GET");
  const withFrames = buildVideoSubmitRequest(provider, { prompt: "a horse", firstFrame: { dataUrl: "data:image/png;base64," + TINY_PNG }, lastFrame: { dataUrl: "data:image/png;base64," + TINY_PNG } });
  const framesBody = JSON.parse(withFrames.body);
  assert.equal(withFrames.headers["Content-Type"], "application/json");
  assert.equal(framesBody.first_frame_image, "data:image/png;base64," + TINY_PNG);
  assert.equal(framesBody.last_frame_image, "data:image/png;base64," + TINY_PNG);
});

test("MiniMax video success resolves file_id through files/retrieve download_url", async () => {
  const calls = [];
  const outcomes = [
    jsonResponse({ task_id: "job-1", base_resp: { status_code: 0, status_msg: "success" } }),
    jsonResponse({ task_id: "job-1", status: "Success", file_id: "file-1", base_resp: { status_code: 0, status_msg: "success" } }),
    jsonResponse({ file: { file_id: 123, download_url: "https://cdn.example/video.mp4" }, base_resp: { status_code: 0, status_msg: "success" } }),
  ];
  const result = await generateVideo({ prompt: "a horse", durationSeconds: 6 }, {
    provider,
    poll: { maxAttempts: 3, intervalMs: 1, maxTotalMs: 5000 },
    sleep: async () => {},
    fetch: async (url, init) => { calls.push({ url, method: init.method }); return outcomes.shift(); },
  });
  assert.equal(result.ok, true);
  assert.equal(result.videoUrl, "https://cdn.example/video.mp4");
  assert.equal(calls[0].url, "https://api.minimax.io/v1/video_generation");
  assert.equal(calls[1].url, "https://api.minimax.io/v1/query/video_generation?task_id=job-1");
  assert.equal(calls[2].url, "https://api.minimax.io/v1/files/retrieve?file_id=file-1");
  assert.ok(result.attempts.some((a) => a.url.includes("/files/retrieve") && a.outcome === "success"));
});

test("MiniMax video retrieve failures are reported", async () => {
  const outcomes = [
    jsonResponse({ task_id: "job-2", base_resp: { status_code: 0, status_msg: "success" } }),
    jsonResponse({ task_id: "job-2", status: "Success", file_id: "file-2", base_resp: { status_code: 0 } }),
    jsonResponse({ file: {}, base_resp: { status_code: 0 } }),
  ];
  const result = await generateVideo({ prompt: "a horse", durationSeconds: 6 }, {
    provider,
    poll: { maxAttempts: 3, intervalMs: 1, maxTotalMs: 5000 },
    sleep: async () => {},
    fetch: async () => outcomes.shift(),
  });
  assert.equal(result.ok, false);
  assert.equal(result.error.category, "invalid_response");
  assert.equal(result.error.code, "missing_download_url");
});
