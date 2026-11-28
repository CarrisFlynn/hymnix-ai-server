import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { rmSync } from "node:fs";

// Behaviour probe for the panel's job tail: a program that prints colour codes must
// not put escape sequences into the one-line row.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-ansi-tail" + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* still held */ }

const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
const win = await app.firstWindow();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
await win.evaluate(() => { localStorage.setItem("hymnix.welcome", "1"); localStorage.setItem("hymnix.whatsNew", "9.9.9"); localStorage.setItem("hymnix.lang", "en"); });
await win.reload();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
await win.evaluate(() => window.__hymnixDev.dismissOverlays());
await win.waitForTimeout(900);

// PowerShell writes a red marker with the escape sequence spelled out.
const command = "powershell -NoProfile -Command \"Write-Host ([char]27 + '[31mcolour-marker' + [char]27 + '[0m'); Start-Sleep -Seconds 6\"";
await win.evaluate((cmd) => window.hymnix.jobs.start({ command: cmd, title: "ansi-tail" }).catch(() => null), command);
await win.evaluate(() => document.querySelector('[data-session-panel-toggle="true"]')?.click());
await win.waitForTimeout(3000);
const row = await win.evaluate(() => {
  const rows = [...document.querySelectorAll(".session-section .subagent-row")];
  const found = rows.find((el) => (el.textContent || "").includes("ansi-tail"));
  const text = found ? (found.querySelector("small")?.textContent || "") : "";
  return { text, hasEscape: text.includes("\u001b"), hasMarker: text.includes("colour-marker") };
});
console.log("ANSI_TAIL " + JSON.stringify(row));

await app.close();
