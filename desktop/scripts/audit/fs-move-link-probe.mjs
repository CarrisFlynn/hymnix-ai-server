import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";

// fs.move resolved both paths, so moving a link renamed the folder behind it and left
// the link dangling. The entry is what moves; the target stays where it is.

const root = mkdtempSync(join(tmpdir(), "hymnix-move-probe-"));
configureTools(root);
mkdirSync(join(root, "real"), { recursive: true });
writeFileSync(join(root, "real", "a.txt"), "x", "utf8");
symlinkSync(join(root, "real"), join(root, "linked"), "junction");

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const moved = await callLocalTool("fs.move", { from: "linked", to: "moved" });
check("the move answered", moved.ok, String(moved.error));
check("it moved a link", Boolean(moved.ok) && moved.result.kind === "link", JSON.stringify(moved.ok ? moved.result : null));
check("the folder stayed", existsSync(join(root, "real", "a.txt")));
check("the link is renamed", existsSync(join(root, "moved")) && !existsSync(join(root, "linked")));

rmSync(root, { recursive: true, force: true });
console.log("MOVELINK " + JSON.stringify({ ok: problems.length === 0, problems, kind: moved.ok ? moved.result.kind : null }));
process.exit(problems.length ? 1 : 0);
