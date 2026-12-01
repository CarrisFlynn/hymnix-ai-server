import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";
import { describeToolFailure } from "../../src/main/tool-errors.ts";

// A single fs.write call carries at most 256 KB, and there was no way to add to a
// file, so a model that had to produce a bigger one could only fail. DSH's write has
// no such ceiling; the chunking answer is this append mode, which still obeys the
// read-before-write rule.

const root = mkdtempSync(join(tmpdir(), "hymnix-append-probe-"));
configureTools(root);
const chunk = "y".repeat(200 * 1024);

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const first = await callLocalTool("fs.write", { path: "big.txt", content: chunk });
const second = await callLocalTool("fs.write", { path: "big.txt", content: chunk, append: true });
const third = await callLocalTool("fs.write", { path: "big.txt", content: chunk, append: true });
check("three chunks are accepted", first.ok && second.ok && third.ok, [first.error, second.error, third.error].filter(Boolean).join(","));
check("the answer counts the whole file", third.ok && third.result.total_bytes === 600 * 1024, JSON.stringify(third.ok ? third.result : null));
check("the file really is that big", statSync(join(root, "big.txt")).size === 600 * 1024, String(statSync(join(root, "big.txt")).size));
check("the bytes are in order", readFileSync(join(root, "big.txt"), "utf8").slice(0, 4) === "yyyy", "prefix");

writeFileSync(join(root, "unread.txt"), "keep\n", "utf8");
const blind = await callLocalTool("fs.write", { path: "unread.txt", content: "more\n", append: true });
check("an unread target is refused", blind.ok === false && blind.error === "fs_not_observed", String(blind.error));
check("and it was not touched", readFileSync(join(root, "unread.txt"), "utf8") === "keep\n", "content");

const tooBig = await callLocalTool("fs.write", { path: "one-shot.txt", content: "z".repeat(256 * 1024 + 1) });
const described = describeToolFailure(String(tooBig.error || ""));
check("one oversized chunk is refused", tooBig.ok === false && tooBig.error === "content_too_large", String(tooBig.error));
check("the hint teaches the chunking", /append: true/.test(String(described.hint || "")), String(described.hint || ""));

rmSync(root, { recursive: true, force: true });

console.log("APPEND " + JSON.stringify({
  ok: problems.length === 0,
  problems,
  total: third.ok ? third.result.total_bytes : null,
  blind: blind.error,
  hint: String(described.hint || "").slice(0, 60),
}));
process.exit(problems.length ? 1 : 0);
