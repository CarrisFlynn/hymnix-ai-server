import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { rmSync } from "node:fs";
import { createServer } from "node:http";

// A run_code program calls back into the tool loop through a ref that used to be set
// once, at mount: inner calls saw the sessions, skills and model of the moment the app
// started. This probe saves a conversation, then asks a program to search for it — the
// program finds it only if the callback points at the newest loop.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-runlive-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const bodies = [];
const stub = createServer((request, response) => {
  if (request.url !== "/v1/chat/completions") { response.writeHead(404); response.end("{}"); return; }
  let body = "";
  request.on("data", (chunk) => { body += chunk; });
  request.on("end", () => {
    let parsed = {};
    try { parsed = JSON.parse(body); } catch { parsed = {}; }
    bodies.push(parsed);
    const rows = Array.isArray(parsed.messages) ? parsed.messages : [];
    const toolRows = rows.filter((row) => row && row.role === "tool");
    const lastTool = toolRows.length ? String(toolRows[toolRows.length - 1].content || "") : "";
    response.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
    response.write("data: " + JSON.stringify({ choices: [{ delta: { role: "assistant" } }] }) + "\n\n");
    if (bodies.length === 1) {
      response.write("data: " + JSON.stringify({ choices: [{ delta: { content: "ok-saved" } }] }) + "\n\n");
    } else if (bodies.length === 2) {
      // A program is an ES module: its value is export default.
      const code = "const r = await tools.call('session_search', { query: 'PROJECT-X' });\nexport default r;";
      response.write("data: " + JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "call-1", type: "function", function: { name: "run_code", arguments: JSON.stringify({ code }) } }] } }] }) + "\n\n");
      response.write("data: " + JSON.stringify({ choices: [{ delta: {}, finish_reason: "tool_calls" }] }) + "\n\n");
    } else {
      const seen = lastTool.includes("PROJECT-X") ? "live-state-ok" : "stale-state";
      response.write("data: " + JSON.stringify({ choices: [{ delta: { content: seen } }] }) + "\n\n");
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
      { id: "live", name: "Live", createdAt: now, updatedAt: now, count: 1, model: "stub-model", draft: "", pinned: true,
        messages: [{ role: "user", content: "hello", at: now }] },
    ]));
  });
  await win.reload();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
  await win.evaluate(() => window.__hymnixDev.dismissOverlays());
  await win.waitForTimeout(1500);
  await win.evaluate((url) => window.__hymnixDev.seedRemote(true, url), stubUrl);

  const type = async (text) => {
    await win.evaluate((value) => {
      const area = document.querySelector("textarea");
      if (!area) return false;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set;
      setter.call(area, value);
      area.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    }, text);
    await win.waitForTimeout(200);
  };
  const waitForText = async (needle, rounds) => {
    for (let attempt = 0; attempt < rounds; attempt += 1) {
      await win.waitForTimeout(100);
      if (await win.evaluate((value) => (document.body.innerText || "").includes(value), needle)) return true;
    }
    return false;
  };

  // First turn: a message that must end up in the saved sessions.
  await type("PROJECT-X is the codename for this work");
  await win.evaluate(() => { const button = document.querySelector(".composer-send"); if (button) button.click(); });
  const saved = await waitForText("ok-saved", 80);
  await win.waitForTimeout(700);

  // Second turn: a program that searches the saved conversations.
  await type("search the conversations");
  await win.evaluate(() => { const button = document.querySelector(".composer-send"); if (button) button.click(); });

  // The approval rows live on the Trace tab; open it, approve, come back.
  let approved = false;
  for (let attempt = 0; attempt < 60 && !approved; attempt += 1) {
    await win.waitForTimeout(100);
    approved = await win.evaluate(() => {
      const button = [...document.querySelectorAll("button")].find((item) => (item.textContent || "").trim() === "Approve");
      if (button) { button.click(); return true; }
      window.__hymnixDev.setChatTab("trace");
      return false;
    });
  }
  await win.evaluate(() => window.__hymnixDev.setChatTab("chat"));
  const lived = await waitForText("live-state-ok", 120);
  const stale = await win.evaluate(() => (document.body.innerText || "").includes("stale-state"));

  const problems = [];
  const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };
  check("the first turn was saved", saved, "no ok-saved");
  check("run_code was approved", approved, "no Approve button");
  check("the program saw the current sessions", lived && !stale, stale ? "the inner call used mount-time state" : "no answer");
  check("a program result reached the model", bodies.length >= 3, String(bodies.length));

  const lastBody = bodies[bodies.length - 1] || {};
  const toolRows = (Array.isArray(lastBody.messages) ? lastBody.messages : []).filter((row) => row && row.role === "tool");
  const toolResult = toolRows.length ? String(toolRows[toolRows.length - 1].content || "").slice(0, 400) : "";
  console.log("RUNLIVE " + JSON.stringify({ ok: problems.length === 0, problems, requests: bodies.length, saved, approved, lived, stale, toolResult }));
  if (problems.length) process.exitCode = 1;
} finally {
  try { await app?.close(); } catch { /* gone */ }
  try { stub.close(); } catch { /* gone */ }
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* held */ }
}
