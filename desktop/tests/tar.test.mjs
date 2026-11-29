import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
/**
 * The bsdtar that ships with Windows understands a drive letter in -C; a GNU tar
 * earlier on PATH reads C: as a host and fails, so the system one is preferred.
 */
function tarBinary() {
  const system = "C:\\Windows\\System32\\tar.exe";
  return existsSync(system) ? system : "tar";
}
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { extractTar } from "../src/main/tar.ts";

function buildArchive(work, relative) {
  const archive = join(work, "bundle.tar");
  execFileSync(tarBinary(), ["-cf", archive, "-C", work, relative], { windowsHide: true });
  return archive;
}

test("a real archive is unpacked with its directory structure", () => {
  const work = mkdtempSync(join(tmpdir(), "hx-tar-"));
  const src = join(work, "src", "deep", "nested");
  mkdirSync(src, { recursive: true });
  writeFileSync(join(work, "src", "top.txt"), "top");
  writeFileSync(join(src, "inner.txt"), "inner");
  const archive = buildArchive(work, "src");
  const dest = join(work, "out");
  const result = extractTar(archive, dest);
  assert.ok(result.files >= 2, "expected both files, got " + result.files);
  assert.equal(readFileSync(join(dest, "src", "top.txt"), "utf8"), "top");
  assert.equal(readFileSync(join(dest, "src", "deep", "nested", "inner.txt"), "utf8"), "inner");
  assert.ok(statSync(join(dest, "src", "deep", "nested")).isDirectory());
  assert.ok(result.directories >= 2, "directories reported");
});

test("the staged language server archive carries its dependencies", (t) => {
  const archive = join(process.cwd(), "build", "lsp-runtime.tar");
  // build/ is not in the repository: a clean checkout runs this after `pnpm stage:lsp`.
  if (!existsSync(archive)) { t.skip("build/lsp-runtime.tar is not staged"); return; }
  const work = mkdtempSync(join(tmpdir(), "hx-tar-lsp-"));
  const result = extractTar(archive, work);
  assert.ok(result.files > 100, "expected a real bundle, got " + result.files + " files");
  assert.ok(existsSync(join(work, "lsp-runtime", "node_modules", "typescript-language-server", "lib", "cli.mjs")), "cli present");
  assert.ok(existsSync(join(work, "lsp-runtime", "node_modules", "typescript", "lib", "tsserver.js")), "tsserver present");
});

test("extraction refuses to follow a link planted inside the destination", () => {
  const work = mkdtempSync(join(tmpdir(), "hymnix-tar-link-"));
  try {
    // A real file inside the archive, plus an outside directory and a link in dest
    // that points at it: the string check passes, the write must not.
    const payload = join(work, "payload");
    mkdirSync(join(payload, "bundle"), { recursive: true });
    writeFileSync(join(payload, "bundle", "file.txt"), "inside");
    const archive = buildArchive(payload, "bundle");

    const outside = join(work, "outside");
    mkdirSync(outside, { recursive: true });
    const dest = join(work, "dest");
    mkdirSync(dest, { recursive: true });
    symlinkSync(outside, join(dest, "bundle"), "dir");

    const result = extractTar(archive, dest);
    assert.equal(existsSync(join(outside, "file.txt")), false, "the link must not carry a write outside");
    assert.ok(result.files >= 0);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
