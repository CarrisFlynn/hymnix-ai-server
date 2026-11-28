import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { rmSync } from "node:fs";

// Behaviour probe for cost per conversation: without a price nothing is claimed;
// with a declared price the history rows and the toolbar show the estimate that
// price implies, and clearing the price removes it again.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-cost" + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* still held */ }

async function boot(price) {
  const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
  await win.evaluate((value) => {
    localStorage.setItem("hymnix.welcome", "1");
    localStorage.setItem("hymnix.whatsNew", "9.9.9");
    localStorage.setItem("hymnix.lang", "en");
    if (value === null) localStorage.removeItem("hymnix.cost.v1");
    else localStorage.setItem("hymnix.cost.v1", JSON.stringify({ perMillion: value }));
    const now = new Date(1_700_000_000_000).toISOString();
    const night = "夜".repeat(400);
    localStorage.setItem("hymnix.chat.sessions.v2", JSON.stringify([
      { id: "big", name: "Big conversation", createdAt: now, updatedAt: now, count: 2, model: "qwen3:8b", draft: "", pinned: false,
        messages: [{ role: "user", content: night, at: now }, { role: "assistant", content: night, at: now }] },
    ]));
  }, price);
  await win.reload();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
  await win.evaluate(() => window.__hymnixDev.dismissOverlays());
  await win.evaluate(() => window.__hymnixDev.navigate("History"));
  await win.waitForTimeout(1200);
  const view = await win.evaluate(() => ({
    toolbar: (document.querySelector(".history-toolbar .hint")?.textContent || "").trim(),
    chips: [...document.querySelectorAll(".conversation-row .conversation-meta .chip")].map((el) => (el.textContent || "").trim()),
  }));
  await app.close();
  return view;
}

const unpriced = await boot(null);
console.log("UNPRICED " + JSON.stringify(unpriced));
const priced = await boot(3);
console.log("PRICED " + JSON.stringify({ ...priced, expected: "~800 tokens at $3/M = $0.0024" }));
const cleared = await boot(0);
console.log("CLEARED " + JSON.stringify(cleared));
