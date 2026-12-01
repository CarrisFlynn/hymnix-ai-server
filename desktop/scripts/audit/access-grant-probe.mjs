import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";
import { listGrants } from "../../src/main/access-grants.ts";

// Codex answers "the task lives in another folder" with request_permissions: the
// model asks for file-system access with a reason and the user approves or denies
// (its sessions show exactly that, down to the path and the sentence). Orbit said
// out_of_scope and told the user to switch workspaces, which loses the conversation.
// This probe walks the granted side: refused, approved, readable, not writable until
// a write grant, and forgotten when the workspace changes.

const ws = mkdtempSync(join(tmpdir(), "hymnix-access-ws-"));
configureTools(ws);
const outside = mkdtempSync(join(tmpdir(), "hymnix-access-out-"));
const note = join(outside, "note.txt");
writeFileSync(note, "outside the workspace\n", "utf8");

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const before = await callLocalTool("fs.read", { path: note });
check("outside is refused before approval", before.ok === false && before.error === "out_of_scope", String(before.error));

const readRequest = await callLocalTool("access.request", { paths: [outside], mode: "read", reason: "The release folder sits beside the project." });
check("a read request is recorded", readRequest.ok === true && readRequest.result.granted.length === 1, JSON.stringify(readRequest.ok ? readRequest.result.granted : readRequest.error));

const read = await callLocalTool("fs.read", { path: note });
check("the approved folder is readable", read.ok === true && read.result.text === "outside the workspace\n", JSON.stringify(read.ok ? read.result.text : read.error));

const writeRefused = await callLocalTool("fs.write", { path: join(outside, "new.txt"), content: "x" });
check("read access is not write access", writeRefused.ok === false && writeRefused.error === "out_of_scope", String(writeRefused.error));

const writeRequest = await callLocalTool("access.request", { paths: [outside], mode: "write", reason: "Fix the release note in place." });
check("a write request upgrades the grant", writeRequest.ok === true && writeRequest.result.granted.length === 1, JSON.stringify(writeRequest.ok ? writeRequest.result.granted : writeRequest.error));

const wrote = await callLocalTool("fs.write", { path: join(outside, "new.txt"), content: "x" });
check("the write lands", wrote.ok === true && readFileSync(join(outside, "new.txt"), "utf8") === "x", wrote.ok ? "" : String(wrote.error));

const relative = await callLocalTool("access.request", { paths: ["..\\elsewhere"], reason: "why" });
check("a relative path is refused", relative.ok === false && relative.error === "access_path_absolute", String(relative.error));

configureTools(mkdtempSync(join(tmpdir(), "hymnix-access-next-")));
check("a new workspace starts without grants", listGrants().length === 0, JSON.stringify(listGrants()));
const after = await callLocalTool("fs.read", { path: note });
check("and the old approval is gone", after.ok === false && after.error === "out_of_scope", String(after.error));

rmSync(ws, { recursive: true, force: true });
rmSync(outside, { recursive: true, force: true });

console.log("ACCESSGRANT " + JSON.stringify({
  ok: problems.length === 0,
  problems,
  before: before.error,
  granted: readRequest.ok ? readRequest.result.granted : null,
  readable: read.ok && read.result.text.trim(),
  writeBeforeGrant: writeRefused.error,
  writeAfterGrant: wrote.ok,
  reset: listGrants().length,
}));
process.exit(problems.length ? 1 : 0);
