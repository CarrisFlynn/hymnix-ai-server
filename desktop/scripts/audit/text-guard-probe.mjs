import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";
import { describeToolFailure } from "../../src/main/tool-errors.ts";

// DSH's local filesystem provider returns validated UTF-8 text and rejects the rest
// with FS_NOT_TEXT (8192-byte NUL sample). Our reads decoded leniently, so a PNG came
// back as prose with U+FFFD holes and the model reasoned about text that does not
// exist. This probe runs every read path against real files.

const root = mkdtempSync(join(tmpdir(), "hymnix-text-guard-probe-"));
configureTools(root);
const write = (name, body) => writeFileSync(join(root, name), body);

write("blob.bin", Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(64), Buffer.from("hello\n", "utf8")]));
write("latin1.txt", Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]));
write("cn.txt", "第一行\n第二行：中文内容\n");
write("big.bin", Buffer.concat([Buffer.alloc(4096), Buffer.alloc(300 * 1024, 0x41)]));

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const nul = await callLocalTool("fs.read", { path: "blob.bin" });
check("a NUL head is refused", nul.ok === false && nul.error === "not_text", String(nul.error));

const invalid = await callLocalTool("fs.read", { path: "latin1.txt" });
check("invalid UTF-8 is refused", invalid.ok === false && invalid.error === "not_text", String(invalid.error));

const chinese = await callLocalTool("fs.read", { path: "cn.txt" });
check("real UTF-8 reads exactly", chinese.ok === true && chinese.result.text === "第一行\n第二行：中文内容\n", JSON.stringify(chinese.ok ? chinese.result.text : chinese.error));

const alias = await callLocalTool("repo.read", { path: "blob.bin" });
check("repo.read agrees", alias.ok === false && alias.error === "not_text", String(alias.error));

const range = await callLocalTool("fs.read", { path: "big.bin", start: 1, lines: 3 });
check("a range of a binary file is refused", range.ok === false && range.error === "not_text", String(range.error));

// The sentence and hint the model receives come from the same mapping the IPC uses.
const described = describeToolFailure(String(nul.error || ""));
check("the failure carries a sentence", described.message.length > 20, described.message);
check("and a way forward", /fs\.stat|shell\.run/.test(String(described.hint || "")), String(described.hint || "").slice(0, 90));

rmSync(root, { recursive: true, force: true });

console.log("TEXTGUARD " + JSON.stringify({
  ok: problems.length === 0,
  problems,
  nul: nul.error,
  invalid: invalid.error,
  chinese: chinese.ok ? chinese.result.text.length : null,
  alias: alias.error,
  range: range.error,
}));
process.exit(problems.length ? 1 : 0);
