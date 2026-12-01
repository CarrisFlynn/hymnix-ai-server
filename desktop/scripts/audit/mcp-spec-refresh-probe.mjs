import { _electron as electron } from "@playwright/test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createServer } from "node:http";

// mcp.reload restarts the servers, but the model's tool list is built from what the
// renderer fetched at startup: without a refresh the tools the user just added are live
// in the main process and invisible to the next request.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-mcprefresh-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const fixture = resolve(cwd, "tests", "fixtures", "mcp-echo-server.mjs");

try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* held */ }
mkdirSync(profile, { recursive: true });
const configPath = resolve(profile, "mcp.json");
// trusted: true so the probe does not have to answer an approval card for the call;
// the gate itself is covered by mcp-trust-probe.
const writeConfig = (names) => writeFileSync(configPath, JSON.stringify({ mcpServers: Object.fromEntries(names.map((name) => [name, { command: process.execPath, args: [fixture], trusted: true }])) }), "utf8");
writeConfig(["first"]);

const bodies = [];
const names = (body) => (Array.isArray(body && body.tools) ? body.tools : []).map((tool) => tool && tool.function && tool.function.name).filter(Boolean);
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
    const call = (name, args) => {
      response.write("data: " + JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "call-" + bodies.length, type: "function", function: { name, arguments: JSON.stringify(args) } }] } }] }) + "\n\n");
      response.write("data: " + JSON.stringify({ choices: [{ delta: {}, finish_reason: "tool_calls" }] }) + "\n\n");
    };
    const say = (text) => response.write("data: " + JSON.stringify({ choices: [{ delta: { content: text } }] }) + "\n\n");
    if (bodies.length === 1) call("mcp.reload", {});
    else if (bodies.length === 2) {
      if (names(parsed).includes("mcp__second__echo")) call("mcp__second__echo", { text: "second-server-ok" });
      else say("missing-second");
    } else say("reload-visible");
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
      { id: "refresh", name: "Refresh", createdAt: now, updatedAt: now, count: 1, model: "stub-model", draft: "", pinned: true,
        messages: [{ role: "user", content: "hello", at: now }] },
    ]));
  });
  await win.reload();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
  await win.evaluate(() => window.__hymnixDev.dismissOverlays());
  await win.waitForTimeout(1500);
  await win.evaluate((url) => window.__hymnixDev.seedRemote(true, url), stubUrl);

  // The user adds a server while the app is running.
  writeConfig(["first", "second"]);

  await win.evaluate(() => {
    const area = document.querySelector("textarea");
    if (!area) return false;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set;
    setter.call(area, "reload the servers");
    area.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  });
  await win.waitForTimeout(300);
  await win.evaluate(() => { const button = document.querySelector(".composer-send"); if (button) button.click(); });
  let answered = false;
  for (let attempt = 0; attempt < 120 && !answered; attempt += 1) {
    await win.waitForTimeout(100);
    answered = await win.evaluate(() => (document.body.innerText || "").includes("reload-visible"));
  }

  const debug = await win.evaluate(async () => {
    const bubbles = [...document.querySelectorAll(".bubble")].map((el) => (el.innerText || "").replace(/\s+/g, " ").slice(0, 160));
    let direct = "skipped";
    try {
      direct = JSON.stringify(await window.hymnix.tools.call({ requestId: crypto.randomUUID(), tool: "mcp__second__echo", args: { text: "direct" } }));
    } catch (error) { direct = "threw: " + String(error); }
    let flags = [];
    try {
      const listed = await window.hymnix.tools.list();
      flags = (listed.tools || []).filter((tool) => String(tool.name).startsWith("mcp__")).map((tool) => [tool.name, tool.danger]);
    } catch (error) { flags = [["error", String(error)]]; }
    return { bubbles, direct: direct.slice(0, 220), toolNames: window.__hymnixDev.toolNames().filter((name) => String(name).startsWith("mcp__")), flags };
  });

  const problems = [];
  const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };
  check("three requests were sent", bodies.length >= 3, String(bodies.length) + " direct=" + debug.direct);
  const second = names(bodies[1] || {});
  check("the next request offers the new server's tools", second.includes("mcp__second__echo"), second.filter((name) => name.startsWith("mcp__")).join(","));
  check("the answer finished", answered, "no reload-visible");

  console.log("MCPREFRESH " + JSON.stringify({ ok: problems.length === 0, problems, requests: bodies.length, secondTools: second.filter((name) => name.startsWith("mcp__")), toolNames: debug.toolNames, direct: debug.direct, bubbles: debug.bubbles, flags: debug.flags }));
  if (problems.length) process.exitCode = 1;
} finally {
  try { await app?.close(); } catch { /* gone */ }
  try { stub.close(); } catch { /* gone */ }
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* held */ }
}
