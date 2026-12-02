import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";

// A byte cut can land inside a line, and the half line then reads like a whole one.
// truncated says the file continues; last_line_partial says the last line does too.

const root = mkdtempSync(join(tmpdir(), "hymnix-partial-probe-"));
configureTools(root);
writeFileSync(join(root, "big.txt"), ("x".repeat(98) + "\n").repeat(4000), "utf8");
writeFileSync(join(root, "small.txt"), "hello\nworld\n", "utf8");

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const big = await callLocalTool("fs.read", { path: "big.txt" });
const small = await callLocalTool("fs.read", { path: "small.txt" });

check("the big read ran", big.ok, String(big.error));
check("it says the file continues", Boolean(big.ok) && big.result.truncated === true, String(big.ok && big.result.truncated));
check("and that the last line does too", Boolean(big.ok) && big.result.last_line_partial === true, JSON.stringify(big.ok ? big.result.last_line_partial : null));
check("with a notice", Boolean(big.ok) && /last line is only its beginning/.test(String(big.result.notice)), String(big.ok && big.result.notice).slice(0, 80));
check("a small file carries neither", Boolean(small.ok) && small.result.last_line_partial === undefined && small.result.notice === undefined);

rmSync(root, { recursive: true, force: true });
console.log("READPARTIAL " + JSON.stringify({ ok: problems.length === 0, problems, partial: big.ok ? big.result.last_line_partial : null, notice: big.ok ? String(big.result.notice).slice(0, 90) : null }));
process.exit(problems.length ? 1 : 0);
