/**
 * Every page in the sidebar must actually render.
 *
 * This exists because a real regression shipped quietly: renderAutomation was
 * marked async, so renderView returned a promise, React threw #482 and the
 * Automation page was blank — while every unit test stayed green. A page that
 * throws is invisible to the test suite but obvious to a person, so the gate now
 * opens the built app and looks at each page.
 *
 * The check is behaviour, not source text: it drives the real Electron window,
 * clicks the real nav rows, and reads what the DOM shows.
 *
 *   node scripts/check-pages.mjs      # run pnpm build first
 */
import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { rmSync } from "node:fs";

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-check-pages");
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

/** A stuck window must fail the gate, not hang it. */
const DEADLINE_MS = 150_000;
const deadline = setTimeout(() => {
  console.error("check-pages: the app did not answer in " + Math.round(DEADLINE_MS / 1000) + "s");
  process.exit(1);
}, DEADLINE_MS);
deadline.unref?.();

rmSync(profile, { recursive: true, force: true });
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
const problems = [];
let win;
try {
  win = await app.firstWindow();
  win.on("pageerror", (error) => problems.push("pageerror: " + String(error).split("\n")[0].slice(0, 200)));
  win.on("console", (message) => { if (message.type() === "error") problems.push("console: " + String(message.text()).slice(0, 200)); });

  // The window boots with first-run overlays; record them as seen, then reload so
  // the real shell renders (a modal would swallow the nav clicks).
  await win.waitForFunction(() => Boolean(document.querySelector(".side-nav")), null, { timeout: 90_000 });
  await win.evaluate(() => {
    localStorage.setItem("hymnix.welcome", "1");
    localStorage.setItem("hymnix.whatsNew", "99.99.99");
    localStorage.setItem("hymnix.lang", "en");
  });
  await win.reload();
  await win.waitForFunction(() => document.querySelectorAll(".side-nav .side-row").length > 0, null, { timeout: 90_000 });
  await win.waitForTimeout(600);

  const labels = await win.evaluate(() => [...document.querySelectorAll(".side-nav .side-row")].map((row) => (row.querySelector(".side-row-label")?.textContent || "").trim()));
  if (labels.length < 5) throw new Error("the sidebar listed only " + labels.length + " pages");

  const results = [];
  for (let index = 0; index < labels.length; index += 1) {
    await win.evaluate((position) => { const row = document.querySelectorAll(".side-nav .side-row")[position]; (row instanceof HTMLElement) ? row.click() : undefined; }, index);
    await win.waitForTimeout(700);
    const page = await win.evaluate(() => {
      // Every page renders into .main-host, whatever its own section class is.
      const section = document.querySelector(".main-host");
      const text = (section?.innerText || "").replace(/\s+/g, " ").trim();
      return {
        root: section ? "main-host" : "",
        text: text.length,
        controls: section ? section.querySelectorAll("button, input, textarea, select").length : 0,
        active: (document.querySelector('.side-nav .side-row[aria-current="page"] .side-row-label')?.textContent || "").trim(),
        sample: text.slice(0, 50),
      };
    });
    // The nav row must also be the current one: a click that did nothing would
    // otherwise pass on the previous page's content.
    // Read-only pages (the changelog) legitimately have no controls; a blank page
    // has neither text nor controls.
    const rendered = Boolean(page.root) && page.text >= 40 && (page.controls >= 1 || page.text >= 200) && page.active === labels[index];
    results.push({ page: labels[index], rendered, ...page });
  }

  for (const row of results) {
    console.log((row.rendered ? "ok   " : "FAIL ") + row.page.padEnd(12) + " text=" + String(row.text).padStart(4) + " controls=" + String(row.controls).padStart(2) + "  " + row.sample);
  }
  // Report the count itself: counting the log lines from outside is a guess that
  // breaks the moment one page prints a different shape.
  console.log("check-pages: " + results.length + " pages rendered");
  const blank = results.filter((row) => !row.rendered).map((row) => row.page);
  if (blank.length) problems.push("blank pages: " + blank.join(", "));
} catch (error) {
  problems.push(String(error instanceof Error ? error.message : error).slice(0, 300));
} finally {
  try { await app.close(); } catch { /* already gone */ }
  clearTimeout(deadline);
}

if (problems.length) {
  console.error("check-pages: FAILED");
  for (const problem of problems.slice(0, 6)) console.error("  " + problem);
  process.exit(1);
}
console.log("check-pages: every sidebar page renders");
