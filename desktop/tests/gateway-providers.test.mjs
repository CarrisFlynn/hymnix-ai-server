import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { probeProvider, streamProvider } from "../src/main/providers.ts";

function listen(server) {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve("http://127.0.0.1:" + server.address().port)));
}
function recorder(handler) {
  const seen = [];
  const server = createServer((request, response) => {
    let raw = "";
    request.on("data", (chunk) => { raw += chunk; });
    request.on("end", () => {
      const record = { method: request.method, url: request.url, headers: request.headers, body: raw ? JSON.parse(raw) : null };
      seen.push(record);
      handler(record, response);
    });
  });
  return { server, seen };
}
async function withServer(t, handler) {
  const { server, seen } = recorder(handler);
  t.after(() => server.close());
  const base = await listen(server);
  return { base, seen };
}
function sse(response, events) {
  response.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache" });
  for (const event of events) response.write(event);
  response.end();
}
const DATA = (payload) => "data: " + JSON.stringify(payload) + "\n\n";
const signal = () => new AbortController().signal;

test("keyless Anthropic requests still carry anthropic-version and no auth header", async (t) => {
  const { base, seen } = await withServer(t, (_record, response) => sse(response, [DATA({ type: "message_stop" })]));
  await streamProvider({ kind: "anthropic", baseUrl: base, apiKey: "", model: "claude-sonnet-4-5", maxTokens: 16 },
    [{ role: "user", content: "hi" }], signal(), () => undefined);
  const request = seen.at(-1);
  assert.equal(request.url, "/v1/messages");
  assert.equal(request.headers["anthropic-version"], "2023-06-01");
  assert.equal(request.headers["x-api-key"], undefined);
  assert.equal(request.headers.authorization, undefined);
});

test("a non-stream Anthropic response emits tool_use blocks and text", async (t) => {
  const payload = {
    id: "msg_1", type: "message", role: "assistant", stop_reason: "tool_use",
    content: [
      { type: "text", text: "checking" },
      { type: "tool_use", id: "toolu_1", name: "fs.write", input: { path: "a.txt", content: "x" } },
    ],
  };
  const { base, seen } = await withServer(t, (_record, response) => {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify(payload));
  });
  const texts = [];
  const calls = [];
  await streamProvider({ kind: "anthropic", baseUrl: base, apiKey: "", model: "claude-sonnet-4-5" },
    [{ role: "user", content: "go" }], signal(), (delta) => {
      const slot = delta.choices?.[0]?.delta;
      if (slot?.content) texts.push(slot.content);
      if (slot?.tool_calls) for (const call of slot.tool_calls) calls.push(call);
    });
  assert.deepEqual(texts, ["checking"]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].id, "toolu_1");
  assert.equal(calls[0].function.name, "fs.write");
  assert.deepEqual(JSON.parse(calls[0].function.arguments), { path: "a.txt", content: "x" });
  assert.equal(seen.length, 1);
});

test("OpenClaw sends image turns as OpenAI content parts", async (t) => {
  const { base, seen } = await withServer(t, (_record, response) => sse(response, [DATA({ choices: [{ delta: { content: "ok" } }] }), "data: [DONE]\n\n"]));
  await streamProvider({ kind: "openclaw", baseUrl: base, apiKey: "k", model: "openclaw", agentId: "main" },
    [{ role: "user", content: "look", images: [{ mime: "image/png", data: "AAAA" }] }], signal(), () => undefined);
  const message = seen.at(-1).body.messages[0];
  assert.equal(Array.isArray(message.content), true);
  assert.deepEqual(message.content[0], { type: "text", text: "look" });
  assert.deepEqual(message.content[1], { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } });
});

test("an OpenAI SSE stream without [DONE] rejects as incomplete_stream", async (t) => {
  const { base } = await withServer(t, (_record, response) => sse(response, [DATA({ choices: [{ delta: { content: "cut" } }] })]));
  await assert.rejects(
    () => streamProvider({ kind: "openai", baseUrl: base, apiKey: "k", model: "m" }, [{ role: "user", content: "hi" }], signal(), () => undefined),
    (error) => JSON.parse(error.message).code === "incomplete_stream",
  );
});

test("a truncated Anthropic SSE stream without message_stop rejects as incomplete_stream", async (t) => {
  const { base } = await withServer(t, (_record, response) => sse(response, [
    DATA({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "cut" } }),
    DATA({ type: "message_delta", delta: { stop_reason: "end_turn" } }),
  ]));
  await assert.rejects(
    () => streamProvider({ kind: "anthropic", baseUrl: base, apiKey: "k", model: "claude-sonnet-4-5" }, [{ role: "user", content: "hi" }], signal(), () => undefined),
    (error) => JSON.parse(error.message).code === "incomplete_stream",
  );
});

test("an OpenClaw SSE stream without [DONE] rejects as incomplete_stream", async (t) => {
  const { base } = await withServer(t, (_record, response) => sse(response, [DATA({ choices: [{ delta: { content: "cut" } }] })]));
  await assert.rejects(
    () => streamProvider({ kind: "openclaw", baseUrl: base, apiKey: "k", model: "openclaw/default" }, [{ role: "user", content: "hi" }], signal(), () => undefined),
    (error) => JSON.parse(error.message).code === "incomplete_stream",
  );
});

test("an Ollama NDJSON stream without a done frame rejects as incomplete_stream", async (t) => {
  const { base } = await withServer(t, (_record, response) => {
    response.writeHead(200, { "content-type": "application/x-ndjson" });
    response.end(JSON.stringify({ message: { role: "assistant", content: "cut" }, done: false }) + "\n");
  });
  await assert.rejects(
    () => streamProvider({ kind: "ollama", baseUrl: base, model: "qwen3:8b" }, [{ role: "user", content: "hi" }], signal(), () => undefined),
    (error) => JSON.parse(error.message).code === "incomplete_stream",
  );
});

test("probeProvider reports the fallback probe error, not the model-list error", async (t) => {
  const { base, seen } = await withServer(t, (record, response) => {
    response.writeHead(record.url.includes("/models") ? 500 : 400, { "content-type": "application/json" });
    response.end(JSON.stringify({ error: { message: record.url.includes("/models") ? "catalog exploded" : "fallback rejected the model" } }));
  });
  const probe = await probeProvider({ kind: "anthropic", baseUrl: base, apiKey: "k", model: "claude-x" }, signal());
  assert.equal(probe.ok, false);
  assert.equal(probe.message, "fallback rejected the model");
  assert.equal(seen.length, 2);
});

test("the provider adapter refuses to send an API key over non-loopback plain http", async () => {
  await assert.rejects(
    () => streamProvider({ kind: "openai", baseUrl: "http://friend.example.com/v1", apiKey: "sk-secret", model: "m" },
      [{ role: "user", content: "hi" }], signal(), () => undefined),
    /plain http/,
  );
});
