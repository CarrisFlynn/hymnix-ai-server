import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";

// Behaviour probe for the header title: a fresh conversation that receives its first
// message must rename itself in the window, not only in storage. The autosave path
// once built the right record and forgot to hand the title back to the header, so the
// window kept saying "New chat" until a reload.

const cwd = resolve(process.cwd());
const profile = mkdtempSync(resolve(tmpdir(), "hymnix-title-"));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
  const now = new Date().toISOString();
  const seed = { id: "title-1", name: "New chat", createdAt: now, updatedAt: now, count: 0, model: "qwen3:8b", draft: "", pinned: false, messages: [] };
  await win.evaluate(([seed, now]) => {
    localStorage.setItem("hymnix.welcome", "1");
    localStorage.setItem("hymnix.lang", "en");
    localStorage.setItem("hymnix.reduceMotion", "0");
    localStorage.setItem("hymnix.appearance.v2", JSON.stringify({ mode: "dark", darkTheme: "aurora-cyan", lightTheme: "camellia-white" }));
    localStorage.setItem("hymnix.chat.sessions.v2", JSON.stringify([seed]));
    localStorage.setItem("hymnix.chat.history", JSON.stringify([{ id: "title-1", name: "New chat", at: now, count: 0, model: "qwen3:8b", pinned: false }]));
  }, [seed, now]);
  await win.reload();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
  await win.waitForTimeout(1200);
  for (let i = 0; i < 40; i += 1) {
    const state = await win.evaluate(() => window.hymnix.bootstrap());
    if (state.ready) break;
    await win.waitForTimeout(400);
  }
  // Write a message straight into the transcript the way a finished send does, then
  // let the autosave debounce run and read the header.
  await win.evaluate(() => {
    const store = JSON.parse(localStorage.getItem("hymnix.chat.sessions.v2") || "[]");
    store[0].messages = [{ role: "user", content: "probe first message" }];
    store[0].count = 1;
    localStorage.setItem("hymnix.chat.sessions.v2", JSON.stringify(store));
  });
  await win.reload();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
  await win.waitForTimeout(1600);
  for (let i = 0; i < 40; i += 1) {
    const state = await win.evaluate(() => window.hymnix.bootstrap());
    if (state.ready) break;
    await win.waitForTimeout(400);
  }
  const title = await win.evaluate(() => document.querySelector("h1.chat-title")?.textContent?.trim() || "");
  const stored = await win.evaluate(() => JSON.parse(localStorage.getItem("hymnix.chat.sessions.v2"))[0].name);
  const ok = title !== "" && title !== "New chat" && title === stored;
  console.log((ok ? "PASS" : "FAIL") + ": the header title follows the conversation (" + JSON.stringify({ title, stored }) + ")");
  process.exitCode = ok ? 0 : 1;
} finally {
  await app.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
