import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";
import { describeToolFailure } from "../../src/main/tool-errors.ts";
import { toolFailurePayload } from "../../src/renderer/lib/tool-failure.js";

// A failure the model cannot read is a failure it cannot recover from. Local tools
// answer with a stable code ("find_not_unique"); the renderer used to look for
// {message} on it, find nothing, and send "Tool failed" — so a stale path, a duplicate
// edit and a denied write were all the same sentence. The gateway has always sent
// {code, message}; DSH's tool READMEs are written around model-facing recovery text.
// This probe holds the local path to the same contract.

const root = mkdtempSync(join(tmpdir(), "hymnix-tool-error-probe-"));
configureTools(root);
writeFileSync(join(root, "two.txt"), "same\nsame\n", "utf8");

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };
const asModel = (raw) => toolFailurePayload(describeToolFailure(raw.error, raw.hint));

await callLocalTool("fs.read", { path: "two.txt" });
const duplicate = await callLocalTool("fs.edit", { path: "two.txt", find: "same", replace: "once" });
check("the tool still answers with its code", duplicate.ok === false && duplicate.error === "find_not_unique", String(duplicate.error));
const duplicatePayload = asModel(duplicate);
check("the model gets a sentence", /more than once/i.test(duplicatePayload.error), duplicatePayload.error);
check("the model gets the code", duplicatePayload.code === "find_not_unique", String(duplicatePayload.code));
check("the model gets a way out", /all: true/i.test(String(duplicatePayload.hint)), String(duplicatePayload.hint));
check("the old reading really was empty", (duplicate.error && duplicate.error.message) === undefined, "a string has no .message");

const missing = await callLocalTool("fs.read", { path: "gone.txt" });
check("a missing file is named", missing.ok === false && missing.error === "not_found", String(missing.error));
const missingPayload = asModel(missing);
check("a missing file explains itself", /no such file/i.test(missingPayload.error), missingPayload.error);

const escaped = await callLocalTool("fs.read", { path: "C:\\Windows\\win.ini" });
check("an escaped path is named", escaped.ok === false && escaped.error === "out_of_scope", String(escaped.error));
const escapedPayload = asModel(escaped);
check("out_of_scope carries guidance", /workspace/i.test(escapedPayload.error) && Boolean(escapedPayload.hint), JSON.stringify(escapedPayload));

const gateway = toolFailurePayload({ code: "denied_by_user", message: "You denied this call" });
check("a gateway-shaped error is unchanged", gateway.code === "denied_by_user" && gateway.error === "You denied this call", JSON.stringify(gateway));
const legacy = toolFailurePayload("denied_by_user");
check("a bare string still reads as a message", legacy.error === "denied_by_user" && !legacy.code, JSON.stringify(legacy));

rmSync(root, { recursive: true, force: true });

console.log("TOOLERROR " + JSON.stringify({
  ok: problems.length === 0,
  problems,
  duplicate: duplicatePayload,
  missing: { code: missingPayload.code, error: missingPayload.error },
  escaped: escapedPayload,
}));
process.exit(problems.length ? 1 : 0);
