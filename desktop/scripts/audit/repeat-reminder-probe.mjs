import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { rmSync } from "node:fs";
import { createServer } from "node:http";

// A model that keeps calling the same tool with the same arguments is stuck, and the
// third attempt cannot behave differently from the second. DSH nudges it with an
// advisory reminder after 3, 5 and 8 identical repeats (dsh-repeat-tool-reminder); it
// never blocks the call. This probe drives the real tool loop with a stub that asks for
// the same call four times and checks what the model actually received on request four.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-repeat-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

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
    if (bodies.length <= 4) {
      response.write("data: " + JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "call-" + bodies.length, type: "function", function: { name: "time.now", arguments: "{}" } }] } }] }) + "\n\n");
      response.write("data: " + JSON.stringify({ choices: [{ delta: {}, finish_reason: "tool_calls" }] }) + "\n\n");
    } else {
      response.write("data: " + JSON.stringify({ choices: [{ delta: { content: "loop-broken" } }] }) + "\n\n");
    }
    response.write("data: [DONE]\n\n");
    response.end();
  });
});
await new Promise((done) => stub.listen(0, "127.0.0.1", done));
const stubUrl = "http://127.0.0.1:" + stub.address().port;

try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* still held */ }
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
  await win.evaluate(() => {
    localStorage.setItem("hymnix.welcome", "1");
    localStorage.setItem("hymnix.whatsNew", "9.9.9");
    localStorage.setItem("hymnix.lang", "en");
    // Code mode is where tools are advertised at all.
    localStorage.setItem("hymnix.surface", "orbit");
  });
  await win.evaluate(() => {
    const now = new Date(1_700_000_000_000).toISOString();
    localStorage.setItem("hymnix.chat.sessions.v2", JSON.stringify([
      { id: "loop", name: "Loop guard", createdAt: now, updatedAt: now, count: 1, model: "stub-model", draft: "", pinned: true,
        messages: [{ role: "user", content: "hello", at: now }] },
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
    setter.call(area, "keep asking");
    area.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  });
  await win.waitForTimeout(300);
  const sent = await win.evaluate(() => {
    const button = document.querySelector(".composer-send");
    if (!button) return false;
    button.click();
    return true;
  });
  await win.waitForTimeout(9000);

  const view = await win.evaluate(() => {
    const bubbles = [...document.querySelectorAll(".bubble")];
    const stored = localStorage.getItem("hymnix.chat.sessions.v2") || "";
    return {
      text: bubbles.map((el) => (el.innerText || "").replace(/\s+/g, " ")).join(" | ").slice(-300),
      answered: (document.body.innerText || "").includes("loop-broken"),
      storedHasReminder: stored.includes("identical arguments"),
    };
  });

  const reminderOf = (body) => {
    const messages = Array.isArray(body && body.messages) ? body.messages : [];
    return messages.filter((row) => row && row.role === "user" && typeof row.content === "string" && row.content.includes("identical arguments"));
  };
  const reminderIndex = (body) => {
    const messages = Array.isArray(body && body.messages) ? body.messages : [];
    return messages.findIndex((row) => row && row.role === "user" && typeof row.content === "string" && row.content.includes("identical arguments"));
  };
  const lastToolIndex = (body) => {
    const messages = Array.isArray(body && body.messages) ? body.messages : [];
    let index = -1;
    messages.forEach((row, position) => { if (row && row.role === "tool") index = position; });
    return index;
  };
  const toolRows = (body) => (Array.isArray(body && body.messages) ? body.messages : []).filter((row) => row && row.role === "tool").length;

  const problems = [];
  const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };
  check("four identical calls were sent", bodies.length >= 5, String(bodies.length));
  check("tools advertised", Array.isArray(bodies[0] && bodies[0].tools) && bodies[0].tools.length > 0, String(bodies[0] && bodies[0].tools && bodies[0].tools.length));
  check("no reminder before the third repeat", bodies.slice(0, 3).every((body) => reminderOf(body).length === 0));
  check("reminder on the fourth request", reminderOf(bodies[3]).length === 1, String(reminderOf(bodies[3]).length));
  check("reminder counts the repeats", /has now run 3 times/.test(String((reminderOf(bodies[3])[0] || {}).content || "")));
  check("reminder names the tool", /time\.now/.test(String((reminderOf(bodies[3])[0] || {}).content || "")));
  check("the call still ran", toolRows(bodies[3]) >= 3, String(toolRows(bodies[3])));
  check("reminder comes after every tool result", reminderIndex(bodies[3]) > lastToolIndex(bodies[3]), reminderIndex(bodies[3]) + " vs " + lastToolIndex(bodies[3]));
  check("turn finished normally", view.answered === true);
  check("reminder was never saved", view.storedHasReminder === false);

  console.log("REPEAT " + JSON.stringify({
    ok: problems.length === 0,
    problems,
    typed,
    sent,
    requests: bodies.length,
    reminderRequests: bodies.map((body) => reminderOf(body).length),
    answered: view.answered,
    storedHasReminder: view.storedHasReminder,
  }));
  if (problems.length) process.exitCode = 1;
} finally {
  await app.close();
  stub.close();
}
