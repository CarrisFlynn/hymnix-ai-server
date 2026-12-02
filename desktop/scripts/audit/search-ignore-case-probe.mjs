import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";

// ignore_case for literal searches: TODO finds todo. A regex is refused rather than
// folded, because lowercasing a pattern would turn \D into \d.

const root = mkdtempSync(join(tmpdir(), "hymnix-case-probe-"));
mkdirSync(join(root, "src"), { recursive: true });
writeFileSync(join(root, "src", "a.ts"), "// TODO: one\n// todo: two\n// Todo: three\n", "utf8");
configureTools(root);

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const strict = await callLocalTool("repo.search", { q: "TODO" });
const loose = await callLocalTool("repo.search", { q: "TODO", ignore_case: true });
const refused = await callLocalTool("repo.search", { q: "\\w+", regex: true, ignore_case: true });

check("the case-sensitive search finds one", strict.ok && strict.result.count === 1, JSON.stringify(strict.ok && strict.result.count));
check("ignore_case finds three", loose.ok && loose.result.count === 3, JSON.stringify(loose.ok && loose.result.count));
check("regex plus ignore_case is refused", refused.ok === false && /ignore_case_literal_only/.test(String(refused.error)), String(refused.error));

rmSync(root, { recursive: true, force: true });
console.log("IGNORECASE " + JSON.stringify({ ok: problems.length === 0, problems, strict: strict.ok ? strict.result.count : null, loose: loose.ok ? loose.result.count : null }));
process.exit(problems.length ? 1 : 0);
