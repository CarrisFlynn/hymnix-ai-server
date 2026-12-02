import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";

// fs.stat used to describe the target of a link as if it were the link: safePath
// resolves first, and the answer had no field that said so. A model checking "is this
// a link?" got a confident, wrong answer.

const root = mkdtempSync(join(tmpdir(), "hymnix-stat-probe-"));
configureTools(root);
mkdirSync(join(root, "real"), { recursive: true });
writeFileSync(join(root, "real", "inside.txt"), "x", "utf8");
symlinkSync(join(root, "real"), join(root, "linked"), "junction");

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const plain = await callLocalTool("fs.stat", { path: "real/inside.txt" });
const link = await callLocalTool("fs.stat", { path: "linked" });

check("the plain file stat ran", plain.ok, String(plain.error));
check("a plain file is not called a link", Boolean(plain.ok) && plain.result.symlink === undefined, JSON.stringify(plain.ok && plain.result.symlink));
check("the link stat ran", link.ok, String(link.error));
check("the link is named as one", Boolean(link.ok) && link.result.symlink === true, JSON.stringify(link.ok && link.result));
check("it says where it points", Boolean(link.ok) && String(link.result.target).endsWith("real"), String(link.ok && link.result.target));
check("and still describes the target", Boolean(link.ok) && link.result.isDir === true);

rmSync(root, { recursive: true, force: true });
console.log("STATLINK " + JSON.stringify({ ok: problems.length === 0, problems, plain: plain.ok ? plain.result : null, link: link.ok ? link.result : null }));
process.exit(problems.length ? 1 : 0);
