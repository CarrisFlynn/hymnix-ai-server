import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { rmSync } from "node:fs";

// Behaviour probe for coming back after a crash: two conversations are seeded, the
// app is told the second one was open, and that one's last reply is an empty bubble
// the app never finished. Reopening must land on that conversation and say the reply
// was cut off instead of showing a blank answer.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-resume" + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const LAST = "hymnix.session.last.v1";
try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* still held */ }

const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
const win = await app.firstWindow();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
await win.evaluate(() => { localStorage.setItem("hymnix.welcome", "1"); localStorage.setItem("hymnix.whatsNew", "9.9.9"); localStorage.setItem("hymnix.lang", "en"); });
await win.evaluate((key) => {
  const now = new Date(1_700_000_000_000).toISOString();
  localStorage.setItem("hymnix.chat.sessions.v2", JSON.stringify([
    { id: "older", name: "Older conversation", createdAt: now, updatedAt: now, count: 2, model: "", draft: "", pinned: false,
      messages: [{ role: "user", content: "the older ask", at: now }, { role: "assistant", content: "an older answer", at: now }] },
    { id: "crashed", name: "Crashed conversation", createdAt: now, updatedAt: now, count: 2, model: "", draft: "", pinned: false,
      messages: [{ role: "user", content: "the unfinished ask", at: now }, { role: "assistant", content: "", at: now }] },
  ]));
  localStorage.setItem(key, "crashed");
}, LAST);
await win.reload();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
await win.evaluate(() => window.__hymnixDev.dismissOverlays());
await win.waitForTimeout(1800);

const view = await win.evaluate(() => {
  const sessions = JSON.parse(localStorage.getItem("hymnix.chat.sessions.v2") || "[]");
  const crashed = sessions.find((row) => row.id === "crashed");
  const stopBanner = document.querySelector(".bubble-stopped");
  return {
    activeRow: (document.querySelector(".side-session.active .side-session-title")?.textContent || "").trim(),
    showsUnfinished: (document.body.innerText || "").includes("the unfinished ask"),
    stopBanner: stopBanner ? stopBanner.innerText.replace(/\s+/g, " ").slice(0, 80) : "",
    storedStopped: Boolean(crashed && crashed.messages[1] && crashed.messages[1].stopped),
    remembered: localStorage.getItem("hymnix.session.last.v1"),
  };
});
console.log("RESUME " + JSON.stringify(view));

// The conversation that did finish must not be marked.
await win.evaluate(() => { const row = [...document.querySelectorAll(".side-session")].find((el) => (el.textContent || "").includes("Older conversation")); row?.click(); });
await win.waitForTimeout(900);
const older = await win.evaluate(() => ({
  activeRow: (document.querySelector(".side-session.active .side-session-title")?.textContent || "").trim(),
  stopBanner: Boolean(document.querySelector(".bubble-stopped")),
  remembered: localStorage.getItem("hymnix.session.last.v1"),
}));
console.log("OTHER " + JSON.stringify(older));

await app.close();
