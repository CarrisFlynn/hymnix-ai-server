import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
const cwd = resolve(process.cwd());
const out = resolve(cwd, '../docs/screenshots');
const profile = mkdtempSync(resolve(tmpdir(), 'hx-promo-'));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const NL = String.fromCharCode(10);
const answer1 = ["Checked three places. safePath() normalised the path but never resolved it, so a junction pointing outside the workspace still passed the containment test.", "", "It now resolves the nearest existing ancestor first, runs inside() against that, and still reports the path the user wrote. Two other call sites got the same guard, plus a test that builds a junction to C:\\Windows and asserts the read is refused."].join(NL);
const answer2 = ["pnpm test", "", "i tests 304", "i pass 304", "i fail 0", "", "Plus 18 on the Python side. All green."].join(NL);
const msgs = [
  { role: "user", content: "Walk the path checks in agent-tools.ts and fix anything that can escape the workspace." },
  { role: "assistant", content: answer1 },
  { role: "user", content: "Run the tests." },
  { role: "assistant", content: answer2 }
];
const now = new Date().toISOString();
const session = { id: "promo1", name: "Path containment and escapes", createdAt: now, updatedAt: now, count: msgs.length, model: "qwen3:8b", draft: "", pinned: true, messages: msgs };
const rows = [{ id: "promo1", name: "Path containment and escapes", at: now, count: msgs.length, model: "qwen3:8b", pinned: true }, { id: "promo2", name: "Terminal launcher discovery", at: now, count: 6, model: "qwen3:8b", pinned: false }, { id: "promo3", name: "Daily quota for shared sessions", at: now, count: 9, model: "qwen3:8b", pinned: false }];
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
const win = await app.firstWindow();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
async function shoot(mode, theme, file) {
  await win.evaluate(([session, rows, mode, theme]) => {
    localStorage.setItem("hymnix.welcome","1"); localStorage.setItem("hymnix.lang","en");
    localStorage.setItem("hymnix.reduceMotion","0");
    localStorage.setItem("hymnix.appearance.v2", JSON.stringify({ mode, darkTheme: mode === "dark" ? theme : "aurora-cyan", lightTheme: mode === "light" ? theme : "camellia-white" }));
    localStorage.setItem("hymnix.chat.sessions.v2", JSON.stringify([session]));
    localStorage.setItem("hymnix.chat.history", JSON.stringify(rows));
    localStorage.setItem("hymnix.chat.saved", JSON.stringify(session));
  }, [session, rows, mode, theme]);
  await win.reload();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
  await win.setViewportSize({ width: 1600, height: 1000 });
  for (let i = 0; i < 60; i += 1) { const b = await win.evaluate(() => window.hymnix.bootstrap()); if (b.ready) break; await win.waitForTimeout(400); }
  await win.evaluate(() => window.__hymnixDev.navigate("Chat"));
  await win.waitForTimeout(1400);
  await win.screenshot({ path: resolve(out, file) });
  console.log("SHOT " + file);
}
try {
  await shoot('dark', 'aurora-cyan', 'orbit-dark-aurora.png');
  await shoot('dark', 'graphite-gold', 'orbit-dark-gold.png');
  await shoot('light', 'camellia-white', 'orbit-light-milk.png');
  await shoot('light', 'ink-green', 'orbit-light-ink.png');
} finally {
  await app.close();
  rmSync(profile, { recursive: true, force: true });
}