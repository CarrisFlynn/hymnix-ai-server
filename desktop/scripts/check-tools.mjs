/**
 * Every local tool this app offers must actually reach the model.
 *
 * This gate exists because it did not: loadTools() was never called, so the
 * renderer's tool list stayed empty and fs.*, shell.run, term.*, repo.*, web.fetch
 * and test.run were silently never offered — the app looked fine, every page
 * rendered, and the agent simply had no hands. A page smoke cannot see that, and
 * neither can the main process (its registry was always correct), so this opens the
 * built renderer and reads the list the model would be given.
 *
 *   pnpm build:dev && node scripts/check-tools.mjs
 */
import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { rmSync } from "node:fs";

/** Tools a coding turn must be able to call. */
const REQUIRED = ["fs.read", "fs.write", "fs.edit", "patch.apply", "shell.run", "term.start", "repo.search", "repo.glob", "repo.tree", "web.fetch", "test.run", "schedule.create", "schedule.list", "schedule.view", "schedule.edit", "access.request"];

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-check-tools");
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const deadline = setTimeout(() => {
  console.error("check-tools: the app did not answer in 150s");
  process.exit(1);
}, 150_000);
deadline.unref?.();

rmSync(profile, { recursive: true, force: true });
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
const problems = [];
let names = [];
try {
  const win = await app.firstWindow();
  win.on("pageerror", (error) => problems.push("pageerror: " + String(error).split("\n")[0].slice(0, 200)));
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120_000 });
  // The list is fetched from the main process after mount; wait for it to settle.
  for (let attempt = 0; attempt < 40; attempt += 1) {
    names = await win.evaluate(() => window.__hymnixDev.toolNames());
    if (REQUIRED.every((name) => names.includes(name))) break;
    await win.waitForTimeout(250);
  }
  console.log("check-tools: the model is offered " + names.length + " tools");
  const missing = REQUIRED.filter((name) => !names.includes(name));
  if (missing.length) problems.push("not offered to the model: " + missing.join(", "));
  const duplicates = names.filter((name, index) => names.indexOf(name) !== index);
  if (duplicates.length) problems.push("offered twice, so one of them is shadowed: " + [...new Set(duplicates)].join(", "));
} catch (error) {
  problems.push(String(error instanceof Error ? error.message : error).slice(0, 300));
} finally {
  try { await app.close(); } catch { /* already gone */ }
  clearTimeout(deadline);
}

if (problems.length) {
  console.error("check-tools: FAILED");
  for (const problem of problems.slice(0, 6)) console.error("  " + problem);
  process.exit(1);
}
console.log("check-tools: every required local tool is offered");
