import { _electron as electron } from "@playwright/test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

// A skill folder can be added while the app runs. The slash menu used to read disk once
// at mount, so a new skill was invisible until the next launch even though the model's
// catalog already listed it. The menu now re-reads when it opens.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-skillrefresh-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* held */ }
mkdirSync(resolve(profile, "skills", "first-skill"), { recursive: true });
writeFileSync(resolve(profile, "skills", "first-skill", "SKILL.md"), "# First\ndescription: The one present at launch.\n\nBody.\n", "utf8");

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
  await win.reload();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
  await win.evaluate(() => window.__hymnixDev.dismissOverlays());
  await win.waitForTimeout(1500);

  // Open the menu once, so the first read has already happened.
  const type = async (text) => {
    await win.evaluate((value) => {
      const area = document.querySelector("textarea");
      if (!area) return false;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set;
      setter.call(area, value);
      area.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    }, text);
    await win.waitForTimeout(400);
  };
  const menu = () => win.evaluate(() => (document.querySelector(".slash-menu") ? document.querySelector(".slash-menu").innerText : ""));

  await type("/");
  const before = await menu();
  await type("");
  await win.waitForTimeout(300);

  // The user installs another skill while the app is open.
  mkdirSync(resolve(profile, "skills", "second-skill"), { recursive: true });
  writeFileSync(resolve(profile, "skills", "second-skill", "SKILL.md"), "# Second\ndescription: Added while running.\n\nBody.\n", "utf8");

  await type("/second");
  const after = await menu();

  const problems = [];
  const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };
  check("the first skill was listed", before.includes("/first-skill"), before.replace(/\s+/g, " ").slice(0, 120));
  check("a skill added while running shows up", after.includes("/second-skill"), after.replace(/\s+/g, " ").slice(0, 160));

  console.log("SKILLREFRESH " + JSON.stringify({ ok: problems.length === 0, problems, before: before.includes("/first-skill"), after: after.includes("/second-skill") }));
  if (problems.length) process.exitCode = 1;
} finally {
  try { await app?.close(); } catch { /* gone */ }
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* held */ }
}
