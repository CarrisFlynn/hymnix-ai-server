import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";

// fs.remove was one rmSync: no root guard, no read-before-delete, and a folder went
// away with its contents without the caller saying so. Deleting is the one mutation
// that cannot be undone by editing again.

const root = mkdtempSync(join(tmpdir(), "hymnix-remove-probe-"));
configureTools(root);
writeFileSync(join(root, "a.txt"), "one", "utf8");
mkdirSync(join(root, "real"), { recursive: true });
mkdirSync(join(root, "full"), { recursive: true });
writeFileSync(join(root, "real", "keep.txt"), "x", "utf8");
symlinkSync(join(root, "real"), join(root, "linked"), "junction");
writeFileSync(join(root, "full", "x.txt"), "x", "utf8");

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const rootRefused = await callLocalTool("fs.remove", { path: "." });
check("the root is refused", rootRefused.ok === false && /refuses_workspace_root/.test(String(rootRefused.error)), String(rootRefused.error));

const blind = await callLocalTool("fs.remove", { path: "a.txt" });
check("an unread file is refused", blind.ok === false && /fs_not_observed/.test(String(blind.error)), String(blind.error));
check("and still exists", existsSync(join(root, "a.txt")));

await callLocalTool("fs.read", { path: "a.txt" });
const read = await callLocalTool("fs.remove", { path: "a.txt" });
check("a read file is removed", read.ok && !existsSync(join(root, "a.txt")), String(read.error));

const folder = await callLocalTool("fs.remove", { path: "full" });
check("a non-empty folder needs recursive", folder.ok === false && /directory_not_empty/.test(String(folder.error)), String(folder.error));
const forced = await callLocalTool("fs.remove", { path: "full", recursive: true });
check("and goes with recursive", forced.ok && !existsSync(join(root, "full")), String(forced.error));

const link = await callLocalTool("fs.remove", { path: "linked", recursive: true });
check("a link is removed as a link", Boolean(link.ok) && link.result.kind === "link", JSON.stringify(link.ok ? link.result : link.error));
check("and its target survives", existsSync(join(root, "real", "keep.txt")));

symlinkSync(join(root, "gone"), join(root, "dangling"), "junction");
const dangling = await callLocalTool("fs.remove", { path: "dangling" });
check("a dangling link can still be removed", dangling.ok && dangling.result.dangling === true, JSON.stringify(dangling.ok ? dangling.result : dangling.error));

rmSync(root, { recursive: true, force: true });
console.log("REMOVE " + JSON.stringify({ ok: problems.length === 0, problems, root: String(rootRefused.error), blind: String(blind.error), forced: forced.ok }));
process.exit(problems.length ? 1 : 0);
