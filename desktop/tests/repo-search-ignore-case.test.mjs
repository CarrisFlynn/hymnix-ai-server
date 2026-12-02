import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";

/**
 * ignore_case for literal searches.
 *
 * A model looking for TODO should find todo: the two differ only in case, and there is
 * nothing subtle about comparing two lowercase strings. A regex keeps its own case
 * rules, because lowercasing a pattern would turn \D into \d.
 */

function workspace(files) {
  const dir = mkdtempSync(join(tmpdir(), "hx-case-"));
  for (const [name, body] of Object.entries(files)) {
    const target = join(dir, name);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, body, "utf8");
  }
  configureTools(dir);
  return dir;
}

test("casesensitive finds one, ignore_case finds both", async () => {
  workspace({ "a.ts": "// TODO: one\n// todo: two\n// Todo: three\n" });
  const strict = await callLocalTool("repo.search", { q: "TODO" });
  assert.equal(strict.result.count, 1);
  const loose = await callLocalTool("repo.search", { q: "TODO", ignore_case: true });
  assert.equal(loose.result.count, 3, JSON.stringify(loose.result.results));
});

test("ignore_case composes with whole_word", async () => {
  workspace({ "a.ts": "const ID = 1;\nconst width = 2;\n" });
  const found = await callLocalTool("repo.search", { q: "id", ignore_case: true, whole_word: true });
  assert.equal(found.result.count, 1, JSON.stringify(found.result.results));
  assert.equal(found.result.results[0].text, "const ID = 1;");
});

test("a regex with ignore_case is refused rather than folded", async () => {
  workspace({ "a.ts": "x\n" });
  const refused = await callLocalTool("repo.search", { q: "\\w+", regex: true, ignore_case: true });
  assert.equal(refused.ok, false);
  assert.match(String(refused.error), /ignore_case_literal_only/);
});
