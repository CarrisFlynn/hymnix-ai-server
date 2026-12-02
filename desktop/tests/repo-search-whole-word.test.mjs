import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";

/**
 * whole_word: "id" is not inside "width".
 *
 * A search for a short identifier used to return every longer name that contains it,
 * and the useful line was buried. The option is literal-only, because the regex engine
 * already has \b.
 */

function workspace(files) {
  const dir = mkdtempSync(join(tmpdir(), "hx-whole-"));
  for (const [name, body] of Object.entries(files)) {
    const target = join(dir, name);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, body, "utf8");
  }
  configureTools(dir);
  return dir;
}

test("the loose search finds both, the whole-word one only the identifier", async () => {
  workspace({ "a.ts": "const width = 1;\nconst id = 2;\n" });
  const loose = await callLocalTool("repo.search", { q: "id" });
  assert.equal(loose.result.count, 2, JSON.stringify(loose.result.results));
  const strict = await callLocalTool("repo.search", { q: "id", whole_word: true });
  assert.equal(strict.result.count, 1, JSON.stringify(strict.result.results));
  assert.equal(strict.result.results[0].text, "const id = 2;");
});

test("the edges of a line are boundaries", async () => {
  workspace({ "a.ts": "id\nid x\nxid\n" });
  const found = await callLocalTool("repo.search", { q: "id", whole_word: true });
  const texts = found.result.results.map((row) => row.text);
  assert.deepEqual(texts.sort(), ["id", "id x"]);
});

test("a regex with whole_word is refused rather than ignored", async () => {
  workspace({ "a.ts": "id\n" });
  const refused = await callLocalTool("repo.search", { q: "i\\w+", regex: true, whole_word: true });
  assert.equal(refused.ok, false);
  assert.match(String(refused.error), /whole_word_literal_only/);
});
