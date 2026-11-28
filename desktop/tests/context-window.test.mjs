import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { ContextCache, fetchContextLength, readContextLength } from "../src/main/model-context.ts";
import { CONTEXT_BUDGET_MAX, CONTEXT_BUDGET_MIN, CONTEXT_BUDGET_TOKENS, contextBudgetFor } from "../src/renderer/lib/context-window.js";

// A real socket, not a stubbed fetch: this is what the main process actually does.
async function stub(handler) {
  const server = createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, base: "http://127.0.0.1:" + server.address().port };
}

test("the window is read from the architecture key Ollama writes", () => {
  assert.equal(readContextLength({ model_info: { "llama.context_length": 32768 } }), 32768);
  assert.equal(readContextLength({ model_info: { "qwen2.context_length": 131072, "qwen2.embedding_length": 1024 } }), 131072);
  assert.equal(readContextLength({ model_info: { context_length: 8192 } }), 8192);
  assert.equal(readContextLength({ model_info: {} }), null);
  assert.equal(readContextLength({}), null);
  assert.equal(readContextLength(null), null);
  assert.equal(readContextLength({ model_info: { "llama.context_length": "big" } }), null);
  assert.equal(readContextLength({ model_info: { "llama.context_length": -1 } }), null);
});

test("a real server answer becomes a context length", async () => {
  const { server, base } = await stub((request, response) => {
    let body = "";
    request.on("data", (chunk) => { body += chunk; });
    request.on("end", () => {
      assert.equal(request.url, "/api/show");
      assert.equal(JSON.parse(body).model, "qwen3:8b");
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ model_info: { "qwen3.context_length": 40960 } }));
    });
  });
  try {
    const row = await fetchContextLength(base, "qwen3:8b");
    assert.deepEqual(row, { ok: true, model: "qwen3:8b", contextLength: 40960 });
  } finally { server.close(); }
});

test("a model that reports no window is unknown, not a guess", async () => {
  const { server, base } = await stub((request, response) => {
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ model_info: {} }));
  });
  try {
    const row = await fetchContextLength(base, "mystery");
    assert.equal(row.ok, false);
    assert.equal(row.error, "context_unknown");
  } finally { server.close(); }
});

test("an HTTP error and a silent server both come back as failures", async () => {
  const missing = await stub((request, response) => { response.writeHead(404); response.end("{}"); });
  try {
    const row = await fetchContextLength(missing.base, "gone");
    assert.equal(row.ok, false);
    assert.equal(row.error, "ollama_http_404");
  } finally { missing.server.close(); }

  const silent = await stub(() => { /* never answers */ });
  try {
    const started = Date.now();
    const row = await fetchContextLength(silent.base, "slow", { timeoutMs: 500 });
    const elapsed = Date.now() - started;
    assert.equal(row.ok, false);
    assert.equal(row.error, "context_unavailable");
    assert.ok(elapsed < 3000, "the deadline released the caller, took " + elapsed + "ms");
  } finally { silent.server.close(); }
});

test("an empty model name never reaches the network", async () => {
  const row = await fetchContextLength("http://127.0.0.1:9", "  ");
  assert.equal(row.ok, false);
  assert.equal(row.error, "model_required");
});

test("the cache keeps one answer per model and forgets it when stale", () => {
  let now = 1_000;
  const cache = new ContextCache(5_000, () => now);
  const row = { ok: true, model: "qwen3:8b", contextLength: 40960 };
  assert.equal(cache.get("qwen3:8b"), null);
  cache.set("qwen3:8b", row);
  assert.deepEqual(cache.get("qwen3:8b"), row);
  now += 6_000;
  assert.equal(cache.get("qwen3:8b"), null, "a stale window is asked for again");
  cache.set("", row);
  assert.equal(cache.get(""), null, "an empty model is not cached");
});

test("the fold budget follows the window, with a floor and a ceiling", () => {
  assert.equal(contextBudgetFor(32768), Math.round(32768 * 0.6));
  assert.equal(contextBudgetFor(2000), CONTEXT_BUDGET_MIN, "a tiny window does not fold every turn");
  assert.equal(contextBudgetFor(1_000_000), CONTEXT_BUDGET_MAX);
  assert.equal(contextBudgetFor(0), CONTEXT_BUDGET_TOKENS, "unknown keeps the conservative default");
  assert.equal(contextBudgetFor(null), CONTEXT_BUDGET_TOKENS);
  assert.equal(contextBudgetFor("abc"), CONTEXT_BUDGET_TOKENS);
  assert.equal(contextBudgetFor(8192), 4915);
});
