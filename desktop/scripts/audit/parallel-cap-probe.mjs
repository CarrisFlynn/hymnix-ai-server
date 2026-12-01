import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { rmSync } from "node:fs";
import { createServer } from "node:http";

// A message with twenty reads should not open twenty at once. DSH bounds the same
// fan-out (maxParallelToolCalls); this app starts at most eight and queues the rest,
// while results still arrive in the order the model asked for.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-pcap-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
const env = { ...process.env, HX_HTTP_ALLOW: "127.0.0.1" };
delete env.ELECTRON_RUN_AS_NODE;

const DELAY_MS = 600;
const CALLS = 12;
const hits = [];
const pages = createServer((request, response) => {
  hits.push(Date.now());
  setTimeout(() => {
    response.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    response.end(JSON.stringify({ path: request.url }));
  }, DELAY_MS);
});
await new Promise((done) => pages.listen(0, "127.0.0.1", done));
const baseUrl = "http://127.0.0.1:" + pages.address().port;

const bodies = [];
const stub = createServer((request, response) => {
  if (request.url !== "/v1/chat/completions") { response.writeHead(404); response.end("{}"); return; }
  let body = "";
  request.on("data", (chunk) => { body += chunk; });
  request.on("end", () => {
    bodies.push(body);
    response.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
    response.write("data: " + JSON.stringify({ choices: [{ delta: { role: "assistant" } }] }) + "\n\n");
    if (bodies.length === 1) {
      const calls = Array.from({ length: CALLS }, (_, index) => ({ index, id: "call-" + index, type: "function", function: { name: "web.fetch", arguments: JSON.stringify({ url: baseUrl + "/p" + index }) } }));
      response.write("data: " + JSON.stringify({ choices: [{ delta: { tool_calls: calls } }] }) + "\n\n");
      response.write("data: " + JSON.stringify({ choices: [{ delta: {}, finish_reason: "tool_calls" }] }) + "\n\n");
    } else {
      response.write("data: " + JSON.stringify({ choices: [{ delta: { content: "cap-done" } }] }) + "\n\n");
    }
    response.write("data: [DONE]\n\n");
    response.end();
  });
});
await new Promise((done) => stub.listen(0, "127.0.0.1", done));
const stubUrl = "http://127.0.0.1:" + stub.address().port;

try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* held */ }
let app;
try {
  app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
  await win.evaluate(() => {
    localStorage.setItem("hymnix.welcome", "1");
    localStorage.setItem("hymnix.whatsNew", "9.9.9");
    localStorage.setItem("hymnix.lang", "en");
    localStorage.setItem("hymnix.surface", "orbit");
  });
  await win.evaluate(() => {
    const now = new Date(1_700_000_000_000).toISOString();
    localStorage.setItem("hymnix.chat.sessions.v2", JSON.stringify([
      { id: "cap", name: "Cap", createdAt: now, updatedAt: now, count: 1, model: "stub-model", draft: "", pinned: true,
        messages: [{ role: "user", content: "hello", at: now }] },
    ]));
  });
  await win.reload();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
  await win.evaluate(() => window.__hymnixDev.dismissOverlays());
  await win.waitForTimeout(1500);
  await win.evaluate((url) => window.__hymnixDev.seedRemote(true, url), stubUrl);

  await win.evaluate(() => {
    const area = document.querySelector("textarea");
    if (!area) return false;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set;
    setter.call(area, "fetch twelve pages");
    area.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  });
  await win.waitForTimeout(300);
  const started = Date.now();
  await win.evaluate(() => { const button = document.querySelector(".composer-send"); if (button) button.click(); });
  let answered = false;
  for (let attempt = 0; attempt < 120 && !answered; attempt += 1) {
    await win.waitForTimeout(100);
    answered = await win.evaluate(() => (document.body.innerText || "").includes("cap-done"));
  }
  const elapsed = Date.now() - started;
  const sorted = hits.slice().sort((a, b) => a - b);
  const firstBatch = sorted.length >= 8 ? sorted[7] - sorted[0] : Infinity;
  const ninth = sorted.length >= 9 ? sorted[8] - sorted[0] : -1;

  const problems = [];
  const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };
  check("all twelve pages were fetched", hits.length === CALLS, String(hits.length));
  check("the first eight start together", firstBatch < DELAY_MS / 2, firstBatch + "ms");
  check("the ninth waits for a slot", ninth >= DELAY_MS / 2, ninth + "ms");
  check("the turn finished", answered, "no cap-done");
  check("it took about two delays, not twelve", elapsed < DELAY_MS * 4, elapsed + "ms");

  console.log("PARALLELCAP " + JSON.stringify({ ok: problems.length === 0, problems, hits: hits.length, firstBatch, ninth, elapsedMs: elapsed }));
  if (problems.length) process.exitCode = 1;
} finally {
  try { await app?.close(); } catch { /* gone */ }
  try { stub.close(); } catch { /* gone */ }
  try { pages.close(); } catch { /* gone */ }
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* held */ }
}
