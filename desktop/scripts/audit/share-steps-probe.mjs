import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";

// Behaviour probe for the three sharing steps: the Start button must obey the same
// rules the checklist shows. Before this, any non-empty password enabled it, so the
// list said "2 Set a share password" while a one-character password started a
// machine reachable from the network.

const cwd = resolve(process.cwd());
const profile = mkdtempSync(resolve(tmpdir(), "hymnix-share-"));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
const read = (win) => win.evaluate(() => {
  const btn = [...document.querySelectorAll("button")].find((b) => /Start sharing|Stop sharing/i.test(b.textContent || ""));
  const steps = [...document.querySelectorAll(".share-steps li")].map((li) => li.className.includes("done"));
  return { disabled: btn ? btn.disabled : null, title: btn ? btn.title || "" : "", steps };
});
let failed = 0;
const check = (label, ok, detail) => {
  console.log((ok ? "PASS" : "FAIL") + ": " + label + " " + JSON.stringify(detail));
  if (!ok) failed += 1;
};
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
  await win.evaluate(() => {
    localStorage.setItem("hymnix.welcome", "1");
    localStorage.setItem("hymnix.lang", "en");
    localStorage.setItem("hymnix.reduceMotion", "0");
  });
  await win.reload();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
  await win.setViewportSize({ width: 1440, height: 900 });
  for (let i = 0; i < 60; i += 1) {
    const state = await win.evaluate(() => window.hymnix.bootstrap());
    if (state.ready) break;
    await win.waitForTimeout(400);
  }
  await win.evaluate(() => window.__hymnixDev.navigate("Gateway"));
  await win.waitForSelector(".share-steps", { timeout: 20000 });
  await win.waitForTimeout(1200);

  const empty = await read(win);
  check("nothing filled keeps Start disabled", empty.disabled === true && empty.steps[0] === false, empty);

  await win.click('input[placeholder="Hymnix Orbit"]');
  await win.keyboard.type("Probe station");
  await win.waitForTimeout(400);
  const named = await read(win);
  check("a name alone is not enough, and the button says why", named.disabled === true && /password/i.test(named.title), { ...named, steps: named.steps });

  await win.click('input[type="password"]');
  await win.keyboard.type("abc");
  await win.waitForTimeout(400);
  const weak = await read(win);
  check("a three-character password keeps Start disabled", weak.disabled === true && weak.steps[1] === false, weak);

  await win.keyboard.press("Control+a");
  await win.keyboard.type("correct-horse-battery");
  await win.waitForTimeout(500);
  const strong = await read(win);
  check("a long password completes the step and enables Start", strong.disabled === false && strong.steps[0] === true && strong.steps[1] === true, strong);

  process.exitCode = failed ? 1 : 0;
} finally {
  await app.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
