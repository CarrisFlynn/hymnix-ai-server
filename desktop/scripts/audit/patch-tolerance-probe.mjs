import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";

// fs.edit already matches whole lines after ignoring what a display hides (the four
// passes DSH's patch applier takes from Codex seek_sequence.rs); patch.apply was still
// exact-only, so one trailing space in one file failed a whole multi-file patch. This
// probe runs the transaction end to end, including the all-or-nothing rule.

const root = mkdtempSync(join(tmpdir(), "hymnix-patch-tol-probe-"));
configureTools(root);
const write = (name, body) => { const target = join(root, name); mkdirSync(join(target, ".."), { recursive: true }); writeFileSync(target, body, "utf8"); };
const read = (name) => readFileSync(join(root, name), "utf8");

write("a.ts", "const a = 1;\n");
write("b.ts", "first();\nsecond();\n");
write("dup.ts", "a();\nb();\na();  \n");
for (const name of ["a.ts", "b.ts", "dup.ts"]) await callLocalTool("fs.read", { path: name });

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const patched = await callLocalTool("patch.apply", {
  edits: [
    { path: "a.ts", find: "const a = 1;", replace: "const a = 2;" },
    { path: "b.ts", find: "first();   \nsecond();", replace: "first();\nsecond();\nthird();" },
  ],
});
check("the patch applied", patched.ok, String(patched.error));
check("the exact row is plain", patched.ok && patched.result.applied[0].matched === undefined, JSON.stringify(patched.ok ? patched.result.applied[0] : null));
check("the tolerant row names its pass", patched.ok && patched.result.applied[1].matched === "line_block" && patched.result.applied[1].pass === "trailing_whitespace", JSON.stringify(patched.ok ? patched.result.applied[1] : null));
check("both files are what was asked for", read("a.ts") === "const a = 2;\n" && read("b.ts") === "first();\nsecond();\nthird();\n", JSON.stringify([read("a.ts"), read("b.ts")]));

const before = read("a.ts");
const missing = await callLocalTool("patch.apply", {
  edits: [
    { path: "a.ts", find: "const a = 2;", replace: "const a = 3;" },
    { path: "b.ts", find: "not in this file", replace: "x" },
  ],
});
check("a missing block fails the patch", missing.ok === false && missing.error === "find_not_present", String(missing.error));
check("and nothing was written", read("a.ts") === before, read("a.ts"));

const ambiguous = await callLocalTool("patch.apply", {
  edits: [{ path: "dup.ts", find: "a();   ", replace: "z();" }],
});
check("an ambiguous block is refused", ambiguous.ok === false && ambiguous.error === "find_not_unique", String(ambiguous.error));
check("and its file is untouched", read("dup.ts") === "a();\nb();\na();  \n", read("dup.ts"));

rmSync(root, { recursive: true, force: true });

console.log("PATCHTOL " + JSON.stringify({
  ok: problems.length === 0,
  problems,
  applied: patched.ok ? patched.result.applied.map((row) => ({ path: row.path, pass: row.pass || "exact" })) : null,
  missing: missing.error,
  ambiguous: ambiguous.error,
}));
process.exit(problems.length ? 1 : 0);
