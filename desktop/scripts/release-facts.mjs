/**
 * The release facts, measured rather than remembered.
 *
 * Four documents used to quote the same counts, and every batch moved them while the
 * prose stayed behind. The counts now live in one generated file, `docs/facts.json`,
 * and the documents point at it instead of copying numbers that go stale.
 *
 *   pnpm facts          rewrite docs/facts.json
 *   pnpm facts --check  fail when it is out of date (used by pnpm check)
 */
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(process.cwd(), "..");
const target = join(root, "docs", "facts.json");
const checkOnly = process.argv.includes("--check");

function run(command, args, cwd) {
  const shell = process.platform === "win32";
  return execFileSync(command, args, { cwd, encoding: "utf8", timeout: 900_000, shell, maxBuffer: 64 * 1024 * 1024 });
}

function javascriptTests() {
  const result = spawnSync("pnpm", ["test"], {
    cwd: process.cwd(), encoding: "utf8", timeout: 900_000, shell: process.platform === "win32", maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const detail = String(result.stdout || "") + "\n" + String(result.stderr || "");
    console.error("pnpm test failed (status " + result.status + "):\n" + detail.slice(-8000));
    throw new Error("pnpm test failed with status " + result.status);
  }
  let total = 0;
  for (const match of String(result.stdout || "").matchAll(/tests (\d+)/g)) total += Number(match[1]);
  return total;
}

function pythonTests() {
  // unittest writes its report to stderr, so stdout alone never carries the count.
  const result = spawnSync("python", ["-m", "unittest", "discover", "-s", "tests", "-t", ".", "-p", "test_*.py"], {
    cwd: join(root, "server"), encoding: "utf8", timeout: 300_000, shell: process.platform === "win32",
  });
  const match = /Ran (\d+) tests?/.exec(String(result.stdout || "") + String(result.stderr || ""));
  if (!match) throw new Error("python tests did not report a count");
  return Number(match[1]);
}

function ensureDevBundle() {
  // check-tools reads the hook the dev build injects; a production build removes it.
  const dir = join(process.cwd(), "dist", "renderer", "assets");
  try {
    const names = readdirSync(dir);
    for (const name of names) {
      if (name.endsWith(".js") && readFileSync(join(dir, name), "utf8").includes("__hymnixDev")) return;
    }
  } catch { /* no bundle yet */ }
  run("pnpm", ["run", "build:dev"], process.cwd());
}

function offeredTools() {
  ensureDevBundle();
  const out = run("node", ["scripts/check-tools.mjs"], process.cwd());
  const match = /offered (\d+) tools/.exec(out);
  if (!match) throw new Error("check-tools did not report a count: " + out.slice(-300));
  return Number(match[1]);
}

function listLength(file, name) {
  const source = readFileSync(join(process.cwd(), file), "utf8");
  const block = new RegExp("const " + name + " = \\[([\\s\\S]*?)\\];").exec(source);
  if (!block) throw new Error(name + " not found in " + file);
  return [...block[1].matchAll(/"[^"]+"/g)].length;
}

function renderedPages() {
  ensureDevBundle();
  const out = run("node", ["scripts/check-pages.mjs"], process.cwd());
  const reported = /check-pages: (\d+) pages rendered/.exec(out);
  if (!reported) throw new Error("check-pages did not report a count: " + out.slice(-200));
  return Number(reported[1]);
}

const facts = {
  jsTests: javascriptTests(),
  pythonTests: pythonTests(),
  tools: offeredTools(),
  fastProbes: listLength("scripts/audit/run-all.mjs", "FAST"),
  uiProbes: listLength("scripts/check-probes-ui.mjs", "PROBES"),
  pages: renderedPages(),
};

const serialized = JSON.stringify(facts, null, 1) + "\n";
let current = "";
try { current = readFileSync(target, "utf8"); } catch { current = ""; }

function sameFacts(stored, measured) {
  if (!stored || typeof stored !== "object") return false;
  const keys = Object.keys(measured);
  if (Object.keys(stored).length !== keys.length) return false;
  return keys.every((key) => stored[key] === measured[key]);
}

if (checkOnly) {
  let stored = null;
  try { stored = JSON.parse(current); } catch { stored = null; }
  if (!sameFacts(stored, facts)) {
    console.error("facts: docs/facts.json is out of date — run pnpm facts");
    console.error("  file: " + current.replace(/\s+/g, " ").trim());
    console.error("  real: " + serialized.replace(/\s+/g, " ").trim());
    process.exit(1);
  }
  console.log("facts: " + JSON.stringify(facts));
} else {
  writeFileSync(target, serialized, "utf8");
  console.log("facts: wrote docs/facts.json " + JSON.stringify(facts));
}