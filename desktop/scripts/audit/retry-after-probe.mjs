import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { rmSync } from "node:fs";
import { createServer } from "node:http";

// Behaviour probe for honouring Retry-After: the stub rate-limits the first attempt
// with "Retry-After: 1" and answers the second. The pause must be about the server's
// second, not the local 400 ms default.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-retry-after" + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const at = [];
const stub = createServer((request, response) => {
  if (request.url !== "/v1/chat/completions") { response.writeHead(404); response.end("{}"); return; }
  let body = "";
  request.on("data", (chunk) => { body += chunk; });
  request.on("end", () => {
    at.push(Date.now());
    if (at.length === 1) {
      response.writeHead(429, { "Content-Type": "application/json", "Retry-After": "1" });
      response.end(JSON.stringify({ error: { message: "rate limited" } }));
      return;
    }
    response.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
    response.write("data: " + JSON.stringify({ choices: [{ delta: { content: "after-the-wait" } }] }) + "\n\n");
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
    { id: "after", name: "Retry-After session", createdAt: now, updatedAt: now, count: 1, model: "stub-model", draft: "", pinned: true,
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
  tasks: [{ name: "wait", task: "respect the header" }],
  waitSeconds: 30,
}));
const elapsed = Date.now() - started;
let result;
try { result = JSON.parse(raw); } catch { result = { raw: String(raw).slice(0, 200) }; }
const gap = at.length >= 2 ? at[1] - at[0] : -1;
console.log("RETRY_AFTER " + JSON.stringify({
  requests: at.length,
  gapMs: gap,
  usedServerWait: gap >= 900,
  answered: result.answered,
  text: String((result.results || [{}])[0].text || "").slice(0, 30),
  elapsedMs: elapsed,
}));

await app.close();
stub.close();
