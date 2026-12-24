/** Verify the installed Claude Code CLI really launches in a PTY through the Windows shim. */
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { spawn } from "node-pty";
import { pickRunnable, launchArgv } from "../../src/main/launcher.ts";
let rows = [];
try {
  rows = execFileSync("where.exe", ["claude"], { encoding: "utf8", windowsHide: true }).split(/\r?\n/).filter(Boolean);
} catch { /* where.exe exits 1 when the optional Claude Code CLI is not installed */ }
const exe = rows.length ? pickRunnable(rows) : null;
if (!exe || !/\.cmd$/i.test(exe)) {
  console.log("CLAUDE_PTY " + JSON.stringify({ ok: true, skipped: true, reason: "claude_not_installed" }));
  process.exit(0);
}
const argv = launchArgv(exe, ["--version"]);
const configDir = resolve(process.cwd(), ".hx-claude-config");
mkdirSync(configDir, { recursive: true });
const pty = spawn(argv[0], argv.slice(1), { cols: 120, rows: 20, cwd: process.cwd(), env: { ...process.env, CLAUDE_CONFIG_DIR: configDir } });
let out = "";
const done = (code) => {
  const ok = out.includes("Claude Code");
  try { rmSync(configDir, { recursive: true, force: true }); } catch { /* best effort */ }
  console.log("CLAUDE_PTY " + JSON.stringify({ ok, code, exe, firstLine: out.split(/\r?\n/).find((line) => line.trim())?.trim().slice(0, 120) }));
  process.exit(ok && code === 0 ? 0 : 1);
};
pty.onData((data) => { out += data; });
pty.onExit(({ exitCode }) => done(exitCode));
setTimeout(() => { try { pty.kill(); } catch {} console.error("CLAUDE_PTY_TIMEOUT"); process.exit(2); }, 20000);

