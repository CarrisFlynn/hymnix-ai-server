import { _electron as electron } from "@playwright/test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

// When an MCP server fails to start, only a boot log knew: the user saw tools missing
// with no reason. /mcp prints the live picture — servers, their tools, and the errors.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-mcpstatus-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const fixture = resolve(cwd, "tests", "fixtures", "mcp-echo-server.mjs");

try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* held */ }
mkdirSync(profile, { recursive: true });
writeFileSync(resolve(profile, "mcp.json"), JSON.stringify({ mcpServers: {
  first: { command: process.execPath, args: [fixture], trusted: true },
  ghost: { command: resolve(profile, "no-such-binary.exe") },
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
      { id: "mcp", name: "MCP", createdAt: now, updatedAt: now, count: 1, model: "stub-model", draft: "", pinned: true,
        messages: [{ role: "user", content: "hello", at: now }] },
    ]));
  });
  await win.reload();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
  await win.evaluate(() => window.__hymnixDev.dismissOverlays());
  await win.waitForTimeout(2000);

  await win.evaluate(() => {
    const area = document.querySelector("textarea");
    if (!area) return false;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set;
    setter.call(area, "/mcp");
    area.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  });
  await win.waitForTimeout(300);
  const clicked = await win.evaluate(() => { const button = document.querySelector(".composer-send"); if (!button) return false; button.click(); return true; });

  let report = "";
  for (let attempt = 0; attempt < 60 && !report; attempt += 1) {
    await win.waitForTimeout(100);
    report = await win.evaluate(() => {
      const bubbles = [...document.querySelectorAll(".bubble")];
      const last = bubbles[bubbles.length - 1];
      const text = last ? String(last.innerText || "") : "";
      return text.includes("MCP:") ? text : "";
    });
  }

  const debug = await win.evaluate(async () => {
    const bubbles = [...document.querySelectorAll(".bubble")].map((el) => (el.innerText || "").replace(/[ \t]+/g, " ").slice(0, 160));
    let status = "no api";
    try { status = JSON.stringify(await window.hymnix.mcp.status()); } catch (error) { status = "threw: " + String(error); }
    const toast = document.querySelector(".toast") ? String(document.querySelector(".toast").innerText) : "";
    const area = document.querySelector("textarea");
    const button = document.querySelector(".composer-send");
    return { bubbles, status: status.slice(0, 120), toast, draft: area ? area.value : "no textarea", button: button ? { disabled: button.disabled } : null };
  });
  const problems = [];
  const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };
  check("the report appeared", report.length > 0, "no MCP: bubble");
  check("it counts the live server", /MCP: 1 server, 3 tools/.test(report), report.slice(0, 120).replace(/\n/g, " / "));
  check("it names the server and its tools", /first: 3 tools/.test(report), report.slice(0, 200).replace(/\n/g, " / "));
  check("it reports the failed one", /ghost/.test(report), report.slice(0, 240).replace(/\n/g, " / "));

  console.log("MCPSTATUS " + JSON.stringify({ ok: problems.length === 0, problems, report: report.replace(/\s+/g, " ").slice(0, 180), clicked, debug }));
  if (problems.length) process.exitCode = 1;
} finally {
  try { await app?.close(); } catch { /* gone */ }
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* held */ }
}
