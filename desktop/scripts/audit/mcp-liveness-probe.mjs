import { _electron as electron } from "@playwright/test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

// /mcp used to describe the servers as they were at connect time: one that died mid
// session still read as live. The status now carries liveness, so the report can say
// which server stopped and which tools went with it.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-mcplive-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const fixture = resolve(cwd, "tests", "fixtures", "mcp-echo-server.mjs");

try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* held */ }
mkdirSync(profile, { recursive: true });
writeFileSync(resolve(profile, "mcp.json"), JSON.stringify({ mcpServers: {
  steady: { command: process.execPath, args: [fixture], trusted: true },
  mortal: { command: process.execPath, args: [fixture], trusted: true },
} }), "utf8");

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
      { id: "mcp-live", name: "MCP live", createdAt: now, updatedAt: now, count: 1, model: "stub-model", draft: "", pinned: true,
        messages: [{ role: "user", content: "hello", at: now }] },
    ]));
  });
  await win.reload();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
  await win.evaluate(() => window.__hymnixDev.dismissOverlays());
  await win.waitForTimeout(2000);

  const before = await win.evaluate(async () => JSON.stringify(await window.hymnix.mcp.status()));

  // Kill one server through its own tool.
  const killed = await win.evaluate(async () => {
    try {
      const answer = await window.hymnix.tools.call({ requestId: crypto.randomUUID(), tool: "mcp__mortal__die", args: {} });
      return JSON.stringify(answer).slice(0, 120);
    } catch (error) { return "threw: " + String(error); }
  });
  await win.waitForTimeout(1200);

  const runSlash = async (text) => {
    await win.evaluate((value) => {
      const area = document.querySelector("textarea");
      if (!area) return false;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set;
      setter.call(area, value);
      area.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    }, text);
    await win.waitForTimeout(250);
    await win.evaluate(() => { const button = document.querySelector(".composer-send"); if (button) button.click(); });
  };
  let report = "";
  for (let attempt = 0; attempt < 3 && !report; attempt += 1) {
    await runSlash("/mcp");
    for (let wait = 0; wait < 40 && !report; wait += 1) {
      await win.waitForTimeout(100);
      report = await win.evaluate(() => {
        const bubbles = [...document.querySelectorAll(".bubble")];
        const last = bubbles[bubbles.length - 1];
        const text = last ? String(last.innerText || "") : "";
        return text.includes("MCP:") ? text : "";
      });
    }
  }

  const problems = [];
  const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };
  check("both servers started", /steady/.test(before) && /mortal/.test(before), before.slice(0, 200));
  check("the tool answered before dying", /dying/.test(killed), killed);
  check("the report appeared", report.length > 0, "no MCP: bubble");
  check("it marks the dead server", /mortal \(exited\)/.test(report), report.replace(/\s+/g, " ").slice(0, 200));
  check("and leaves the live one alone", /steady: 4 tools/.test(report) && !/steady \(exited\)/.test(report), report.replace(/\s+/g, " ").slice(0, 200));

  console.log("MCPLIVE " + JSON.stringify({ ok: problems.length === 0, problems, killed, report: report.replace(/\s+/g, " ").slice(0, 200) }));
  if (problems.length) process.exitCode = 1;
} finally {
  try { await app?.close(); } catch { /* gone */ }
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* held */ }
}
