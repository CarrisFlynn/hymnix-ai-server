import { _electron as electron } from "@playwright/test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createServer } from "node:http";

// A skill nobody is told about is a skill nobody uses. Orbit shipped skill.list and
// skill.load and no catalog, so the model had to guess; DSH publishes one summary per
// skill before the first request (dsh-tool-skill, "Skill catalog template"), and Codex
// keeps a bounded skill catalog in its session state. This probe installs one skill in
// a throwaway profile, sends one message to a stub endpoint, and reads the system
// prompt the model actually received.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-skills-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* still held */ }
mkdirSync(resolve(profile, "skills", "demo-skill"), { recursive: true });
writeFileSync(resolve(profile, "skills", "demo-skill", "SKILL.md"), [
  "# Demo skill",
  "",
  "description: Summarises the demo task for the probe.",
  "",
  "Full instructions go here; the catalog must not include this body.",
].join("\n"), "utf8");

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
    response.write("data: " + JSON.stringify({ choices: [{ delta: { content: "catalog-read" } }] }) + "\n\n");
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
      { id: "skills", name: "Skills", createdAt: now, updatedAt: now, count: 1, model: "stub-model", draft: "", pinned: true,
        messages: [{ role: "user", content: "hello", at: now }] },
    ]));
  });
  await win.reload();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
  await win.evaluate(() => window.__hymnixDev.dismissOverlays());
  await win.waitForTimeout(1200);
  await win.evaluate((url) => window.__hymnixDev.seedRemote(true, url), stubUrl);

  // The catalog comes from the main process; prove the app can see the skill at all
  // before blaming the prompt.
  const listed = await win.evaluate(() => window.hymnix.skills.list());
  const typed = await win.evaluate(() => {
    const area = document.querySelector("textarea");
    if (!area) return false;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set;
    setter.call(area, "use the demo skill");
    area.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  });
  await win.waitForTimeout(300);
  const clicked = await win.evaluate(() => { const button = document.querySelector(".composer-send"); if (!button) return false; button.click(); return true; });
  await win.waitForTimeout(6000);

  const system = String(((bodies[0] || {}).messages || []).filter((row) => row && row.role === "system").map((row) => row.content).join("\n"));
  const answered = await win.evaluate(() => (document.body.innerText || "").includes("catalog-read"));

  const problems = [];
  const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };
  check("the skill is installed", Array.isArray(listed && listed.skills) && listed.skills.some((row) => row.id === "demo-skill"), JSON.stringify(listed && listed.skills));
  check("the message was typed", typed === true, String(typed));
  check("the send button was there", clicked === true, String(clicked));
  check("a request was sent", bodies.length >= 1, String(bodies.length));
  check("the system prompt carries the catalog", system.includes("<available_skills>"), system.slice(0, 200));
  check("the installed skill is listed by id", system.includes("demo-skill"), "");
  check("with its description", /demo-skill[^\n]*Summarises the demo task/.test(system), "");
  check("the body is not inlined", !system.includes("Full instructions go here"), "");
  check("and the model answered", answered, "");

  console.log("SKILLCAT " + JSON.stringify({
    ok: problems.length === 0,
    problems,
    installed: listed && listed.skills ? listed.skills.length : 0,
    catalogChars: system.length,
    tagged: system.includes("<available_skills>"),
    answered,
  }));
  if (problems.length) process.exitCode = 1;
} finally {
  try { await app?.close(); } catch { /* already gone */ }
  try { stub.close(); } catch { /* already closed */ }
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* held */ }
}
