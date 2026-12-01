import { _electron as electron } from "@playwright/test";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

// Behaviour probe for the edit preview: a real fs.edit is requested, the approval
// drawer must show the before/after instead of a JSON blob, and approving it must
// still perform the edit.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-diff-preview" + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const fixture = resolve(cwd, ".hx-diff-fixture.txt");
writeFileSync(fixture, "alpha\nconst counter = 0;\nomega\n", "utf8");
try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* still held */ }

const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
const win = await app.firstWindow();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
await win.evaluate(() => { localStorage.setItem("hymnix.welcome", "1"); localStorage.setItem("hymnix.whatsNew", "9.9.9"); localStorage.setItem("hymnix.lang", "en"); });
await win.reload();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
await win.evaluate(() => window.__hymnixDev.dismissOverlays());
await win.waitForTimeout(800);

// The fixture is written by the probe, not the app, so the model has not read it yet.
// Reading it first is what a real edit now requires.
await win.evaluate(() => window.__hymnixDev.runTool("fs.read", { path: ".hx-diff-fixture.txt" }));
await win.evaluate(() => { window.__edit = window.__hymnixDev.runTool("fs.edit", { path: ".hx-diff-fixture.txt", find: "const counter = 0;", replace: "const counter = 1;" }); });
await win.waitForTimeout(1200);
// The arguments block is behind its own toggle; open it the way a person would.
await win.evaluate(() => { const toggle = [...document.querySelectorAll(".approvals-drawer .link-button")].find((el) => /arguments/i.test(el.textContent || "")); toggle?.click(); });
await win.waitForTimeout(400);
const drawer = await win.evaluate(() => {
  const all = [...document.querySelectorAll(".approvals-drawer .approval-args")];
  const args = all[0];
  const text = args ? args.textContent || "" : "";
  return {
    open: Boolean(document.querySelector(".approvals-drawer")),
    argsBlocks: all.length,
    drawerText: (document.querySelector(".approvals-drawer")?.innerText || "").replace(/\s+/g, " ").slice(0, 300),
    text: text.slice(0, 400),
    looksLikeJson: text.trim().startsWith("{"),
    showsOld: /^-const counter = 0;/m.test(text),
    showsNew: /^\+const counter = 1;/m.test(text),
    namesFile: text.includes(".hx-diff-fixture.txt"),
  };
});
console.log("PREVIEW " + JSON.stringify(drawer));

const clicked = await win.evaluate(() => {
  const button = [...document.querySelectorAll(".approvals-drawer button")].find((el) => /^allow once$/i.test((el.textContent || "").trim()));
  button?.click();
  return Boolean(button);
});
const call = await win.evaluate(async () => {
  const value = await window.__edit;
  try { return JSON.parse(value); } catch { return { raw: String(value).slice(0, 200) }; }
});
const onDisk = existsSync(fixture) ? readFileSync(fixture, "utf8") : "";
console.log("APPLIED " + JSON.stringify({
  clicked,
  callOk: call.ok,
  replaced: call.result && call.result.replaced,
  diskChanged: onDisk.includes("const counter = 1;") && !onDisk.includes("const counter = 0;"),
}));

await app.close();
rmSync(fixture, { force: true });
