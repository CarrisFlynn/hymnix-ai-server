import { existsSync } from "node:fs";

/** Prefer a runnable file on Windows: npm installs expose claude as both an extensionless sh script and claude.cmd. */
export function pickRunnable(candidates: string[], platform = process.platform, exists: (path: string) => boolean = existsSync): string | null {
  const existing = candidates.map((row) => row.trim()).filter((row) => row && exists(row));
  if (!existing.length) return null;
  if (platform === "win32") return existing.find((row) => /\.(?:exe|com|cmd|bat)$/i.test(row)) || null;
  return existing[0];
}

/** node-pty cannot CreateProcess a .cmd/.bat directly; cmd.exe /c handles the shim and quoting. */
export function launchArgv(executable: string, args: string[] = [], platform = process.platform, comspec = process.env.ComSpec || "cmd.exe"): string[] {
  if (platform === "win32" && /\.(?:cmd|bat)$/i.test(executable)) {
    return [comspec, "/d", "/c", executable, ...args];
  }
  return [executable, ...args];
}

