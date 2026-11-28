import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { rmSync } from "node:fs";

// Behaviour probe for terminal reconnect: one real PowerShell session is started,
// the pane is unmounted by leaving the page (a command keeps printing while it is
// gone), and the pane that comes back must show the same screen, print what it
// missed, and still be the same live process. A relaunch then proves a stale id is
// dropped instead of promising a process that no longer exists.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-pty-reattach" + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const SESSION_KEY = "hymnix.pty.session.v1";

const bufferText = (win) => win.evaluate(() => {
  const term = window.__ptyTerm;
  if (!term) return "";
  const buffer = term.buffer.active;
  const lines = [];
  for (let i = 0; i < buffer.length; i += 1) {
    const line = buffer.getLine(i);
    if (line) lines.push(line.translateToString(true));
  }
  return lines.join("\n");
});

const state = (win) => win.evaluate((key) => ({
  running: document.querySelector(".pty-bar .term-btn")?.textContent?.trim() || "",
  profile: document.querySelector(".pty-bar select")?.value || "",
  stored: (() => { try { return JSON.parse(localStorage.getItem(key) || "null"); } catch { return "unreadable"; } })(),
}), SESSION_KEY);

async function boot() {
  const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
  await win.evaluate(() => window.__hymnixDev.dismissOverlays());
  await win.setViewportSize({ width: 1440, height: 900 });
  return { app, win };
}

async function openTerminal(win) {
  await win.evaluate(() => window.__hymnixDev.navigate("Terminal"));
  await win.waitForTimeout(600);
  if (!(await win.evaluate(() => Boolean(document.querySelector(".pty-bar"))))) {
    await win.evaluate(() => { const b = [...document.querySelectorAll(".term-mode-switch button")].find((x) => /TERMINAL/i.test(x.textContent || "")); b?.click(); });
    await win.waitForTimeout(500);
  }
}

async function typeLine(win, text) {
  await win.evaluate(() => document.querySelector(".pty-screen .xterm")?.click());
  await win.keyboard.type(text);
  await win.keyboard.press("Enter");
}

try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* still held */ }

// ---- run 1: start a shell, write, leave while it is still printing ------------
let sessionId = "";
{
  const { app, win } = await boot();
  await win.evaluate(() => { localStorage.setItem("hymnix.welcome", "1"); localStorage.setItem("hymnix.whatsNew", "1.5.0"); localStorage.setItem("hymnix.lang", "en"); });
  await win.reload();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
  await win.evaluate(() => window.__hymnixDev.dismissOverlays());
  await openTerminal(win);
  await win.evaluate(() => document.querySelector(".pty-bar .term-btn")?.click());
  await win.waitForTimeout(4000);

  await typeLine(win, "echo first-token");
  await win.waitForTimeout(1800);
  const first = await bufferText(win);
  const started = await state(win);
  sessionId = (started.stored && started.stored.id) || "";
  console.log("START " + JSON.stringify({ running: started.running, profile: started.profile, id: sessionId, firstToken: first.includes("first-token") }));

  // This keeps running after the pane is gone, so the journal is what proves it.
  await typeLine(win, "Start-Sleep -Seconds 3; echo while-away");
  await win.waitForTimeout(400);
  await win.evaluate(() => window.__hymnixDev.navigate("Chat"));
  await win.waitForTimeout(6000);
  const away = await state(win);
  console.log("AWAY " + JSON.stringify({ onPage: await win.evaluate(() => Boolean(document.querySelector(".pty-bar"))), storedId: away.stored && away.stored.id }));

  await openTerminal(win);
  await win.waitForTimeout(3500);
  const back = await bufferText(win);
  const resumed = await state(win);
  console.log("REATTACH " + JSON.stringify({
    running: resumed.running,
    sameId: resumed.stored && resumed.stored.id === sessionId,
    keepsFirst: back.includes("first-token"),
    sawWhileAway: back.includes("while-away"),
  }));

  await typeLine(win, "echo second-token");
  await win.waitForTimeout(1800);
  const after = await bufferText(win);
  console.log("LIVE " + JSON.stringify({ secondToken: after.includes("second-token"), sameId: (await state(win)).stored?.id === sessionId }));

  // COMMAND and back is the other way the pane unmounts.
  await win.evaluate(() => { const b = [...document.querySelectorAll(".term-mode-switch button")].find((x) => /COMMAND/i.test(x.textContent || "")); b?.click(); });
  await win.waitForTimeout(800);
  await win.evaluate(() => { const b = [...document.querySelectorAll(".term-mode-switch button")].find((x) => /TERMINAL/i.test(x.textContent || "")); b?.click(); });
  await win.waitForTimeout(2500);
  const mode = await bufferText(win);
  console.log("MODE " + JSON.stringify({ running: (await state(win)).running, keepsScreen: mode.includes("second-token"), sameId: (await state(win)).stored?.id === sessionId }));
  await win.screenshot({ path: resolve(process.env.TEMP || cwd, "hymnix-pty-reattach.png") });
  await app.close();
}

// ---- run 2: the process is gone with the app, so the id must not be reused ----
{
  const { app, win } = await boot();
  await openTerminal(win);
  await win.waitForTimeout(1500);
  const fresh = await state(win);
  const text = await bufferText(win);
  console.log("RELAUNCH " + JSON.stringify({ running: fresh.running, storedCleared: fresh.stored === null, screenEmpty: !text.includes("second-token") }));
  await app.close();
}
