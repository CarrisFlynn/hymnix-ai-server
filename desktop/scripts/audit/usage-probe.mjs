import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { rmSync } from "node:fs";

// Behaviour probe for the per-conversation usage shown on the History page: two
// seeded conversations of known size must report their own estimate and add up.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-usage" + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* still held */ }

const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
const win = await app.firstWindow();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
await win.evaluate(() => { localStorage.setItem("hymnix.welcome", "1"); localStorage.setItem("hymnix.whatsNew", "9.9.9"); localStorage.setItem("hymnix.lang", "en"); });
await win.evaluate(() => {
  const now = new Date(1_700_000_000_000).toISOString();
  const night = "夜".repeat(400);
  const small = "夜".repeat(100);
  localStorage.setItem("hymnix.chat.sessions.v2", JSON.stringify([
    { id: "big", name: "Big conversation", createdAt: now, updatedAt: now, count: 2, model: "qwen3:8b", draft: "", pinned: false,
      messages: [{ role: "user", content: night, at: now }, { role: "assistant", content: night, at: now }] },
    { id: "small", name: "Small conversation", createdAt: now, updatedAt: now, count: 1, model: "", draft: "", pinned: false,
      messages: [{ role: "user", content: small, at: now }] },
  ]));
});
await win.reload();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
await win.evaluate(() => window.__hymnixDev.dismissOverlays());
await win.evaluate(() => window.__hymnixDev.navigate("History"));
await win.waitForTimeout(1200);

const view = await win.evaluate(() => ({
  toolbar: (document.querySelector(".history-toolbar .hint")?.textContent || "").trim(),
  rows: [...document.querySelectorAll(".conversation-row")].map((row) => ({
    name: (row.querySelector("strong")?.textContent || "").trim(),
    meta: (row.querySelector(".conversation-meta")?.textContent || "").trim(),
  })),
}));
console.log("USAGE " + JSON.stringify(view));

await app.close();
