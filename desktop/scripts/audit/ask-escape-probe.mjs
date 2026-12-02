import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { rmSync } from "node:fs";
import { createServer } from "node:http";

// A question dialog that only answers to a mouse traps the keyboard. Escape dismisses
// it the way the backdrop does — skipped, not answered — and the turn continues.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-askesc-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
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
    response.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
    response.write("data: " + JSON.stringify({ choices: [{ delta: { role: "assistant" } }] }) + "\n\n");
    if (bodies.length === 1) {
      response.write("data: " + JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "call-1", type: "function", function: { name: "ask_user_question", arguments: JSON.stringify({ questions: [{ id: "q1", question: "Pick one?", options: [{ label: "A" }, { label: "B" }] }] }) } }] } }] }) + "\n\n");
      response.write("data: " + JSON.stringify({ choices: [{ delta: {}, finish_reason: "tool_calls" }] }) + "\n\n");
    } else {
      response.write("data: " + JSON.stringify({ choices: [{ delta: { content: "esc-done" } }] }) + "\n\n");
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
      { id: "esc", name: "Esc", createdAt: now, updatedAt: now, count: 1, model: "stub-model", draft: "", pinned: true,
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
    setter.call(area, "ask me");
    area.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  });
  await win.waitForTimeout(250);
  await win.evaluate(() => { const button = document.querySelector(".composer-send"); if (button) button.click(); });

  let opened = false;
  for (let attempt = 0; attempt < 40 && !opened; attempt += 1) {
    await win.waitForTimeout(100);
    opened = await win.evaluate(() => Boolean(document.querySelector(".ask-dialog")));
  }
  await win.keyboard.press("Escape");
  await win.waitForTimeout(400);

  const closed = await win.evaluate(() => !document.querySelector(".ask-dialog"));
  let answered = false;
  for (let attempt = 0; attempt < 80 && !answered; attempt += 1) {
    await win.waitForTimeout(100);
    answered = await win.evaluate(() => (document.body.innerText || "").includes("esc-done"));
  }

  const toolMessage = (() => {
    const second = bodies[1] || {};
    const rows = Array.isArray(second.messages) ? second.messages : [];
    const tool = rows.find((row) => row && row.role === "tool");
    return tool ? String(tool.content || "") : "";
  })();

  const problems = [];
  const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };
  check("the question opened", opened, "no ask dialog");
  check("Escape closed it", closed, "still open");
  check("the answers are empty", /"selected":\[\]/.test(toolMessage), toolMessage.slice(0, 160));
  check("the turn continued", answered, "no esc-done");

  console.log("ASKESC " + JSON.stringify({ ok: problems.length === 0, problems, opened, closed, answered }));
  if (problems.length) process.exitCode = 1;
} finally {
  try { await app?.close(); } catch { /* gone */ }
  try { stub.close(); } catch { /* gone */ }
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* held */ }
}
