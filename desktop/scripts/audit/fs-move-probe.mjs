import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";

// A rename replaces the destination's bytes as completely as fs.write does. DSH's fs
// observation policy refuses a write to a file the session never read and a write on a
// stale read; fs.move used to skip both, so a reorganising model could erase a file it
// had never opened. This probe walks the guarded path end to end.

const root = mkdtempSync(join(tmpdir(), "hymnix-move-probe-"));
configureTools(root);
const write = (name, body) => { const target = join(root, name); mkdirSync(join(target, ".."), { recursive: true }); writeFileSync(target, body, "utf8"); };
const read = (name) => (existsSync(join(root, name)) ? readFileSync(join(root, name), "utf8") : null);

write("a.txt", "alpha\n");
write("b.txt", "bravo\n");
write("folder/keep.txt", "keep\n");
write("d.txt", "delta\n");
write("e.txt", "echo\n");

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const renamed = await callLocalTool("fs.move", { from: "a.txt", to: "c.txt" });
check("a fresh rename works", renamed.ok && !existsSync(join(root, "a.txt")) && read("c.txt") === "alpha\n", JSON.stringify(renamed));

const blind = await callLocalTool("fs.move", { from: "c.txt", to: "b.txt" });
check("an unread destination is refused", blind.ok === false && blind.error === "destination_exists", String(blind.error));
check("and nothing was erased", read("c.txt") === "alpha\n" && read("b.txt") === "bravo\n", read("b.txt"));

await callLocalTool("fs.read", { path: "b.txt" });
const replaced = await callLocalTool("fs.move", { from: "c.txt", to: "b.txt", overwrite: true });
check("after a read, overwrite replaces it", replaced.ok && replaced.result.overwritten === true && read("b.txt") === "alpha\n", JSON.stringify(replaced));

await callLocalTool("fs.read", { path: "e.txt" });
writeFileSync(join(root, "e.txt"), "echo, edited by the user\n", "utf8");
const stale = await callLocalTool("fs.move", { from: "d.txt", to: "e.txt", overwrite: true });
check("a destination that moved on is stale", stale.ok === false && stale.error === "fs_stale_version", String(stale.error));
check("the source is still there", read("d.txt") === "delta\n", read("d.txt"));

const ontoFolder = await callLocalTool("fs.move", { from: "d.txt", to: "folder", overwrite: true });
check("a folder is not replaced", ontoFolder.ok === false && ontoFolder.error === "not_a_file", String(ontoFolder.error));
check("the folder kept its contents", read("folder/keep.txt") === "keep\n", read("folder/keep.txt"));

const same = await callLocalTool("fs.move", { from: "d.txt", to: "d.txt" });
check("a move onto itself is refused", same.ok === false && same.error === "same_path", String(same.error));

rmSync(root, { recursive: true, force: true });

console.log("MOVEGUARD " + JSON.stringify({
  ok: problems.length === 0,
  problems,
  refused: blind.error,
  overwritten: replaced.ok ? replaced.result.overwritten : null,
  stale: stale.error,
  folder: ontoFolder.error,
}));
process.exit(problems.length ? 1 : 0);
