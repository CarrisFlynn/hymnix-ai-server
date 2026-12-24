import test from "node:test";
import assert from "node:assert/strict";
import { pickRunnable, launchArgv } from "../src/main/launcher.ts";

test("Windows npm shims prefer the runnable .cmd over the extensionless sh file", () => {
  const files = new Set(["C:\\Users\\me\\AppData\\Roaming\\npm\\claude", "C:\\Users\\me\\AppData\\Roaming\\npm\\claude.cmd"]);
  const exists = (path) => files.has(path);
  assert.equal(pickRunnable(["C:\\Users\\me\\AppData\\Roaming\\npm\\claude", "C:\\Users\\me\\AppData\\Roaming\\npm\\claude.cmd"], "win32", exists), "C:\\Users\\me\\AppData\\Roaming\\npm\\claude.cmd");
  assert.equal(pickRunnable(["C:\\Users\\me\\AppData\\Roaming\\npm\\claude"], "win32", exists), null, "an extensionless sh shim is not runnable by CreateProcess");
});

test("Windows .cmd launchers run through cmd.exe /c", () => {
  const argv = launchArgv("C:\\Users\\me\\AppData\\Roaming\\npm\\claude.cmd", [], "win32", "cmd.exe");
  assert.deepEqual(argv, ["cmd.exe", "/d", "/c", "C:\\Users\\me\\AppData\\Roaming\\npm\\claude.cmd"]);
  const withArgs = launchArgv("C:\\Program Files\\Claude\\claude.cmd", ["--resume", "session one"], "win32", "cmd.exe");
  assert.deepEqual(withArgs, ["cmd.exe", "/d", "/c", "C:\\Program Files\\Claude\\claude.cmd", "--resume", "session one"]);
  assert.deepEqual(launchArgv("claude", [], "win32"), ["claude"]);
  assert.deepEqual(launchArgv("/usr/local/bin/claude", [], "linux"), ["/usr/local/bin/claude"]);
});


