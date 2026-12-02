import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";

/**
 * A preview is cut on a character boundary.
 *
 * hit.text used to be trimmed with slice(0, 300), which counts UTF-16 units: a cut
 * between the two halves of an emoji leaves a lone surrogate, and a combining mark
 * without its base renders as a separate glyph. DSH caps its previews by bytes while
 * preserving UTF-8 boundaries; this is the same promise at the character level.
 */

function workspace(files) {
  const dir = mkdtempSync(join(tmpdir(), "hx-bounds-"));
  for (const [name, body] of Object.entries(files)) {
    const target = join(dir, name);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, body, "utf8");
  }
  configureTools(dir);
  return dir;
}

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

test("a cut never splits an emoji", async () => {
  // 299 ASCII characters, then an emoji whose two units would straddle the cut.
  const line = "needle " + "a".repeat(292) + "😀" + "b".repeat(40);
  workspace({ "a.ts": line + "\n" });
  const found = await callLocalTool("repo.search", { q: "needle" });
  const hit = found.result.results[0];
  assert.equal(hit.clipped, true);
  assert.equal(loneSurrogate(hit.text), false, "the preview ends on a whole character");
  assert.ok(hit.text.endsWith("…"));
  assert.ok(hit.text.length <= 302, String(hit.text.length));
});

test("a cut does not leave a combining mark without its base", async () => {
  const line = "needle " + "a".repeat(291) + "e\u0301" + "b".repeat(40);
  workspace({ "a.ts": line + "\n" });
  const found = await callLocalTool("repo.search", { q: "needle" });
  const hit = found.result.results[0];
  assert.equal(hit.clipped, true);
  const body = hit.text.slice(0, -1);
  assert.equal(/\u0301$/.test(body), false, "the mark did not survive without its base");
});

test("a short line is still exact", async () => {
  workspace({ "a.ts": "const needle = 1;\n" });
  const found = await callLocalTool("repo.search", { q: "needle" });
  assert.equal(found.result.results[0].text, "const needle = 1;");
});
