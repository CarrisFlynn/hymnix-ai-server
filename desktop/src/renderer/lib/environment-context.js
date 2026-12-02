/**
 * What the machine looks like, in the prompt.
 *
 * A model that does not know the workspace root guesses absolute paths, and every
 * guess is wrong in a way that reads as a tool failure. DSH and Codex both put an
 * environment block in front of the model (working directory, platform, shell); this
 * is the same fact, stated once, where the tools are described.
 */

/** "win32" reads as "Windows" to a reader; anything else is written as it is. */
function platformName(platform) {
  const value = String(platform || "").toLowerCase();
  if (value === "win32") return "Windows";
  if (value === "darwin") return "macOS";
  if (value === "linux") return "Linux";
  return value || "unknown";
}

/** The exact line the model receives; empty when there is nothing true to say. */
export function environmentContextText(input = {}) {
  const root = String(input.root || "").trim();
  const platform = platformName(input.platform);
  const shell = String(input.shell || (String(input.platform || "").toLowerCase() === "win32" ? "cmd.exe" : "/bin/sh")).trim();
  if (!root) return "";
  return "Environment: " + platform + " · shell " + shell + " · workspace " + root + ". File tools take paths relative to this root and shell.run starts there; use an absolute path only when you mean a file outside it.";
}
