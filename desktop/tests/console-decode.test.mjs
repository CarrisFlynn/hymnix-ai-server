import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeConsole, killTree } from "../src/main/agent-shell.ts";

/** "中文" in GBK: the console on a Chinese Windows writes these bytes, not UTF-8. */
const GBK_ZHONGWEN = Buffer.from([0xd6, 0xd0, 0xce, 0xc4]);

test("console bytes are decoded the way the machine wrote them", () => {
  assert.equal(decodeConsole(Buffer.from("plain ascii")), "plain ascii");
  assert.equal(decodeConsole(Buffer.from("中文测试", "utf8")), "中文测试", "UTF-8 stays UTF-8");
  assert.equal(decodeConsole(GBK_ZHONGWEN), "中文", "GBK is decoded instead of being shown as garbage");
  assert.equal(decodeConsole(Buffer.alloc(0)), "");
  assert.equal(typeof decodeConsole(Buffer.from([0xff, 0xff, 0xff])), "string", "unreadable bytes still come back as a string");
  assert.notEqual(GBK_ZHONGWEN.toString("utf8"), "中文", "a UTF-8 read of GBK bytes is exactly the mojibake this fixes");
});

test("killTree is exported for the other runners and does not throw on a dead pid", () => {
  assert.equal(typeof killTree, "function");
  assert.doesNotThrow(() => killTree(0));
});
