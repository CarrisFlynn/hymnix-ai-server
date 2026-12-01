import { _electron as electron } from "@playwright/test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createServer } from "node:http";

// A user can invoke a skill by its id. DSH documents the gesture: the skill document
// appears in the conversation as the request. Without it, a user who knows the name of
// the skill they want still has to ask the model to load it first.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-skillcmd-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* held */ }
mkdirSync(resolve(profile, "skills", "demo-skill"), { recursive: true });
writeFileSync(resolve(profile, "skills", "demo-skill", "SKILL.md"), [
  "# Demo skill",
  "",
  "description: Summarises the demo task.",
  "",
  "BODY-INSTRUCTIONS: follow these steps when invoked.",
].join("\n"), "utf8");

const bodies = [];
const stub = createServer((request, response) => {
  if (request.url !== "/v1/chat/completions") { response.writeHead(404); response.end("{}"); return; }
  let body = "";
  request.on("data", (chunk) => { body += chunk; });
  request.on("end", () => {
    bodies.push(body);
    response.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
    response.write("data: " + JSON.stringify({ choices: [{ delta: { role: "assistant" } }] }) + "\n\n");
    response.write("data: " + JSON.stringify({ choices: [{ delta: { content: "skill-ran" } }] }) + "\n\n");
    response.write("data: [DONE]\n\n");
    response.end();
  });
});
await new Promise((done) => stub.listen(0, "127.0.0.1", done));
const stubUrl = "http://127.0.0.1:" + stub.address().port;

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
      { id: "skill", name: "Skill", createdAt: now, updatedAt: now, count: 1, model: "stub-model", draft: "", pinned: true,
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
    setter.call(area, "/demo-skill explain the form");
    area.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  });
  await win.waitForTimeout(300);
  await win.evaluate(() => { const button = document.querySelector(".composer-send"); if (button) button.click(); });
  let answered = false;
  for (let attempt = 0; attempt < 80 && !answered; attempt += 1) {
    await win.waitForTimeout(100);
    answered = await win.evaluate(() => (document.body.innerText || "").includes("skill-ran"));
  }

  const first = bodies[0] || "";
  const problems = [];
  const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };
  check("a request was sent", bodies.length >= 1, String(bodies.length));
  check("the skill document is in the request", first.includes("BODY-INSTRUCTIONS"), "body missing");
  check("the invocation is still there", first.includes("explain the form"), "argument missing");
  check("the skill is labelled", first.includes("[Skill: demo-skill]"), "label missing");
  check("the turn answered", answered, "no skill-ran");

  console.log("SKILLCMD " + JSON.stringify({ ok: problems.length === 0, problems, requests: bodies.length, labelled: first.includes("[Skill: demo-skill]"), answered }));
  if (problems.length) process.exitCode = 1;
} finally {
  try { await app?.close(); } catch { /* gone */ }
  try { stub.close(); } catch { /* gone */ }
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* held */ }
}
