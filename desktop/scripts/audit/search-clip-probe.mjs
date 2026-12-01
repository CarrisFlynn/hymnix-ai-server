import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";

// hit.text is a preview capped at 300 characters. It used to be cut with nothing to
// show the line continued, so a model reading it as the whole line concluded the rest
// of the code was missing. The cut is now visible in the text and in a field.

const root = mkdtempSync(join(tmpdir(), "hymnix-clip-probe-"));
configureTools(root);
const write = (name, body) => { const target = join(root, name); mkdirSync(join(target, ".."), { recursive: true }); writeFileSync(target, body, "utf8"); };

write("long.ts", "const needle = 1; " + "x".repeat(400) + "\n");
write("short.ts", "const needle = 2;\n");

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const found = await callLocalTool("repo.search", { q: "needle" });
const hits = found.ok ? found.result.results : [];
const long = hits.find((hit) => hit.rel === "long.ts");
const short = hits.find((hit) => hit.rel === "short.ts");
check("the long hit is marked", Boolean(long && long.clipped === true), JSON.stringify(long && long.clipped));
check("and ends in an ellipsis", Boolean(long && long.text.endsWith("…")), String(long && long.text.slice(-5)));
check("it is capped at 301 characters", Boolean(long && long.text.length === 301), String(long && long.text.length));
check("the short hit is not marked", Boolean(short) && short.clipped === undefined, JSON.stringify(short && short.clipped));
check("and is exact", Boolean(short && short.text === "const needle = 2;"), JSON.stringify(short && short.text));

const blocked = await callLocalTool("repo.search", { q: "needle", include: "long.ts", context: 1, blocks: true });
const block = blocked.ok ? (blocked.result.blocks || [])[0] : null;
check("a block with a cut line says so", Boolean(block && block.clipped === true), JSON.stringify(block && block.clipped));

rmSync(root, { recursive: true, force: true });

console.log("SEARCHCLIP " + JSON.stringify({ ok: problems.length === 0, problems, long: long ? { clipped: long.clipped, length: long.text.length } : null, shortClipped: short ? short.clipped : "missing" }));
process.exit(problems.length ? 1 : 0);
