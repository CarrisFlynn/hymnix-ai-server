import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";
// Registers term.* — the terminal tools live with the shell tools.
import "../src/main/agent-shell.ts";

/**
 * The agent's persistent terminal, driven through the real tools. What a program
 * prints must come back as it wrote it: on a Chinese Windows that is GBK, and the
 * buffer has to survive characters split across pipe chunks.
 *
 * Known limit (recorded in the night log): typing Chinese into a GBK console is the
 * other direction and still garbles it — the shell echoes the UTF-8 bytes we write
 * into a pipe that expects the console code page.
 */
const root = mkdtempSync(join(tmpdir(), "hx-term-"));
/** "中文" in GBK: bytes a Chinese console actually writes. */
const GBK_ZHONGWEN = Buffer.from([0xd6, 0xd0, 0xce, 0xc4]);
writeFileSync(join(root, "gbk.txt"), Buffer.concat([Buffer.from("prefix "), GBK_ZHONGWEN, Buffer.from(" suffix\r\n")]));

function configure() { configureTools(root); }

async function readUntil(id, needle, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  let text = "";
  while (Date.now() < deadline) {
    const read = await callLocalTool("term.read", { id });
    text += read.result ? read.result.text : "";
    if (text.includes(needle)) return text;
    await new Promise((done) => setTimeout(done, 150));
  }
  return text;
}

test("what a program prints comes back in the console's own encoding", async () => {
  configure();
  const started = await callLocalTool("term.start", {});
  assert.equal(started.ok, true, JSON.stringify(started));
  const id = started.result.id;
  try {
    await callLocalTool("term.write", { id, input: "type gbk.txt" });
    const text = await readUntil(id, "suffix");
    assert.ok(text.includes("中文"), "GBK output is decoded, not mojibake: " + JSON.stringify(text.slice(-160)));
    assert.ok(!text.includes("\uFFFD"), "no replacement characters: " + JSON.stringify(text.slice(-160)));
    assert.ok(text.includes("prefix") && text.includes("suffix"), "ASCII around it is untouched");
  } finally {
    await callLocalTool("term.stop", { id });
  }
});

test("Chinese typed into the console comes back as Chinese", async () => {
  configure();
  const started = await callLocalTool("term.start", {});
  assert.equal(started.ok, true, JSON.stringify(started));
  const id = started.result.id;
  try {
    const wrote = await callLocalTool("term.write", { id, input: "echo typed-中文测试" });
    assert.equal(wrote.ok, true, JSON.stringify(wrote));
    const text = await readUntil(id, "typed-");
    assert.ok(text.includes("typed-中文测试"), "the shell echoed the Chinese we typed: " + JSON.stringify(text.slice(-200)));
    assert.ok(!text.includes("\uFFFD"), "no replacement characters");
  } finally {
    await callLocalTool("term.stop", { id });
  }
});

test("two sessions decode their own stream", async () => {
  configure();
  writeFileSync(join(root, "one.txt"), Buffer.concat([Buffer.from("one "), GBK_ZHONGWEN, Buffer.from("\r\n")]));
  writeFileSync(join(root, "two.txt"), Buffer.concat([Buffer.from("two "), GBK_ZHONGWEN, Buffer.from("\r\n")]));
  const first = await callLocalTool("term.start", {});
  const second = await callLocalTool("term.start", {});
  try {
    await callLocalTool("term.write", { id: first.result.id, input: "type one.txt" });
    await callLocalTool("term.write", { id: second.result.id, input: "type two.txt" });
    const a = await readUntil(first.result.id, "one 中文");
    const b = await readUntil(second.result.id, "two 中文");
    assert.ok(a.includes("one 中文"), JSON.stringify(a.slice(-120)));
    assert.ok(b.includes("two 中文"), JSON.stringify(b.slice(-120)));
  } finally {
    await callLocalTool("term.stop", { id: first.result.id });
    await callLocalTool("term.stop", { id: second.result.id });
  }
});
