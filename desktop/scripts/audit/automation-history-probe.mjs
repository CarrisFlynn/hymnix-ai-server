import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { existsSync, readFileSync, rmSync } from "node:fs";

// Behaviour probe for scheduled-task execution history: a real task is created
// through the app's own IPC, fired with "Run now", and the app must record what
// happened — first as no-model (the fire waits, then gives up), then the sent row
// the renderer would report when a model exists. Read back from the page and from
// the file the main process writes.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-auto-history" + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* still held */ }
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
const win = await app.firstWindow();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
await win.evaluate(() => { localStorage.setItem("hymnix.welcome", "1"); localStorage.setItem("hymnix.whatsNew", "1.5.0"); localStorage.setItem("hymnix.lang", "en"); });
await win.reload();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
await win.evaluate(() => window.__hymnixDev.dismissOverlays());
await win.setViewportSize({ width: 1440, height: 900 });

const created = await win.evaluate(() => window.hymnix.automation.create({
  title: "Nightly diff review",
  prompt: "Review the uncommitted changes and report risks.",
  rule: { kind: "daily", time: "09:00" },
}));
const taskId = created.task && created.task.id;
console.log("CREATE " + JSON.stringify({ ok: created.ok, runs: created.task && created.task.runs.length }));

await win.evaluate(() => window.__hymnixDev.navigate("Automation"));
await win.waitForTimeout(700);
const before = await win.evaluate(() => ({
  rows: document.querySelectorAll(".automation-row").length,
  history: document.querySelectorAll(".automation-history").length,
}));
console.log("BEFORE " + JSON.stringify(before));

await win.evaluate(() => { const row = document.querySelector(".automation-row"); const button = [...(row?.querySelectorAll(".automation-actions button") || [])].find((el) => /run now/i.test(el.textContent || "")); button?.click(); });
await win.waitForTimeout(1200);
const fired = await win.evaluate(() => ({
  onChat: !document.querySelector(".automation-row"),
  draft: document.querySelector("textarea.composer-input, .composer textarea, textarea")?.value || "",
}));
console.log("FIRED " + JSON.stringify({ onChat: fired.onChat, promptInComposer: fired.draft.includes("Review the uncommitted changes") }));

// The fire waits up to a minute for a model before it records "blocked".
await win.waitForTimeout(65_000);
await win.evaluate(() => window.__hymnixDev.navigate("Automation"));
await win.waitForTimeout(900);
const after = await win.evaluate(() => ({
  history: [...document.querySelectorAll(".automation-history")].map((el) => el.textContent.trim()),
  rows: document.querySelectorAll(".automation-row").length,
}));
console.log("AFTER " + JSON.stringify(after));

// What the renderer reports when a model does exist.
const sent = await win.evaluate((id) => window.hymnix.automation.report(id, "sent", "qwen3:8b"), taskId);
await win.waitForTimeout(700);
const withSent = await win.evaluate(() => [...document.querySelectorAll(".automation-history")].map((el) => el.textContent.trim()));
console.log("SENT " + JSON.stringify({ ok: sent.ok, runs: sent.task && sent.task.runs.length, history: withSent }));

const file = resolve(profile, "automation.json");
const stored = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
console.log("STORE " + JSON.stringify({ file: existsSync(file), runs: (stored[0] && stored[0].runs || []).map((run) => run.status + ":" + run.detail) }));

await win.screenshot({ path: resolve(process.env.TEMP || cwd, "hymnix-auto-history.png") });
await app.close();
