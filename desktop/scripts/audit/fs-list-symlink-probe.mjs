import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";

// fs.list details typed a junction "other" with no size, so the one field a caller uses
// to decide the next call said nothing. The type follows the link now, and the entry
// says it is a link.

const root = mkdtempSync(join(tmpdir(), "hymnix-list-probe-"));
mkdirSync(join(root, "real"), { recursive: true });
writeFileSync(join(root, "real", "a.txt"), "hello", "utf8");
writeFileSync(join(root, "plain.txt"), "hi", "utf8");
symlinkSync(join(root, "real"), join(root, "linked"), "junction");
symlinkSync(join(root, "real", "a.txt"), join(root, "alias.txt"), "file");
configureTools(root);

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const list = await callLocalTool("fs.list", { path: ".", details: true });
const rows = list.ok ? list.result.entries : [];
const byName = (name) => rows.find((row) => row.name === name) || {};

check("the listing ran", list.ok, String(list.error));
check("a directory link is a directory", byName("linked").type === "directory", JSON.stringify(byName("linked")));
check("and says it is a link", byName("linked").symlink === true, JSON.stringify(byName("linked")));
check("a file link is a file with its size", byName("alias.txt").type === "file" && byName("alias.txt").bytes === 5, JSON.stringify(byName("alias.txt")));
check("an ordinary file has no link flag", byName("plain.txt").symlink === undefined && byName("plain.txt").type === "file", JSON.stringify(byName("plain.txt")));

rmSync(root, { recursive: true, force: true });
console.log("LISTLINK " + JSON.stringify({ ok: problems.length === 0, problems, linked: byName("linked"), alias: byName("alias.txt"), plain: byName("plain.txt") }));
process.exit(problems.length ? 1 : 0);
