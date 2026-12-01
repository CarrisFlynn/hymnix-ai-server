import { _electron as electron } from "@playwright/test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createServer } from "node:http";

// A repository's conventions belong in the model's context, not in its guesses. DSH reads
// the AGENTS.md/CLAUDE.md chain for the first request (dsh-agent-instructions), renders a
// duplicate once, and bounds it. This probe runs the real app with a workspace that has
// those files and checks what the system message actually carried.

const appDir = resolve(process.cwd());
const workspace = mkdtempSync(join(tmpdir(), "hymnix-instr-ws-"));
const profile = mkdtempSync(join(tmpdir(), "hymnix-instr-profile-"));
writeFileSync(join(workspace, "AGENTS.md"), "Build with pnpm. Run pnpm check before committing.\n", "utf8");
writeFileSync(join(workspace, "AGENTS.local.md"), "Use the local database on port 5544.\n", "utf8");
writeFileSync(join(workspace, "CLAUDE.md"), "Build with pnpm. Run pnpm check before committing.\n", "utf8");

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const bodies = [];
const stub = createServer((request, response) => {
  if (request.url !== "/v1/chat/completions") { response.writeHead(404); response.end("{}"); return; }
  let body = "";
  request.on("data", (chunk) => { body += chunk; });
  request.on("end", () => {
    try { bodies.push(JSON.parse(body)); } catch { bodies.push({ broken: body.slice(0, 200) }); }
    response.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
    response.write("data: " + JSON.stringify({ choices: [{ delta: { role: "assistant" } }] }) + "\n\n");
    response.write("data: " + JSON.stringify({ choices: [{ delta: { content: "instr-ok" } }] }) + "\n\n");
    response.write("data: [DONE]\n\n");
    response.end();
  });
});
await new Promise((done) => stub.listen(0, "127.0.0.1", done));
const stubUrl = "http://127.0.0.1:" + stub.address().port;

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const app = await electron.launch({ args: ["--user-data-dir=" + profile, appDir], cwd: workspace, env });
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
  await win.evaluate(() => {
    localStorage.setItem("hymnix.welcome", "1");
    localStorage.setItem("hymnix.whatsNew", "9.9.9");
    localStorage.setItem("hymnix.lang", "en");
    const now = new Date(1_700_000_000_000).toISOString();
    localStorage.setItem("hymnix.chat.sessions.v2", JSON.stringify([
      { id: "instr", name: "Instructions", createdAt: now, updatedAt: now, count: 0, model: "stub-model", draft: "", pinned: true, messages: [] },
    ]));
  });
  await win.reload();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
  await win.evaluate(() => window.__hymnixDev.dismissOverlays());
  await win.waitForTimeout(1500);
  await win.evaluate((url) => window.__hymnixDev.seedRemote(true, url), stubUrl);

  const typed = await win.evaluate(() => {
    const area = document.querySelector("textarea");
    if (!area) return false;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set;
    setter.call(area, "what are the rules here");
    area.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  });
  await win.waitForTimeout(250);
  const sent = await win.evaluate(() => {
    const button = document.querySelector(".composer-send");
    if (!button || button.disabled) return false;
    button.click();
    return true;
  });
  await win.waitForTimeout(3500);

  const view = await win.evaluate(() => ({
    answered: (document.body.innerText || "").includes("instr-ok"),
    stored: localStorage.getItem("hymnix.chat.sessions.v2") || "",
  }));

  const system = String((((bodies[0] || {}).messages || [])[0] || {}).content || "");
  check("a request was made", bodies.length >= 1, String(bodies.length));
  check("composer took the message", typed === true && sent === true);
  check("the block reached the system prompt", system.includes("Project instructions from this workspace:"), system.slice(0, 120));
  check("the base file is quoted", system.includes("--- AGENTS.md ---") && system.includes("Build with pnpm. Run pnpm check before committing."));
  check("the local overlay is quoted", system.includes("--- AGENTS.local.md ---") && system.includes("Use the local database on port 5544."));
  check("the duplicate is named, not repeated", system.includes("Not shown") && system.includes("CLAUDE.md"), system.slice(-200));
  check("the duplicate body appears once", (system.split("Run pnpm check before committing.").length - 1) === 1, String(system.split("Run pnpm check before committing.").length - 1));
  check("the block does not outrank the user", system.includes("The user's request still wins when the two disagree."));
  check("the turn still answered", view.answered === true);
  check("instructions are not saved into the conversation", !view.stored.includes("Project instructions from this workspace"));

  console.log("PROJECTINSTR " + JSON.stringify({
    ok: problems.length === 0,
    problems,
    systemChars: system.length,
    hasBlock: system.includes("Project instructions from this workspace:"),
    answered: view.answered,
  }));
  if (problems.length) process.exitCode = 1;
} finally {
  await app.close();
  stub.close();
  rmSync(workspace, { recursive: true, force: true });
  rmSync(profile, { recursive: true, force: true });
}
