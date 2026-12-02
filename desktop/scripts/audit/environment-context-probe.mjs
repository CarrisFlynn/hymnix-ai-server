import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { rmSync } from "node:fs";
import { createServer } from "node:http";

// The prompt says which machine the tools run on. Without the root, a model invents
// absolute paths and every invented one fails as out_of_scope.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-env-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const bodies = [];
const stub = createServer((request, response) => {
  if (request.url !== "/v1/chat/completions") { response.writeHead(404); response.end("{}"); return; }
  let body = "";
  request.on("data", (chunk) => { body += chunk; });
  request.on("end", () => {
    bodies.push(body);
    response.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
    response.write("data: " + JSON.stringify({ choices: [{ delta: { role: "assistant" } }] }) + "\n\n");
    response.write("data: " + JSON.stringify({ choices: [{ delta: { content: "env-ok" } }] }) + "\n\n");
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
      { id: "env", name: "Env", createdAt: now, updatedAt: now, count: 1, model: "stub-model", draft: "", pinned: true,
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
    setter.call(area, "where am I");
    area.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  });
  await win.waitForTimeout(250);
  await win.evaluate(() => { const button = document.querySelector(".composer-send"); if (button) button.click(); });
  let answered = false;
  for (let attempt = 0; attempt < 80 && !answered; attempt += 1) {
    await win.waitForTimeout(100);
    answered = await win.evaluate(() => (document.body.innerText || "").includes("env-ok"));
  }

  const system = (() => {
    try {
      const first = JSON.parse(bodies[0]);
      const rows = Array.isArray(first.messages) ? first.messages : [];
      const row = rows.find((item) => item && item.role === "system");
      return row ? String(row.content || "") : "";
    } catch { return ""; }
  })();

  const problems = [];
  const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };
  check("the turn ran", answered, "no env-ok");
  check("the prompt carries an environment line", /Environment: /.test(system), system.slice(0, 120));
  check("it names the platform", /Environment: Windows/.test(system), system.slice(0, 120));
  check("it names the workspace root", /workspace [A-Za-z]:[\\/]/.test(system), (system.match(/workspace [^.]*/) || [""])[0].slice(0, 120));

  console.log("ENVCONTEXT " + JSON.stringify({ ok: problems.length === 0, problems, line: (system.match(/Environment: [^.]*/) || [""])[0].slice(0, 160) }));
  if (problems.length) process.exitCode = 1;
} finally {
  try { await app?.close(); } catch { /* gone */ }
  try { stub.close(); } catch { /* gone */ }
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* held */ }
}
