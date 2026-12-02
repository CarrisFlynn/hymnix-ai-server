import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";

// whole_word keeps a short identifier search useful: "id" no longer matches inside
// "width". A regex already has \b, so asking for both is refused rather than ignored.

const root = mkdtempSync(join(tmpdir(), "hymnix-whole-probe-"));
mkdirSync(join(root, "src"), { recursive: true });
writeFileSync(join(root, "src", "a.ts"), "const width = 1;\nconst id = 2;\n", "utf8");
configureTools(root);

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const loose = await callLocalTool("repo.search", { q: "id" });
const strict = await callLocalTool("repo.search", { q: "id", whole_word: true });
const both = await callLocalTool("repo.search", { q: "id", regex: true, whole_word: true });

check("the loose search sees both lines", loose.ok && loose.result.count === 2, JSON.stringify(loose.ok && loose.result.count));
check("the whole-word search sees one", strict.ok && strict.result.count === 1, JSON.stringify(strict.ok && strict.result.count));
check("and it is the identifier line", strict.ok && strict.result.results[0].text === "const id = 2;", JSON.stringify(strict.ok && strict.result.results));
check("regex plus whole_word is refused", both.ok === false && /whole_word_literal_only/.test(String(both.error)), String(both.error));

rmSync(root, { recursive: true, force: true });
console.log("WHOLEWORD " + JSON.stringify({ ok: problems.length === 0, problems, loose: loose.ok ? loose.result.count : null, strict: strict.ok ? strict.result.count : null }));
process.exit(problems.length ? 1 : 0);
