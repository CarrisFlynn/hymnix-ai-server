import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";

// The line window in fs.read cut a long line with slice(0, room), counting UTF-16
// units: a minified bundle or a long data line could lose the other half of an emoji
// and hand a lone surrogate to the model. It shares the character-boundary cut now.

const root = mkdtempSync(join(tmpdir(), "hymnix-window-probe-"));
configureTools(root);
writeFileSync(join(root, "wide.txt"), "x" + "😀".repeat(150_000) + "\n", "utf8");

const loneSurrogate = (text) => {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
    }
    if (code >= 0xdc00 && code <= 0xdfff) {
      const previous = text.charCodeAt(index - 1);
      if (!(previous >= 0xd800 && previous <= 0xdbff)) return true;
    }
  }
  return false;
};

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const read = await callLocalTool("fs.read", { path: "wide.txt", start: 1, lines: 1 });
const text = read.ok ? String(read.result.text) : "";
check("the read ran", read.ok, String(read.error));
check("the window says it clipped", Boolean(read.ok) && read.result.clipped === true, String(read.ok && read.result.clipped));
check("no half character survives", read.ok && loneSurrogate(text) === false, String(text.length));
check("the window kept its budget", text.length >= 204_798 && text.length <= 204_800, String(text.length));

rmSync(root, { recursive: true, force: true });
console.log("WINDOWBOUND " + JSON.stringify({ ok: problems.length === 0, problems, length: text.length }));
process.exit(problems.length ? 1 : 0);
