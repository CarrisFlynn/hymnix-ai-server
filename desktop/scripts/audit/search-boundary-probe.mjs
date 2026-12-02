import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";

// A preview is cut on a character boundary. slice(0, cap) counts UTF-16 units, so a
// cut could land between the halves of an emoji and leave a lone surrogate in the
// answer; DSH caps its previews by bytes while preserving UTF-8 boundaries.

const root = mkdtempSync(join(tmpdir(), "hymnix-bounds-probe-"));
configureTools(root);
const line = "needle " + "a".repeat(292) + "😀" + "b".repeat(40);
writeFileSync(join(root, "a.ts"), line + "\n", "utf8");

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

const found = await callLocalTool("repo.search", { q: "needle" });
const hit = found.ok ? (found.result.results || [])[0] : null;
check("the search ran", found.ok, String(found.error));
check("the preview is marked as cut", Boolean(hit) && hit.clipped === true, JSON.stringify(hit && hit.clipped));
check("it ends in an ellipsis", Boolean(hit) && hit.text.endsWith("…"), String(hit && hit.text.slice(-3)));
check("no half character survives", Boolean(hit) && loneSurrogate(hit.text) === false, hit ? String(hit.text.slice(-4).length) : "no hit");
check("the text stays within the cap", Boolean(hit) && hit.text.length <= 302, String(hit && hit.text.length));

rmSync(root, { recursive: true, force: true });
console.log("SEARCHBOUND " + JSON.stringify({ ok: problems.length === 0, problems, length: hit ? hit.text.length : null, tail: hit ? hit.text.slice(-4) : null }));
process.exit(problems.length ? 1 : 0);
