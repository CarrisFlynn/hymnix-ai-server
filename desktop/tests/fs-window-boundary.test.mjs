import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";

/**
 * A file window is cut on a character boundary too.
 *
 * readLineWindow returned line.slice(0, room) for a single line longer than the whole
 * budget: a minified bundle or a long data line could be cut between the halves of an
 * emoji, and that lone surrogate travelled into the answer. The search preview learned
 * this in the previous round; the file reader shares the same cut now.
 */

const loneSurrogate = (text) => {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
    }
    if (code >= 0xdc00 && code <= 0xdfff) {
      const previous = text.charCodeAt(index - 1);
      if (!(previous >= 0xd800 && previous <= 0xdbff)) return true;
    }
  }
  return false;
};

test("a long line of emoji is not split when the window clips it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hx-window-"));
  configureTools(dir);
  // One ASCII character shifts every emoji by one unit, so the 204800-unit budget
  // lands between the two halves of an emoji instead of on a boundary.
  writeFileSync(join(dir, "wide.txt"), "x" + "😀".repeat(150_000) + "\n", "utf8");
  const read = await callLocalTool("fs.read", { path: "wide.txt", start: 1, lines: 1 });
  assert.equal(read.ok, true, read.error);
  assert.equal(read.result.clipped, true, JSON.stringify(read.result).slice(0, 200));
  const text = String(read.result.text);
  assert.equal(loneSurrogate(text), false, "the window ends on a whole character");
  assert.ok(text.length > 0);
  assert.ok(text.length >= 204_798 && text.length <= 204_800, String(text.length));
});

test("an ordinary file is untouched", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hx-window-plain-"));
  configureTools(dir);
  writeFileSync(join(dir, "small.txt"), "hello\nworld\n", "utf8");
  const read = await callLocalTool("fs.read", { path: "small.txt" });
  assert.equal(read.result.text, "hello\nworld\n");
  assert.equal(read.result.clipped, undefined);
});
