import test from "node:test";
import assert from "node:assert/strict";
import { chatEndpoint, detectKind, listProviderModels, messagesEndpoint } from "../src/main/providers.ts";

test("Volcengine Ark and OpenCode Go URLs keep their gateway prefixes", () => {
  assert.equal(chatEndpoint("https://ark.cn-beijing.volces.com/api/v3"), "https://ark.cn-beijing.volces.com/api/v3/chat/completions");
  assert.equal(chatEndpoint("https://opencode.ai/inference/go/openai/v1"), "https://opencode.ai/inference/go/openai/v1/chat/completions");
  assert.equal(messagesEndpoint("https://opencode.ai/inference/go/anthropic/v1"), "https://opencode.ai/inference/go/anthropic/v1/messages");
  assert.equal(detectKind("https://opencode.ai/inference/go/anthropic/v1", "openai"), "anthropic");
  assert.equal(detectKind("https://ark.cn-beijing.volces.com/api/v3", "openai"), "openai");
});

test("OpenCode Go sends a stable session header and uses its canonical models catalog", async () => {
  const original = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url, init) => {
    seen.push({ url: String(url), headers: init.headers || {} });
    const target = String(url);
    if (target.endsWith("/models")) return new Response(JSON.stringify({ data: [{ id: "deepseek-v4-pro" }] }), { status: 200, headers: { "content-type": "application/json" } });
    return new Response("data: [DONE]\n\n", { status: 200, headers: { "content-type": "text/event-stream" } });
  };
  try {
    const openai = { kind: "openai", baseUrl: "https://opencode.ai/inference/go/openai/v1", apiKey: "oc-key", model: "deepseek-v4-pro" };
    const anthropic = { kind: "anthropic", baseUrl: "https://opencode.ai/inference/go/anthropic/v1", apiKey: "oc-key", model: "minimax-m4" };
    assert.deepEqual(await listProviderModels(openai, new AbortController().signal), ["deepseek-v4-pro"]);
    assert.equal(seen.at(-1).url, "https://opencode.ai/inference/go/v1/models");
    assert.ok(seen.at(-1).headers["x-opencode-session"]);
    const { streamProvider } = await import("../src/main/providers.ts");
    await streamProvider(openai, [{ role: "user", content: "hi" }], new AbortController().signal, () => {});
    const first = seen.at(-1);
    await streamProvider(anthropic, [{ role: "user", content: "hi" }], new AbortController().signal, () => {});
    const second = seen.at(-1);
    assert.equal(first.url, "https://opencode.ai/inference/go/openai/v1/chat/completions");
    assert.equal(second.url, "https://opencode.ai/inference/go/anthropic/v1/messages");
    assert.equal(first.headers["x-opencode-session"], second.headers["x-opencode-session"]);
    assert.equal(first.headers.Authorization, "Bearer oc-key");
    assert.equal(second.headers.Authorization, "Bearer oc-key");
  } finally { globalThis.fetch = original; }
});

