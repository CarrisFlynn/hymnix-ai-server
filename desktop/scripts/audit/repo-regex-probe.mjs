import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";

// DSH's grep hands the pattern to ripgrep, so alternation and anchors are ordinary
// there; repo.search only compared literal strings. This probe runs the real handler
// over real files and answers three questions: does a regex find what a literal
// cannot, is a refused construct reported as a pattern error, and does a hostile
// pattern come back instead of holding the turn.

const root = mkdtempSync(join(tmpdir(), "hymnix-regex-probe-"));
configureTools(root);
const write = (name, body) => { const target = join(root, name); mkdirSync(dirname(target), { recursive: true }); writeFileSync(target, body, "utf8"); };

write("app.ts", "const one = 1;\nasync function load() {}\nclass Store {}\nfunction plain() {}\n");
write("notes.md", "TODO: write docs\nTODOS are not markers\n// TODO again\n");
write("run.txt", "a".repeat(200) + "b\n");

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const typed = await callLocalTool("repo.search", { q: "^(async )?function |^class ", regex: true });
const typedResult = typed.ok ? typed.result : {};
check("a regex search ran", typed.ok, typed.ok ? "" : String(typed.error));
check("it found the declaration lines", JSON.stringify(typedResult.results ? typedResult.results.map((hit) => hit.line) : null) === JSON.stringify([2, 3, 4]), JSON.stringify(typedResult.results && typedResult.results.map((hit) => hit.line)));
check("it says the pattern was a regex", typedResult.regex && typedResult.regex.literal === false, JSON.stringify(typedResult.regex));

const literal = await callLocalTool("repo.search", { q: "^(async )?function |^class " });
check("the same text without regex finds nothing", literal.ok && literal.result.count === 0, JSON.stringify(literal.ok ? literal.result.count : literal.error));

const bounded = await callLocalTool("repo.search", { q: "\\bTODO\\b", regex: true });
const boundedResult = bounded.ok ? bounded.result : {};
check("word boundaries pick the marker, not TODOS", JSON.stringify(boundedResult.results ? boundedResult.results.map((hit) => hit.line) : null) === JSON.stringify([1, 3]), JSON.stringify(boundedResult.results && boundedResult.results.map((hit) => hit.line)));

const context = await callLocalTool("repo.search", { q: "^class ", regex: true, context: 1 });
const contextHit = context.ok ? context.result.results[0] : null;
check("context still comes back", contextHit && JSON.stringify(contextHit.before) === JSON.stringify(["async function load() {}"]), JSON.stringify(contextHit && contextHit.before));

const lookahead = await callLocalTool("repo.search", { q: "(?=load)", regex: true });
check("lookahead is refused by name", lookahead.ok === false && lookahead.error === "regex_unsupported", String(lookahead.error) + " " + String(lookahead.hint || "").slice(0, 60));

const backref = await callLocalTool("repo.search", { q: "(load)\\1", regex: true });
check("a backreference is refused by name", backref.ok === false && backref.error === "regex_unsupported", String(backref.error));

const broken = await callLocalTool("repo.search", { q: "[a-", regex: true });
check("a malformed class is a pattern error", broken.ok === false && broken.error === "regex_invalid", String(broken.error) + " " + String(broken.hint || "").slice(0, 60));

const huge = await callLocalTool("repo.search", { q: "a{0,900}", regex: true });
check("an oversized quantifier is refused", huge.ok === false && huge.error === "regex_too_complex", String(huge.error));

const started = performance.now();
const hostile = await callLocalTool("repo.search", { q: "(a+)+$", regex: true });
const elapsedMs = Math.round(performance.now() - started);
check("a backtracking bomb answers", hostile.ok, hostile.ok ? "" : String(hostile.error));
check("a backtracking bomb finds nothing in the run of a's", hostile.ok && hostile.result.count === 0, JSON.stringify(hostile.ok ? hostile.result.count : null));
check("and it answers in bounded time", elapsedMs < 2000, elapsedMs + "ms");

rmSync(root, { recursive: true, force: true });

console.log("REGEXSEARCH " + JSON.stringify({
  ok: problems.length === 0,
  problems,
  regexHits: typedResult.results && typedResult.results.length,
  literalHits: literal.ok ? literal.result.count : null,
  bounded: boundedResult.results && boundedResult.results.length,
  refused: [lookahead.error, backref.error, broken.error, huge.error],
  hostileMs: elapsedMs,
}));
process.exit(problems.length ? 1 : 0);
