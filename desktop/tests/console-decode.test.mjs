import { test } from "node:test";
import assert from "node:assert/strict";
import { createConsoleDecoder, decodeConsole, killTree } from "../src/main/agent-shell.ts";
import { encodeConsoleText } from "../src/main/gbk.ts";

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

test("a character split across two chunks is not torn apart", () => {
  const utf8 = Buffer.from("中文测试", "utf8");
  const decoder = createConsoleDecoder();
  const first = decoder.push(utf8.subarray(0, 4));
  const second = decoder.push(utf8.subarray(4));
  assert.equal(first + second + decoder.flush(), "中文测试");

  // GBK "中文" is D6 D0 CE C4; split inside the first character's two bytes... and
  // also between characters, which is the case a pipe actually produces.
  const gbk = GBK_ZHONGWEN;
  const gbkDecoder = createConsoleDecoder();
  const a = gbkDecoder.push(gbk.subarray(0, 1));
  const b = gbkDecoder.push(gbk.subarray(1, 3));
  const c = gbkDecoder.push(gbk.subarray(3));
  assert.equal(a + b + c + gbkDecoder.flush(), "中文");
});

test("a stream that starts with plain ASCII still decides correctly later", () => {
  const decoder = createConsoleDecoder();
  const head = decoder.push(Buffer.from("build ok\n"));
  const body = decoder.push(GBK_ZHONGWEN);
  const tail = decoder.push(Buffer.from(" done"));
  assert.equal(head + body + tail, "build ok\n中文 done");
});

test("flush returns what a half character left behind and does not throw twice", () => {
  const decoder = createConsoleDecoder();
  decoder.push(GBK_ZHONGWEN.subarray(0, 1));
  assert.equal(typeof decoder.flush(), "string");
  assert.equal(decoder.flush(), "", "a second flush has nothing left");
});

test("the encoder writes the very bytes the console reads", () => {
  const { bytes, unmapped } = encodeConsoleText("echo 中文");
  assert.equal(bytes.toString("hex"), Buffer.concat([Buffer.from("echo "), GBK_ZHONGWEN]).toString("hex"));
  assert.deepEqual(unmapped, []);

  const ascii = encodeConsoleText("plain ascii");
  assert.equal(ascii.bytes.toString("utf8"), "plain ascii");

  // A character GBK has no code for keeps its UTF-8 bytes and is reported instead of
  // being dropped silently.
  const emoji = encodeConsoleText("🙂");
  assert.equal(emoji.unmapped.length, 1);
  assert.deepEqual([...emoji.bytes], [...Buffer.from("🙂", "utf8")]);
});
