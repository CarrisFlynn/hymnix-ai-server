import { _electron as electron } from "@playwright/test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

// A user who does not know a skill's id cannot invoke it. The slash menu lists what
// is installed next to the built-in commands, and choosing one fills the composer with
// the invocation.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-slashskill-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* held */ }
mkdirSync(resolve(profile, "skills", "demo-skill"), { recursive: true });
writeFileSync(resolve(profile, "skills", "demo-skill", "SKILL.md"), "# Demo skill\ndescription: Summarises the demo task.\n\nBody.\n", "utf8");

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

  await win.evaluate(() => {
    const area = document.querySelector("textarea");
    if (!area) return false;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set;
    setter.call(area, "/");
    area.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  });
  await win.waitForTimeout(500);

  const menu = await win.evaluate(() => (document.querySelector(".slash-menu") ? document.querySelector(".slash-menu").innerText : ""));
  const clicked = await win.evaluate(() => {
    const items = [...document.querySelectorAll(".slash-menu button")];
    const skill = items.find((item) => (item.innerText || "").includes("/demo-skill"));
    if (!skill) return false;
    skill.click();
    return true;
  });
  await win.waitForTimeout(300);
  const draft = await win.evaluate(() => String(document.querySelector("textarea")?.value || ""));

  const problems = [];
  const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };
  check("the slash menu opened", menu.length > 0, menu.slice(0, 80));
  check("it still lists the built-ins", menu.includes("/compact"), menu.slice(0, 120));
  check("it lists the installed skill", menu.includes("/demo-skill"), menu.slice(0, 160));
  check("the entry could be chosen", clicked, "no skill button");
  check("choosing it fills the composer", draft === "/demo-skill ", JSON.stringify(draft));

  console.log("SLASHSKILL " + JSON.stringify({ ok: problems.length === 0, problems, menu: menu.replace(/\s+/g, " ").slice(0, 160), draft }));
  if (problems.length) process.exitCode = 1;
} finally {
  try { await app?.close(); } catch { /* gone */ }
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* held */ }
}
