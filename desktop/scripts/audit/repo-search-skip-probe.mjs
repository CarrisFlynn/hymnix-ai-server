import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";

// ripgrep — the engine behind DSH's grep — answers a 2 MB log and ignores binary
// files. Our loop dropped anything over 1 MB with no word and matched NUL-filled files
// as text, so "not found" could mean "never opened". This probe checks the counters,
// the notice and the truncation flag the model actually receives.

const root = mkdtempSync(join(tmpdir(), "hymnix-search-skip-probe-"));
configureTools(root);
const write = (name, body) => { const target = join(root, name); mkdirSync(join(target, ".."), { recursive: true }); writeFileSync(target, body); };
const filler = "x".repeat(1023) + "\n";

write("big.log", filler.repeat(1100) + "needle at the end\n");
write("blob.png", Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x00]), Buffer.from("needle in a picture\n", "utf8")]));
write("real.txt", "needle here\n");

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const found = await callLocalTool("repo.search", { q: "needle" });
const result = found.ok ? found.result : {};
check("the search ran", found.ok, String(found.error));
check("only the text file matched", JSON.stringify(result.results ? result.results.map((hit) => hit.rel) : null) === JSON.stringify(["real.txt"]), JSON.stringify(result.results && result.results.map((hit) => hit.rel)));
check("the big file is counted", result.skipped && result.skipped.large === 1, JSON.stringify(result.skipped));
check("the binary file is counted", result.skipped && result.skipped.binary === 1, JSON.stringify(result.skipped));
check("the answer admits it is partial", result.truncated === true, String(result.truncated));
check("scanned counts what was read", result.scanned === 1, String(result.scanned));
check("the notice says how big is too big", /larger than 1 MB/.test(String(result.notice)) && /fs\.read/.test(String(result.notice)), String(result.notice || "").slice(0, 120));
check("the notice names the binary skip", /binary file/.test(String(result.notice)), String(result.notice || "").slice(0, 160));

const clean = await callLocalTool("repo.search", { q: "needle", include: "*.txt" });
const cleanResult = clean.ok ? clean.result : {};
check("a clean search reports zeros", JSON.stringify(cleanResult.skipped) === JSON.stringify({ large: 0, binary: 0, unreadable: 0 }), JSON.stringify(cleanResult.skipped));
check("and is not marked partial", cleanResult.truncated === false && cleanResult.notice === undefined, String(cleanResult.truncated));

rmSync(root, { recursive: true, force: true });

console.log("SEARCHSKIP " + JSON.stringify({
  ok: problems.length === 0,
  problems,
  hits: result.results && result.results.map((hit) => hit.rel),
  skipped: result.skipped,
  truncated: result.truncated,
  scanned: result.scanned,
}));
process.exit(problems.length ? 1 : 0);
