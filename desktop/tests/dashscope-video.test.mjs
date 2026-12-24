import { test } from "node:test";
import assert from "node:assert/strict";
import { buildVideoSubmitRequest, generateVideo } from "../src/main/media-generation.ts";
import { mediaGenerationProviderConfig } from "../src/main/agent-tools.ts";

const provider = mediaGenerationProviderConfig("video", { baseUrl: "https://dashscope.aliyuncs.com/api/v1", apiKey: "dashscope-test-key", model: "wan3.0-video" });
const jsonResponse = (payload, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(payload) });

test("DashScope Wan video protocol auto-detects and supports base with/without /api/v1 and overrides", () => {
  assert.equal(provider.dashscopeVideo, true);
  assert.equal(provider.video.submitUrl, "/services/aigc/video-generation/video-synthesis");
  assert.equal(provider.video.pollUrl, "/tasks/{jobId}");
  const bare = mediaGenerationProviderConfig("video", { baseUrl: "https://dashscope-intl.aliyuncs.com", apiKey: "k", model: "wan2.6-t2v" });
  assert.equal(bare.dashscopeVideo, true);
  assert.equal(bare.video.submitUrl, "/api/v1/services/aigc/video-generation/video-synthesis");
  assert.equal(bare.video.pollUrl, "/api/v1/tasks/{jobId}");
  const generic = mediaGenerationProviderConfig("video", { baseUrl: "https://dashscope.aliyuncs.com/api/v1", model: "wan3.0-video", protocol: "generic" });
  assert.equal(generic.dashscopeVideo, undefined);
  assert.equal(generic.video, undefined);
  const forced = mediaGenerationProviderConfig("video", { baseUrl: "https://proxy.example/api/v1", model: "custom-video", protocol: "dashscope" });
  assert.equal(forced.dashscopeVideo, true);
  assert.equal(forced.video.pollUrl, "/tasks/{jobId}");
});

test("DashScope Wan video submit builds nested request with async header and resolution mapping", () => {
  const submit = buildVideoSubmitRequest(provider, { prompt: "a horse", durationSeconds: 8, size: "1920x1080" });
  assert.equal(submit.url, "https://dashscope.aliyuncs.com/api/v1/services/aigc/video-generation/video-synthesis");
  assert.equal(submit.headers["X-DashScope-Async"], "enable");
  const body = JSON.parse(submit.body);
  assert.equal(body.model, "wan3.0-video");
  assert.equal(body.input.prompt, "a horse");
  assert.equal(body.parameters.resolution, "1080P");
  assert.equal(body.parameters.duration, 8);
  const mid = JSON.parse(buildVideoSubmitRequest(provider, { prompt: "a horse", size: "1280x720" }).body);
  assert.equal(mid.parameters.resolution, "720P");
  assert.throws(() => buildVideoSubmitRequest(provider, { prompt: "a horse", firstFrame: { dataUrl: "data:image/png;base64,iVBORw0KGgo=" } }), /firstFrame|lastFrame|DashScope/i);
});

test("DashScope Wan video polls tasks and reports success or failure", async () => {
  const calls = [];
  const outcomes = [
    jsonResponse({ output: { task_id: "v-1", task_status: "PENDING" } }),
    jsonResponse({ output: { task_id: "v-1", task_status: "RUNNING" } }),
    jsonResponse({ output: { task_id: "v-1", task_status: "SUCCEEDED", video_url: "https://cdn.example/v.mp4" } }),
  ];
  const result = await generateVideo({ prompt: "a horse", durationSeconds: 5 }, {
    provider,
    poll: { maxAttempts: 5, intervalMs: 1, maxTotalMs: 5000 },
    sleep: async () => {},
    fetch: async (url, init) => { calls.push({ url, method: init.method }); return outcomes.shift(); },
  });
  assert.equal(result.ok, true);
  assert.equal(result.videoUrl, "https://cdn.example/v.mp4");
  assert.equal(calls[0].url, "https://dashscope.aliyuncs.com/api/v1/services/aigc/video-generation/video-synthesis");
  assert.equal(calls[1].url, "https://dashscope.aliyuncs.com/api/v1/tasks/v-1");
  assert.ok(result.attempts.some((a) => a.phase === "poll" && a.outcome === "pending"));
  const failedOutcomes = [
    jsonResponse({ output: { task_id: "v-2", task_status: "PENDING" } }),
    jsonResponse({ output: { task_status: "FAILED", message: "content blocked" } }),
  ];
  const failed = await generateVideo({ prompt: "a horse" }, {
    provider,
    poll: { maxAttempts: 5, intervalMs: 1, maxTotalMs: 5000 },
    sleep: async () => {},
    fetch: async () => failedOutcomes.shift(),
  });
  assert.equal(failed.ok, false);
  assert.equal(failed.error.category, "job_failed");
  assert.match(failed.error.message, /content blocked/);
});
