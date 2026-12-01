import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { rmSync } from "node:fs";
import { createServer } from "node:http";

// A model has no clock, so it guesses the date — and the guess lands in changelogs and
// dated filenames. DSH samples the time before preparing each turn (dsh-time-context);
// this probe checks the system message really carries that line, that it names a zone,
// and that it is not written into the saved conversation.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-time-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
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
    response.write("data: " + JSON.stringify({ choices: [{ delta: { content: "time-ok" } }] }) + "\n\n");
    response.write("data: [DONE]\n\n");
    response.end();
  });
});
await new Promise((done) => stub.listen(0, "127.0.0.1", done));
const stubUrl = "http://127.0.0.1:" + stub.address().port;

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* still held */ }
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
  await win.evaluate(() => {
    localStorage.setItem("hymnix.welcome", "1");
    localStorage.setItem("hymnix.whatsNew", "9.9.9");
    localStorage.setItem("hymnix.lang", "en");
    const now = new Date(1_700_000_000_000).toISOString();
    localStorage.setItem("hymnix.chat.sessions.v2", JSON.stringify([
      { id: "clock", name: "Clock", createdAt: now, updatedAt: now, count: 0, model: "stub-model", draft: "", pinned: true, messages: [] },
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
    setter.call(area, "what is today");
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

  const view = await win.evaluate(() => {
    const stored = localStorage.getItem("hymnix.chat.sessions.v2") || "";
    return {
      answered: (document.body.innerText || "").includes("time-ok"),
      storedHasTime: stored.includes("Time sampled at the start of this turn"),
    };
  });

  const system = String((((bodies[0] || {}).messages || [])[0] || {}).content || "");
  const line = (system.match(/Time sampled at the start of this turn: [^\n]+/g) || []);
  const day = (line[0] || "").match(/(\d{4}-\d{2}-\d{2})T/);
  const localDay = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  check("a request was made", bodies.length >= 1, String(bodies.length));
  check("composer took the message", typed === true && sent === true);
  check("the system message carries the time", line.length === 1, String(line.length));
  check("it names a zone", /\(([A-Za-z]+\/[A-Za-z_+-]+|UTC)\)/.test(line[0] || ""), String(line[0] || "").slice(0, 100));
  check("it is today", Boolean(day) && day[1] === localDay, String(day && day[1]) + " vs " + localDay);
  check("it carries an offset", /T\d{2}:\d{2}:\d{2}(\+\d{2}:\d{2}|Z)/.test(line[0] || ""), String(line[0] || "").slice(0, 100));
  check("the turn still answered", view.answered === true);
  check("the line is not saved into the conversation", view.storedHasTime === false);

  console.log("TIMECONTEXT " + JSON.stringify({
    ok: problems.length === 0,
    problems,
    line: line[0] || "",
    answered: view.answered,
    storedHasTime: view.storedHasTime,
  }));
  if (problems.length) process.exitCode = 1;
} finally {
  await app.close();
  stub.close();
}
