import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { rmSync } from "node:fs";

// Does the model actually see lsp.rename, and does calling it ask the user first?

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-rename-tool");
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
rmSync(profile, { recursive: true, force: true });

const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
const win = await app.firstWindow();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
await win.evaluate(() => { localStorage.setItem("hymnix.welcome", "1"); localStorage.setItem("hymnix.whatsNew", "9.9.9"); localStorage.setItem("hymnix.lang", "en"); });
await win.reload();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
await win.evaluate(() => window.__hymnixDev.dismissOverlays());
await win.waitForTimeout(1200);

const advertised = await win.evaluate(() => window.__hymnixDev.toolNames());
// Run it through the dev hook: the approval drawer must appear instead of a write.
const started = await win.evaluate(async () => {
  const names = window.__hymnixDev.toolNames();
  if (!names.includes("lsp.rename")) return { ran: false, reason: "not advertised" };
  const promise = window.__hymnixDev.runTool("lsp.rename", { file: "nope.ts", line: 1, character: 1, newName: "x" }).catch((error) => String(error));
  await new Promise((done) => setTimeout(done, 1500));
  const drawer = document.querySelector(".approvals-drawer");
  const text = drawer ? (drawer.innerText || "").replace(/\s+/g, " ").slice(0, 160) : "";
  if (drawer) {
    const deny = [...document.querySelectorAll(".approvals-drawer button")].find((el) => /deny/i.test(el.textContent || ""));
    deny?.click();
  }
  const outcome = await promise;
  return { ran: true, hasDrawer: Boolean(drawer), text, outcome: String(outcome).slice(0, 120) };
});
console.log("RENAME_TOOL " + JSON.stringify({ advertised: advertised.includes("lsp.rename"), count: advertised.length, ...started }));

await app.close();
