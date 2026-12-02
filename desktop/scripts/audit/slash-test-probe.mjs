import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { rmSync } from "node:fs";

// /test runs the project's test script from the conversation and puts the parsed report
// there: counts, the failing names and the tail where the assertion lives. The probe
// passes its own command so the run is fast and deterministic.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-slash-test-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* held */ }
let app;
try {
  app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
  await win.evaluate(() => {
    localStorage.setItem("hymnix.welcome", "1");
    localStorage.setItem("hymnix.whatsNew", "9.9.9");
    localStorage.setItem("hymnix.lang", "en");
    localStorage.setItem("hymnix.surface", "orbit");
  });
  await win.evaluate(() => {
    const now = new Date(1_700_000_000_000).toISOString();
    localStorage.setItem("hymnix.chat.sessions.v2", JSON.stringify([
      { id: "test", name: "Test", createdAt: now, updatedAt: now, count: 1, model: "stub-model", draft: "", pinned: true,
        messages: [{ role: "user", content: "hello", at: now }] },
    ]));
  });
  await win.reload();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
  await win.evaluate(() => window.__hymnixDev.dismissOverlays());
  await win.waitForTimeout(1500);

  await win.evaluate(() => {
    const area = document.querySelector("textarea");
    if (!area) return false;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set;
    setter.call(area, '/test node -e "console.log(\'3 passing\')"');
    area.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  });
  await win.waitForTimeout(300);
  await win.evaluate(() => { const button = document.querySelector(".composer-send"); if (button) button.click(); });

  let report = "";
  for (let attempt = 0; attempt < 200 && !report; attempt += 1) {
    await win.waitForTimeout(150);
    report = await win.evaluate(() => {
      const bubbles = [...document.querySelectorAll(".bubble")];
      const last = bubbles[bubbles.length - 1];
      const text = last ? String(last.innerText || "") : "";
      return text.includes("Tests:") ? text : "";
    });
  }

  const problems = [];
  const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };
  check("the report appeared", report.length > 0, "no Tests: bubble");
  check("it says the run passed", /Tests: passed/.test(report), report.replace(/\s+/g, " ").slice(0, 160));
  check("it reports an exit code", /exit 0/.test(report), report.replace(/\s+/g, " ").slice(0, 160));

  console.log("SLASHTEST " + JSON.stringify({ ok: problems.length === 0, problems, report: report.replace(/\s+/g, " ").slice(0, 200) }));
  if (problems.length) process.exitCode = 1;
} finally {
  try { await app?.close(); } catch { /* gone */ }
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* held */ }
}
