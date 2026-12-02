import { _electron as electron } from "@playwright/test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

// A process can be alive and wedged: the pipe is open, nothing is answered. /mcp used
// to call that "alive". A ping with a deadline tells the difference.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-mcpping-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const fixture = resolve(cwd, "tests", "fixtures", "mcp-echo-server.mjs");

try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* held */ }
mkdirSync(profile, { recursive: true });
writeFileSync(resolve(profile, "mcp.json"), JSON.stringify({ mcpServers: {
  steady: { command: process.execPath, args: [fixture], trusted: true },
  wedge: { command: process.execPath, args: [fixture], trusted: true },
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
      { id: "mcp-ping", name: "Ping", createdAt: now, updatedAt: now, count: 1, model: "stub-model", draft: "", pinned: true,
        messages: [{ role: "user", content: "hello", at: now }] },
    ]));
  });
  await win.reload();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
  await win.evaluate(() => window.__hymnixDev.dismissOverlays());
  await win.waitForTimeout(2000);

  const before = await win.evaluate(async () => JSON.stringify(await window.hymnix.mcp.status()));

  const wedged = await win.evaluate(async () => {
    try { return JSON.stringify(await window.hymnix.tools.call({ requestId: crypto.randomUUID(), tool: "mcp__wedge__hang", args: {} })).slice(0, 120); }
    catch (error) { return "threw: " + String(error); }
  });
  await win.waitForTimeout(600);
  const after = await win.evaluate(async () => JSON.stringify(await window.hymnix.mcp.status()));

  await win.evaluate(() => {
    const area = document.querySelector("textarea");
    if (!area) return false;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set;
    setter.call(area, "/mcp");
    area.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  });
  await win.waitForTimeout(300);
  await win.evaluate(() => { const button = document.querySelector(".composer-send"); if (button) button.click(); });
  let report = "";
  for (let attempt = 0; attempt < 60 && !report; attempt += 1) {
    await win.waitForTimeout(150);
    report = await win.evaluate(() => {
      const bubbles = [...document.querySelectorAll(".bubble")];
      const last = bubbles[bubbles.length - 1];
      const text = last ? String(last.innerText || "") : "";
      return text.includes("MCP:") ? text : "";
    });
  }

  const parsed = (() => { try { return JSON.parse(after); } catch { return null; } })();
  const wedge = parsed && parsed.servers ? parsed.servers.find((row) => row.id === "wedge") : null;
  const steady = parsed && parsed.servers ? parsed.servers.find((row) => row.id === "steady") : null;

  const problems = [];
  const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };
  check("both servers started", /steady/.test(before) && /wedge/.test(before), before.slice(0, 160));
  check("the hang tool answered", /hanging/.test(wedged), wedged);
  check("the wedged server is still alive", Boolean(wedge) && wedge.alive === true, JSON.stringify(wedge));
  check("but it is not responding", Boolean(wedge) && wedge.responsive === false, JSON.stringify(wedge));
  check("the other one is fine", Boolean(steady) && steady.alive === true && steady.responsive === true, JSON.stringify(steady));
  check("the report says so", /wedge \(not responding\)/.test(report), report.replace(/\s+/g, " ").slice(0, 200));
  check("and does not accuse the healthy one", !/steady \(not responding\)/.test(report) && !/steady \(exited\)/.test(report), report.replace(/\s+/g, " ").slice(0, 200));

  console.log("MCPPING " + JSON.stringify({ ok: problems.length === 0, problems, wedge, steady, report: report.replace(/\s+/g, " ").slice(0, 200) }));
  if (problems.length) process.exitCode = 1;
} finally {
  try { await app?.close(); } catch { /* gone */ }
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* held */ }
}
