import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { rmSync } from "node:fs";

// Behaviour probe for plan persistence: one real app run seeds a plan through the
// tool loop, the app is closed, and a second run on the same profile must show the
// same steps. Then a new chat must start empty and the old chat must bring the plan
// back. Everything is read from the rendered DOM, not from source text.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-plan-persist" + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const SESSION_ID = "probe-plan-session";
const SESSION_NAME = "Probe conversation";

async function boot() {
  const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
  await win.evaluate(() => window.__hymnixDev.dismissOverlays());
  return { app, win };
}

const readPlan = (win) => win.evaluate(() => ({
  count: document.querySelector(".plan-count")?.textContent?.trim() || "",
  rows: [...document.querySelectorAll(".plan-step")].map((el) => ({
    status: el.getAttribute("data-status"),
    text: el.querySelector(".plan-text")?.textContent?.trim() || "",
  })),
  store: (() => {
    try { return JSON.parse(localStorage.getItem("hymnix.plan.v1") || "null"); } catch { return "unreadable"; }
  })(),
  sessions: (() => {
    try { return (JSON.parse(localStorage.getItem("hymnix.chat.sessions.v2") || "[]") || []).map((item) => item.id); } catch { return []; }
  })(),
}));

try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* still held */ }

// ---- run 1: one saved conversation, a plan published through the tool loop -----
{
  const { app, win } = await boot();
  await win.evaluate(({ id, name }) => {
    const now = new Date().toISOString();
    localStorage.setItem("hymnix.chat.sessions.v2", JSON.stringify([
      { id, name, createdAt: now, updatedAt: now, count: 1, model: "", draft: "", pinned: false,
        messages: [{ role: "user", content: "prove the plan survives a restart", at: now }] },
    ]));
  }, { id: SESSION_ID, name: SESSION_NAME });
  await win.reload();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
  await win.evaluate(() => window.__hymnixDev.dismissOverlays());
  const toolResult = await win.evaluate(() => window.__hymnixDev.runTool("todo_write", {
    todos: [
      { content: "read the handoff", status: "completed" },
      { content: "route the plan through storage", status: "in_progress" },
      { content: "prove the restart keeps it", status: "pending" },
    ],
  }));
  await win.evaluate(() => window.__hymnixDev.setChatTab("plan"));
  await win.waitForTimeout(600);
  console.log("TOOL " + String(toolResult).slice(0, 120));
  console.log("FIRST " + JSON.stringify(await readPlan(win)));
  await app.close();
}

// ---- run 2: same profile, nothing seeded --------------------------------------
{
  const { app, win } = await boot();
  await win.evaluate(() => window.__hymnixDev.setChatTab("plan"));
  await win.waitForTimeout(600);
  console.log("RESTART " + JSON.stringify(await readPlan(win)));

  // A new chat must not inherit the plan.
  await win.evaluate(() => { const label = document.querySelector(".side-new-label"); label?.closest("button")?.click() ?? label?.click(); });
  await win.waitForTimeout(600);
  await win.evaluate(() => window.__hymnixDev.setChatTab("plan"));
  await win.waitForTimeout(300);
  console.log("NEWCHAT " + JSON.stringify(await readPlan(win)));

  // Reopening the saved conversation must bring its plan back.
  await win.evaluate((name) => {
    const row = [...document.querySelectorAll(".side-session")].find((el) => (el.textContent || "").includes(name));
    row?.click();
  }, SESSION_NAME);
  await win.waitForTimeout(600);
  await win.evaluate(() => window.__hymnixDev.setChatTab("plan"));
  await win.waitForTimeout(300);
  console.log("REOPEN " + JSON.stringify(await readPlan(win)));

  await win.screenshot({ path: resolve(process.env.TEMP || cwd, "hymnix-plan-persist.png") });
  await app.close();
}
