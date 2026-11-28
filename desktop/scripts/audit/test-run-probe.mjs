import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { rmSync } from "node:fs";

// Behaviour probe for test.run inside the real app: the tool must be advertised,
// the approval must be required, and the summary must name the failing test.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-test-run" + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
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

// The list is fetched from the main process after mount; give it a moment.
let names = await win.evaluate(() => window.__hymnixDev.toolNames());
for (let attempt = 0; attempt < 20 && !names.includes("test.run"); attempt += 1) {
  await win.waitForTimeout(300);
  names = await win.evaluate(() => window.__hymnixDev.toolNames());
}
console.log("ADVERTISED " + JSON.stringify({ count: names.length, hasTestRun: names.includes("test.run") }));

// Fire the call without awaiting: the approval drawer must open first.
await win.evaluate(() => { window.__testRun = window.__hymnixDev.runTool("test.run", { path: ".hx-test-fixture", timeout_s: 90 }); });
await win.waitForTimeout(900);
const drawer = await win.evaluate(() => ({
  open: Boolean(document.querySelector(".approvals-drawer")),
  buttons: [...document.querySelectorAll("button")].map((el) => (el.textContent || "").trim()).filter((text) => /approve|allow|deny/i.test(text)).slice(0, 6),
}));
console.log("APPROVAL " + JSON.stringify(drawer));

const clicked = await win.evaluate(() => {
  const button = [...document.querySelectorAll(".approvals-drawer button")].find((el) => /^allow once$/i.test((el.textContent || "").trim()));
  button?.click();
  return Boolean(button);
});
const call = await win.evaluate(async () => {
  const value = await window.__testRun;
  try { return JSON.parse(value); } catch { return { raw: String(value).slice(0, 200) }; }
});
const result = call && call.result ? call.result : call;
console.log("RESULT " + JSON.stringify({
  clicked,
  ok: result.ok,
  exitCode: result.exitCode,
  source: result.source,
  failures: result.failures,
  passed: result.passed,
  failed: result.failed,
  namedFailingTest: (result.failures || []).some((line) => String(line).includes("the parser keeps the last line")),
  quotedAssertion: (result.detail || []).some((line) => /actual|expected|assert/i.test(String(line))),
}));

// A second run narrowed to the changed source file: only its test may run.
await win.evaluate(() => { window.__testRun2 = window.__hymnixDev.runTool("test.run", { path: ".hx-test-fixture", changed: ["src/math.mjs"], timeout_s: 90 }); });
await win.waitForTimeout(900);
await win.evaluate(() => {
  const button = [...document.querySelectorAll(".approvals-drawer button")].find((el) => /^allow once$/i.test((el.textContent || "").trim()));
  button?.click();
});
const narrowCall = await win.evaluate(async () => {
  const value = await window.__testRun2;
  try { return JSON.parse(value); } catch { return { raw: String(value).slice(0, 200) }; }
});
const narrow = narrowCall && narrowCall.result ? narrowCall.result : narrowCall;
console.log("NARROWED " + JSON.stringify({
  selected: narrow.selected,
  selection: narrow.selection,
  failures: narrow.failures,
  ranUnrelated: String(narrow.tail || "").includes("RAN-THE-LEXER"),
  exitCode: narrow.exitCode,
}));

await app.close();
