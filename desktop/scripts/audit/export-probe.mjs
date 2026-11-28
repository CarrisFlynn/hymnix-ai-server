import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";

// Behaviour probe for the Markdown export: a real conversation is opened in the app,
// the real button is clicked, and the file the main process wrote is read back.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-export" + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* still held */ }

const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
const win = await app.firstWindow();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
await win.evaluate(() => { localStorage.setItem("hymnix.welcome", "1"); localStorage.setItem("hymnix.whatsNew", "9.9.9"); localStorage.setItem("hymnix.lang", "en"); });

await win.evaluate(() => {
  const at = new Date(Date.UTC(2026, 10, 28, 2, 0)).toISOString();
  localStorage.setItem("hymnix.chat.sessions.v2", JSON.stringify([{
    id: "export-session", name: "Fix the parser: a/b", createdAt: at, updatedAt: at, count: 4, model: "qwen3:8b", draft: "", pinned: true,
    messages: [
      { role: "user", content: "The parser drops the last line.", at },
      { role: "assistant", content: "Found it: **the loop ends early**.", at },
      { role: "assistant", content: "Earlier context (folded): three requests about the lexer.", at, folded: true, foldedCount: 14 },
      { role: "user", content: "Good, ship it.", at },
    ],
  }]));
});
await win.reload();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
await win.evaluate(() => window.__hymnixDev.dismissOverlays());
await win.waitForTimeout(1200);

await win.evaluate(() => window.__hymnixDev.setChatTab("context"));
await win.waitForTimeout(500);
const clicked = await win.evaluate(() => {
  const button = [...document.querySelectorAll(".panel-actions button")].find((el) => /export chat/i.test(el.textContent || ""));
  button?.click();
  return Boolean(button);
});
await win.waitForTimeout(1500);
const toast = await win.evaluate(() => (document.querySelector(".toast, [role=status]")?.textContent || "").trim().slice(0, 160));

const dir = resolve(profile, "exports");
const files = existsSync(dir) ? readdirSync(dir) : [];
const file = files.length ? resolve(dir, files[0]) : "";
const text = file && existsSync(file) ? readFileSync(file, "utf8") : "";
console.log("EXPORT " + JSON.stringify({
  clicked,
  toast,
  files,
  hasTitle: text.startsWith("# Fix the parser: a/b"),
  oneDateSuffix: files.length === 1 ? (files[0].match(/\d{4}-\d{2}-\d{2}/g) || []).length === 1 : false,
  hasMeta: /_Model: qwen3:8b · Messages: 4 · Started: /.test(text),
  hasUserHeading: text.includes("## You"),
  hasReply: text.includes("**the loop ends early**"),
  foldedLabelled: text.includes("## Folded context (14)"),
  hasShipIt: text.includes("Good, ship it."),
  bytes: Buffer.byteLength(text, "utf8"),
}));
console.log("SNIPPET " + JSON.stringify(text.slice(0, 200)));

await win.screenshot({ path: resolve(process.env.TEMP || cwd, "hymnix-export.png") });
await app.close();
