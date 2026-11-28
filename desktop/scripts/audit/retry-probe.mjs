import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { rmSync } from "node:fs";
import { createServer } from "node:http";

// Behaviour probe for the retry decision: a stub endpoint fails the first attempt of
// one task with a 500, rejects another with a 400, and answers the third directly.
// Only the transient failure may be repeated.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-retry" + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const attempts = new Map();
const stub = createServer((request, response) => {
  if (request.url !== "/v1/chat/completions") { response.writeHead(404); response.end("{}"); return; }
  let body = "";
  request.on("data", (chunk) => { body += chunk; });
  request.on("end", () => {
    let payload = {};
    try { payload = JSON.parse(body); } catch { /* malformed */ }
    const messages = Array.isArray(payload.messages) ? payload.messages : [];
    const lastUser = [...messages].reverse().find((row) => row && row.role === "user");
    const text = lastUser ? String(lastUser.content) : "";
    const key = text.includes("retry-me") ? "retry" : text.includes("reject-me") ? "reject" : "fine";
    const seen = (attempts.get(key) || 0) + 1;
    attempts.set(key, seen);
    if (key === "reject") { response.writeHead(400, { "Content-Type": "application/json" }); response.end(JSON.stringify({ error: { message: "bad request" } })); return; }
    if (key === "retry" && seen === 1) { response.writeHead(500, { "Content-Type": "application/json" }); response.end(JSON.stringify({ error: { message: "server hiccup" } })); return; }
    response.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
    response.write("data: " + JSON.stringify({ choices: [{ delta: { content: key === "retry" ? "recovered" : "answered-" + key } }] }) + "\n\n");
    response.write("data: [DONE]\n\n");
    response.end();
  });
});
await new Promise((done) => stub.listen(0, "127.0.0.1", done));
const stubUrl = "http://127.0.0.1:" + stub.address().port;

try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* still held */ }
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
const win = await app.firstWindow();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
await win.evaluate(() => { localStorage.setItem("hymnix.welcome", "1"); localStorage.setItem("hymnix.whatsNew", "9.9.9"); localStorage.setItem("hymnix.lang", "en"); });
await win.evaluate(() => {
  const now = new Date(1_700_000_000_000).toISOString();
  localStorage.setItem("hymnix.chat.sessions.v2", JSON.stringify([
    { id: "retry", name: "Retry session", createdAt: now, updatedAt: now, count: 1, model: "stub-model", draft: "", pinned: true,
      messages: [{ role: "user", content: "run", at: now }] },
  ]));
});
await win.reload();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
await win.evaluate(() => window.__hymnixDev.dismissOverlays());
await win.waitForTimeout(1200);
await win.evaluate((url) => window.__hymnixDev.seedRemote(true, url), stubUrl);

const started = Date.now();
const raw = await win.evaluate(() => window.__hymnixDev.runTool("agent.fanout", {
  tasks: [
    { name: "retry", task: "retry-me" },
    { name: "reject", task: "reject-me" },
    { name: "fine", task: "fine" },
  ],
  maxParallel: 3,
  waitSeconds: 30,
}));
const elapsed = Date.now() - started;
let result;
try { result = JSON.parse(raw); } catch { result = { raw: String(raw).slice(0, 300) }; }
console.log("RETRY " + JSON.stringify({
  ok: result.ok,
  answered: result.answered,
  total: result.total,
  results: (result.results || []).map((row) => ({ name: row.name, status: row.status, text: String(row.text).slice(0, 20), error: String(row.error || "").slice(0, 40) })),
  attempts: Object.fromEntries(attempts),
  elapsedMs: elapsed,
}));

await app.close();
stub.close();
