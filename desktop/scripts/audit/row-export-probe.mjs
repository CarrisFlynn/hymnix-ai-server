import { _electron as electron } from "@playwright/test";
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";

// Behaviour probe for exporting one conversation from the history list: the row's own
// button must write that conversation (not the open one) as Markdown.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-row-export" + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* still held */ }

const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
const win = await app.firstWindow();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
await win.evaluate(() => { localStorage.setItem("hymnix.welcome", "1"); localStorage.setItem("hymnix.whatsNew", "9.9.9"); localStorage.setItem("hymnix.lang", "en"); });
await win.evaluate(() => {
  const now = new Date(1_700_000_000_000).toISOString();
  localStorage.setItem("hymnix.chat.sessions.v2", JSON.stringify([
    { id: "open-one", name: "Open conversation", createdAt: now, updatedAt: now, count: 2, model: "", draft: "", pinned: false,
      messages: [{ role: "user", content: "the open question", at: now }, { role: "assistant", content: "the open answer", at: now }] },
    { id: "row-one", name: "Row conversation", createdAt: now, updatedAt: now, count: 2, model: "qwen3:8b", draft: "", pinned: false,
      messages: [{ role: "user", content: "the row question", at: now }, { role: "assistant", content: "the row answer", at: now }] },
  ]));
});
await win.reload();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
await win.evaluate(() => window.__hymnixDev.dismissOverlays());
await win.evaluate(() => window.__hymnixDev.navigate("History"));
await win.waitForTimeout(1200);

const clicked = await win.evaluate(() => {
  const row = [...document.querySelectorAll(".conversation-row")].find((el) => (el.textContent || "").includes("Row conversation"));
  const button = row && [...row.querySelectorAll(".conversation-actions button")].find((el) => /export as markdown/i.test(el.getAttribute("title") || el.getAttribute("aria-label") || ""));
  button?.click();
  return Boolean(button);
});
await win.waitForTimeout(1500);

const dir = resolve(profile, "exports");
const files = existsSync(dir) ? readdirSync(dir) : [];
const file = files.length ? resolve(dir, files[0]) : "";
const text = file && existsSync(file) ? readFileSync(file, "utf8") : "";
console.log("ROW_EXPORT " + JSON.stringify({
  clicked,
  files,
  openedRowTitle: text.startsWith("# Row conversation"),
  hasRowBody: text.includes("the row question") && text.includes("the row answer"),
  lacksOtherConversation: !text.includes("the open question"),
  modelLine: /_Model: qwen3:8b/.test(text),
}));

await app.close();
