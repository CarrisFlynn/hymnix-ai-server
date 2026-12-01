import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";
import { describeToolFailure } from "../../src/main/tool-errors.ts";

// A write built on a file nobody read can erase it, and a write built on a stale read
// can erase whatever the user typed since. DSH refuses both with FS_NOT_OBSERVED /
// FS_STALE_VERSION and a "read, then retry" instruction (dsh-fs-observation-policy);
// Codex's apply_patch refuses the same situation at apply time ("Failed to find
// expected lines"). This probe checks our tools do the same and that the model gets
// a message it can act on, not just a code.

const root = mkdtempSync(join(tmpdir(), "hymnix-fs-guard-probe-"));
configureTools(root);
writeFileSync(join(root, "notes.txt"), "the user's text\n", "utf8");
writeFileSync(join(root, "later.txt"), "old\n", "utf8");

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };
const say = (raw) => describeToolFailure(raw.error, raw.hint);

const blind = await callLocalTool("fs.write", { path: "notes.txt", content: "mine\n" });
check("an unread overwrite is refused", blind.ok === false && blind.error === "fs_not_observed", String(blind.error));
const blindInfo = say(blind);
check("the refusal explains itself", /not been read/i.test(blindInfo.message), blindInfo.message);
check("the refusal says how to recover", /fs\.read/.test(String(blindInfo.hint)), String(blindInfo.hint));
check("the file is untouched", readFileSync(join(root, "notes.txt"), "utf8") === "the user's text\n");

const readFirst = await callLocalTool("fs.read", { path: "notes.txt" });
check("a read answers", readFirst.ok === true, String(readFirst.error));
const allowed = await callLocalTool("fs.write", { path: "notes.txt", content: "mine\n" });
check("after a read the write is allowed", allowed.ok === true, String(allowed.error));
check("the write landed", readFileSync(join(root, "notes.txt"), "utf8") === "mine\n");

await callLocalTool("fs.read", { path: "later.txt" });
writeFileSync(join(root, "later.txt"), "the user typed this after the read\n", "utf8");
const stale = await callLocalTool("fs.edit", { path: "later.txt", find: "old", replace: "mine" });
check("a stale edit is refused", stale.ok === false && stale.error === "fs_stale_version", String(stale.error));
const staleInfo = say(stale);
check("stale says nothing was written", /nothing was written/i.test(staleInfo.message), staleInfo.message);
check("stale says to read again", /Read the file again/i.test(String(staleInfo.hint)), String(staleInfo.hint));
check("the newer text survives", /the user typed this after the read/.test(readFileSync(join(root, "later.txt"), "utf8")));

const created = await callLocalTool("fs.write", { path: "fresh.txt", content: "hello\n" });
check("a new file needs no read", created.ok === true, String(created.error));

const raced = await callLocalTool("fs.read", { path: "appeared.txt" });
check("reading a missing file says not_found", raced.ok === false && raced.error === "not_found", String(raced.error));
writeFileSync(join(root, "appeared.txt"), "someone else was here\n", "utf8");
const blocked = await callLocalTool("fs.write", { path: "appeared.txt", content: "mine\n" });
check("a concurrent creation is not overwritten", blocked.ok === false && blocked.error === "fs_stale_version", String(blocked.error));
check("the concurrent file survives", /someone else/.test(readFileSync(join(root, "appeared.txt"), "utf8")));

rmSync(root, { recursive: true, force: true });

console.log("FSGUARD " + JSON.stringify({
  ok: problems.length === 0,
  problems,
  blind: { code: blind.error, hint: blindInfo.hint },
  stale: { code: stale.error, message: staleInfo.message },
}));
process.exit(problems.length ? 1 : 0);
