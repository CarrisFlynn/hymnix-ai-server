import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";

// fs.read used to answer "ask for a range" and then slice that range out of the first
// 200 KB, so a line deep inside a big file could never be read. This probe builds a
// 3 MB log, asks for a range at line 50,000, and checks that the window is real.

const root = mkdtempSync(join(tmpdir(), "hymnix-read-probe-"));
configureTools(root);
const rows = Array.from({ length: 60_000 }, (_, index) => "line " + String(index + 1).padStart(6, "0") + " " + "x".repeat(40)).join("\n") + "\n";
writeFileSync(join(root, "big.log"), rows, "utf8");
writeFileSync(join(root, "small.ts"), "one\ntwo\nthree\n", "utf8");

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const deep = await callLocalTool("fs.read", { path: "big.log", start: 50_000, lines: 3, numbered: true });
check("range read answered", deep.ok, deep.ok ? "" : String(deep.error));
const deepResult = deep.ok ? deep.result : {};
check("window marked", deepResult.windowed === true, String(deepResult.windowed));
check("reached line 50000", /^50000\s+line 050000 /m.test(String(deepResult.text || "")), String(deepResult.text || "").slice(0, 40));
check("returned three lines", deepResult.returned === 3, String(deepResult.returned));
check("total stays unknown when the window filled", deepResult.totalLines === null, String(deepResult.totalLines));
check("truncated flagged", deepResult.truncated === true);

const tail = await callLocalTool("fs.read", { path: "big.log", start: 59_998, lines: 10 });
const tailResult = tail.ok ? tail.result : {};
check("tail reached the end", tailResult.totalLines === 60000, String(tailResult.totalLines));
check("last line present", /line 060000/.test(String(tailResult.text || "")));
check("no phantom trailing line", tailResult.returned === 3, String(tailResult.returned));

const whole = await callLocalTool("fs.read", { path: "big.log" });
const wholeResult = whole.ok ? whole.result : {};
check("no range still head-truncates and says so", wholeResult.truncated === true);

const small = await callLocalTool("fs.read", { path: "small.ts", start: 2, lines: 2, numbered: true });
const smallResult = small.ok ? small.result : {};
check("small file keeps the old path", smallResult.windowed === undefined && smallResult.text === "2\ttwo\n3\tthree" && smallResult.totalLines === 3, JSON.stringify({ w: smallResult.windowed, t: smallResult.text, n: smallResult.totalLines }));

rmSync(root, { recursive: true, force: true });

console.log("READWINDOW " + JSON.stringify({
  ok: problems.length === 0,
  problems,
  deep: { returned: deepResult.returned, totalLines: deepResult.totalLines, truncated: deepResult.truncated },
  tail: { returned: tailResult.returned, totalLines: tailResult.totalLines },
}));
process.exit(problems.length ? 1 : 0);
