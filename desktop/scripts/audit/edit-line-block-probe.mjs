import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";

// DSH's patch applier (dsh-fs-patch, adapted from Codex seek_sequence.rs) matches a
// block of lines under four passes: exact, trailing whitespace trimmed, both ends
// trimmed, then trimmed Unicode punctuation mapped to ASCII. fs.edit only tolerated
// line endings, so a find copied from a display that hides trailing spaces came back
// find_not_present. This probe runs the real handler on real files and checks the
// fallback, the pass it names, and that nothing else moved.

const root = mkdtempSync(join(tmpdir(), "hymnix-edit-block-probe-"));
configureTools(root);
const write = (name, body) => writeFileSync(join(root, name), body, "utf8");
const read = (name) => readFileSync(join(root, name), "utf8");
const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

write("spaces.ts", "const a = 1;\nconst b = 2;\nconst c = 3;\n");
write("indent.ts", "function f() {\n    first();\n    second();\n}\n");
write("doc.md", "He said \u201Chi\u201D \u2014 done.\n");
write("dup.txt", "a();\nb();\na();  \n");
write("crlf.txt", "a\r\nb   \r\nc\r\n");
write("tail.txt", "x\nlast  ");

for (const name of ["spaces.ts", "indent.ts", "doc.md", "dup.txt", "crlf.txt", "tail.txt"]) await callLocalTool("fs.read", { path: name });

const spaces = await callLocalTool("fs.edit", { path: "spaces.ts", find: "const b = 2;   \nconst c = 3;", replace: "const b = 22;\nconst c = 33;" });
check("hidden trailing spaces match", spaces.ok, spaces.ok ? "" : String(spaces.error));
check("and the pass is named", spaces.ok && spaces.result.matched === "line_block" && spaces.result.pass === "trailing_whitespace", JSON.stringify(spaces.ok ? { matched: spaces.result.matched, pass: spaces.result.pass } : null));
check("and the file is what was asked for", read("spaces.ts") === "const a = 1;\nconst b = 22;\nconst c = 33;\n", JSON.stringify(read("spaces.ts")));

const indent = await callLocalTool("fs.edit", { path: "indent.ts", find: "  first();\n  second();", replace: "  first();\n  second();\n  third();" });
check("indentation that differs still matches", indent.ok && indent.result.pass === "trimmed", JSON.stringify(indent.ok ? indent.result.pass : indent.error));

const punctuation = await callLocalTool("fs.edit", { path: "doc.md", find: 'He said "hi" - done.', replace: 'He said "hello" - done.' });
check("typographic punctuation is mapped", punctuation.ok && punctuation.result.pass === "punctuation", JSON.stringify(punctuation.ok ? punctuation.result.pass : punctuation.error));

const exact = await callLocalTool("fs.edit", { path: "spaces.ts", find: "const a = 1;", replace: "const a = 0;" });
check("an exact match is still exact", exact.ok && exact.result.matched === undefined, JSON.stringify(exact.ok ? exact.result.matched : null));

const ambiguous = await callLocalTool("fs.edit", { path: "dup.txt", find: "a();   ", replace: "z();" });
check("two blocks that differ only by spaces stay ambiguous", ambiguous.ok === false && ambiguous.error === "find_not_unique", String(ambiguous.error));

const crlf = await callLocalTool("fs.edit", { path: "crlf.txt", find: "b\r\nc", replace: "b2\nc2" });
check("a CRLF file stays CRLF", crlf.ok && read("crlf.txt") === "a\r\nb2\r\nc2\r\n", JSON.stringify(read("crlf.txt")));

const tail = await callLocalTool("fs.edit", { path: "tail.txt", find: "last   ", replace: "LAST" });
check("no final newline is invented", tail.ok && read("tail.txt") === "x\nLAST", JSON.stringify(read("tail.txt")));

const crlfText = read("crlf.txt");
rmSync(root, { recursive: true, force: true });

console.log("EDITBLOCK " + JSON.stringify({
  ok: problems.length === 0,
  problems,
  passes: [spaces.ok ? spaces.result.pass : null, indent.ok ? indent.result.pass : null, punctuation.ok ? punctuation.result.pass : null],
  ambiguous: ambiguous.error,
  crlfKept: crlfText === "a\r\nb2\r\nc2\r\n",
}));
process.exit(problems.length ? 1 : 0);
