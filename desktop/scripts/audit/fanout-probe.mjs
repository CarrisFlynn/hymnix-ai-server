import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { rmSync } from "node:fs";
import { createServer } from "node:http";

// Behaviour probe for agent.fanout: a stub OpenAI-compatible endpoint answers every
// request after the same delay, so three tasks finishing in about one delay proves
// they ran at the same time rather than one after another.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-fanout" + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const requests = [];
let inFlight = 0;
let peakInFlight = 0;
const DELAY_MS = 500;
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
    const index = requests.length;
    requests.push({ at: Date.now(), text: text.slice(-40), model: payload.model });
    inFlight += 1;
    peakInFlight = Math.max(peakInFlight, inFlight);
    setTimeout(() => {
      inFlight -= 1;
      response.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
      response.write("data: " + JSON.stringify({ choices: [{ delta: { content: "answer-" + index + " for " + text.slice(-20) } }] }) + "\n\n");
      response.write("data: [DONE]\n\n");
      response.end();
    }, DELAY_MS);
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
    { id: "fanout", name: "Fanout session", createdAt: now, updatedAt: now, count: 1, model: "stub-model", draft: "", pinned: true,
      messages: [{ role: "user", content: "run the fan-out", at: now }] },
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
    { name: "alpha", task: "task-alpha" },
    { name: "beta", task: "task-beta" },
    { name: "gamma", task: "task-gamma" },
  ],
  waitSeconds: 30,
}));
const elapsed = Date.now() - started;
let result;
try { result = JSON.parse(raw); } catch { result = { raw: String(raw).slice(0, 300) }; }
console.log("FANOUT " + JSON.stringify({
  ok: result.ok,
  answered: result.answered,
  total: result.total,
  names: (result.results || []).map((row) => row.name),
  texts: (result.results || []).map((row) => String(row.text).slice(0, 24)),
  elapsedMs: result.elapsedMs,
  wallMs: elapsed,
  distinct: new Set((result.results || []).map((row) => row.text)).size,
  errors: (result.results || []).map((row) => row.error || ""),
}));
console.log("STUB " + JSON.stringify({ requests: requests.length, peakInFlight, models: [...new Set(requests.map((row) => row.model))] }));

// A second fan-out with a window of two: six tasks must go out two at a time.
for (const name of ["alpha", "beta", "gamma"]) await win.evaluate((who) => window.__hymnixDev.runTool("agent.close", { name: who }), name);
requests.length = 0;
peakInFlight = 0;
const before = requests.length;
const raw2 = await win.evaluate(() => window.__hymnixDev.runTool("agent.fanout", {
  tasks: Array.from({ length: 6 }, (_, index) => ({ name: "w" + index, task: "window-" + index })),
  maxParallel: 2,
  waitSeconds: 60,
}));
let windowed;
try { windowed = JSON.parse(raw2); } catch { windowed = { raw: String(raw2).slice(0, 200) }; }
console.log("WINDOW " + JSON.stringify({
  ok: windowed.ok,
  answered: windowed.answered,
  total: windowed.total,
  maxParallel: windowed.maxParallel,
  elapsedMs: windowed.elapsedMs,
  peakInFlight,
  requests: requests.length - before,
  distinct: new Set((windowed.results || []).map((row) => row.text)).size,
}));

await app.close();
stub.close();
