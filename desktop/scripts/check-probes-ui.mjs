/**
 * The Electron behaviour probes, run as their own gate.
 *
 * pnpm check runs the fast node probes; those cannot see the UI, so a green check
 * said nothing about the renderer behaviours that once regressed (a title that did
 * not follow the conversation, a share button that ignored its checklist, tasks the
 * agent could not create). This runs the small Electron subset, serially, and fails
 * on the first one that does not answer.
 *
 *   pnpm build:dev && pnpm check:probes:ui
 */
import { spawn, spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const PROBES = [
  "session-title-probe.mjs",
  "share-steps-probe.mjs",
  "schedule-tool-probe.mjs",
  "target-probe.mjs",
  "pin-race-probe.mjs",
];

// The probes assume the desktop directory as their working directory: they resolve
// the app, dist and node_modules from it.
const cwd = resolve(process.cwd());

/** The probes talk to the dev hook; a production build strips it. */
function ensureDevBuild() {
  const dir = resolve(cwd, "dist", "renderer", "assets");
  try {
    for (const name of readdirSync(dir)) {
      if (name.endsWith(".js") && readFileSync(resolve(dir, name), "utf8").includes("__hymnixDev")) return true;
    }
  } catch { /* no bundle yet */ }
  console.log("probes:ui rebuilding the dev bundle (the hook is not in dist)");
  const built = spawnSync(process.platform === "win32" ? "pnpm.cmd" : "pnpm", ["run", "build:dev"], { cwd, stdio: "ignore", shell: process.platform === "win32" });
  return built.status === 0;
}
if (!ensureDevBuild()) { console.error("probes:ui could not build the dev bundle"); process.exit(1); }
let failed = 0;
for (const name of PROBES) {
  const started = Date.now();
  const code = await new Promise((done) => {
    const child = spawn(process.execPath, [join("scripts/audit", name)], { cwd, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (chunk) => { out += String(chunk); });
    child.stderr.on("data", (chunk) => { out += String(chunk); });
    child.on("exit", (status) => {
      const line = (out.trim().split("\n").filter(Boolean).pop() || "").slice(0, 140);
      console.log((status === 0 ? "ok   " : "FAIL ") + name.padEnd(26) + String(Date.now() - started).padStart(6) + "ms  " + line);
      done(status === 0 ? 0 : 1);
    });
  });
  failed += code;
}
console.log("probes:ui " + (PROBES.length - failed) + "/" + PROBES.length + " behaviour probes answered");
process.exitCode = failed ? 1 : 0;
