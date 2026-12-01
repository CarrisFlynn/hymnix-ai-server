import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { rmSync } from "node:fs";
import { createServer } from "node:http";

// A model that asks for three pages in one message should wait for the slowest, not
// for the sum. DSH lets tools opt into concurrent sibling scheduling; Codex gathers
// them with Promise.all. This probe answers every page after 600 ms, asks for three in
// one assistant message, and times the turn end to end.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-parallel-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
const env = { ...process.env, HX_HTTP_ALLOW: "127.0.0.1" };
delete env.ELECTRON_RUN_AS_NODE;

const DELAY_MS = 600;
let pageHits = 0;
const hits = [];
const pages = createServer((request, response) => {
  pageHits += 1;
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
    let parsed = {};
    try { parsed = JSON.parse(body); } catch { parsed = { broken: body.slice(0, 200) }; }
    bodies.push(parsed);
    response.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
    response.write("data: " + JSON.stringify({ choices: [{ delta: { role: "assistant" } }] }) + "\n\n");
    if (bodies.length === 1) {
      const calls = [1, 2, 3].map((n) => ({ index: n - 1, id: "call-" + n, type: "function", function: { name: "web.fetch", arguments: JSON.stringify({ url: baseUrl + "/page-" + n }) } }));
      response.write("data: " + JSON.stringify({ choices: [{ delta: { tool_calls: calls } }] }) + "\n\n");
      response.write("data: " + JSON.stringify({ choices: [{ delta: {}, finish_reason: "tool_calls" }] }) + "\n\n");
    } else {
      response.write("data: " + JSON.stringify({ choices: [{ delta: { content: "fetches-done" } }] }) + "\n\n");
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
      { id: "parallel", name: "Parallel", createdAt: now, updatedAt: now, count: 1, model: "stub-model", draft: "", pinned: true,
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
    setter.call(area, "fetch three pages");
    area.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  });
  await win.waitForTimeout(300);
  const started = Date.now();
  await win.evaluate(() => { const button = document.querySelector(".composer-send"); if (button) button.click(); });
  let answered = false;
  for (let attempt = 0; attempt < 80 && !answered; attempt += 1) {
    await win.waitForTimeout(100);
    answered = await win.evaluate(() => (document.body.innerText || "").includes("fetches-done"));
  }
  const elapsed = Date.now() - started;

  const problems = [];
  const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };
  check("all three pages were fetched", pageHits === 3, String(pageHits));
  check("the turn finished", answered, "no fetches-done");
  // The spread between the first and last request is the honest signal: sequential
  // calls are one delay apart, concurrent ones arrive together.
  const spread = hits.length > 1 ? hits[hits.length - 1] - hits[0] : 0;
  check("the calls overlapped", spread < DELAY_MS / 2, spread + "ms between first and last request");
  check("and the turn did not pay three delays", elapsed < DELAY_MS * 2, elapsed + "ms");
  console.log("PARALLEL " + JSON.stringify({ ok: problems.length === 0, problems, elapsedMs: elapsed, pageHits, spreadMs: spread, delayMs: DELAY_MS }));
  if (problems.length) process.exitCode = 1;
} finally {
  try { await app?.close(); } catch { /* gone */ }
  try { stub.close(); } catch { /* gone */ }
  try { pages.close(); } catch { /* gone */ }
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* held */ }
}
