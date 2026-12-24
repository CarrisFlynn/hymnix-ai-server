import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync, mkdirSync, existsSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, basename } from "node:path";
import { crc32 } from "node:zlib";
import { createDocx, createPptx, createXlsx, OFFICE_WRITE_LIMITS } from "../src/main/office-write.ts";
import { parseZipDirectory, previewOfficeBuffer, previewOfficeFile, readZipEntry } from "../src/main/office-preview.ts";

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), "orbit-office-write-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function inspectZip(filePath) {
  const buf = readFileSync(filePath);
  const dir = parseZipDirectory(buf);
  const entries = new Map();
  for (const entry of dir.entries) {
    const raw = readZipEntry(buf, entry);
    const local = entry.localHeaderOffset;
    assert.equal(buf.readUInt32LE(local), 0x04034b50);
    assert.equal(buf.readUInt32LE(local + 14) >>> 0, crc32(raw) >>> 0, `CRC mismatch: ${entry.name}`);
    assert.equal(raw.length, entry.uncompressedSize);
    entries.set(entry.name, raw);
  }
  return { buf, entries };
}
function xmlOf(entries, name) { return entries.get(name).toString("utf8"); }
function linkDir(target, link) { symlinkSync(target, link, process.platform === "win32" ? "junction" : "dir"); }

test("docx round-trip: title, paragraphs, escaping, line breaks, CRC and preview", async (t) => {
  const dir = tempDir(t);
  const file = join(dir, "report.docx");
  const input = {
    title: "Q1 & <Report>",
    paragraphs: [
      "第一段 hello & <world>",
      '第二段 "quoted" \'apos\'',
      "line1\nline2",
      "emoji 😀 stays",
    ],
  };
  const res = await createDocx(input, file);
  assert.deepEqual(res, { ok: true, path: resolve(file), bytes: statSync(file).size, paragraphs: 5 });
  const preview = await previewOfficeFile(file);
  assert.equal(preview.ok, true);
  assert.equal(preview.kind, "docx");
  assert.deepEqual(preview.paragraphs, ["Q1 & <Report>", "第一段 hello & <world>", "第二段 \"quoted\" 'apos'", "line1\nline2", "emoji 😀 stays"]);
  assert.equal(preview.truncated, false);
  const again = previewOfficeBuffer(readFileSync(file), basename(file));
  assert.deepEqual(again, preview);
  const { entries } = inspectZip(file);
  for (const part of ["[Content_Types].xml", "_rels/.rels", "word/document.xml", "word/_rels/document.xml.rels", "word/styles.xml", "docProps/core.xml"]) {
    assert.ok(entries.has(part), `missing ${part}`);
  }
  const xml = xmlOf(entries, "word/document.xml");
  assert.ok(xml.includes("Q1 &amp; &lt;Report&gt;"));
  assert.ok(!xml.includes("<Report>"));
  assert.ok(xml.includes("&lt;world&gt;"));
  assert.ok(xml.includes("&quot;quoted&quot; &apos;apos&apos;"));
  assert.ok(xml.includes("<w:br/>"));
  assert.equal(readdirSync(dir).length, 1, "no temp files remain");
});

test("docx control characters stripped and title-only / boundary accepted", async (t) => {
  const dir = tempDir(t);
  const file = join(dir, "strip.docx");
  const res = await createDocx({ paragraphs: ["A\u0000\u0001\u0007\u000B\u000C\u001F\u007F\u0085B", "tab\there", "x < y & y > z"] }, file);
  assert.equal(res.ok, true);
  assert.equal(res.paragraphs, 3);
  const preview = await previewOfficeFile(file);
  assert.deepEqual(preview.paragraphs, ["AB", "tab\there", "x < y & y > z"]);
  const { entries } = inspectZip(file);
  const xml = xmlOf(entries, "word/document.xml");
  assert.ok(!/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/.test(xml));
  assert.ok(xml.includes("x &lt; y &amp; y &gt; z"));
  const titleOnly = join(dir, "title.docx");
  const res2 = await createDocx({ title: "Only title", paragraphs: [] }, titleOnly);
  assert.equal(res2.ok, true);
  assert.equal(res2.paragraphs, 1);
  assert.deepEqual((await previewOfficeFile(titleOnly)).paragraphs, ["Only title"]);
});

test("docx validation, limits, extension and no leftover files", async (t) => {
  const dir = tempDir(t);
  const file = join(dir, "x.docx");
  const bad = [
    [null, "OFFICE_INVALID_ARGUMENT"],
    [{ paragraphs: "nope" }, "OFFICE_INVALID_ARGUMENT"],
    [{ paragraphs: [1] }, "OFFICE_INVALID_ARGUMENT"],
    [{ paragraphs: ["   "] }, "OFFICE_INVALID_ARGUMENT"],
    [{ paragraphs: [] }, "OFFICE_INVALID_ARGUMENT"],
    [{ paragraphs: ["a"], title: 5 }, "OFFICE_INVALID_ARGUMENT"],
    [{ paragraphs: Array.from({ length: 1001 }, (_, i) => `p${i}`) }, "OFFICE_LIMIT_EXCEEDED"],
    [{ title: "t", paragraphs: Array.from({ length: 1000 }, (_, i) => `p${i}`) }, "OFFICE_LIMIT_EXCEEDED"],
    [{ paragraphs: ["a".repeat(2001)] }, "OFFICE_LIMIT_EXCEEDED"],
  ];
  for (const [input, code] of bad) {
    const res = await createDocx(input, file);
    assert.equal(res.ok, false);
    assert.equal(res.code, code);
  }
  const ext = await createDocx({ paragraphs: ["a"] }, join(dir, "x.txt"));
  assert.equal(ext.ok, false);
  assert.equal(ext.code, "OFFICE_UNSUPPORTED_EXTENSION");
  const wrong = await createDocx({ paragraphs: ["a"] }, join(dir, "x.pptx"));
  assert.equal(wrong.code, "OFFICE_UNSUPPORTED_EXTENSION");
  assert.deepEqual(readdirSync(dir), []);
  const maxOk = await createDocx({ paragraphs: ["a".repeat(2000)] }, file);
  assert.equal(maxOk.ok, true);
  assert.equal((await previewOfficeFile(file)).truncated, false);
  assert.equal((await previewOfficeFile(file)).paragraphs[0].length, 2000);
});

test("pptx round-trip: numeric slide order, bullets, notes and metadata", async (t) => {
  const dir = tempDir(t);
  const file = join(dir, "deck.pptx");
  const slides = Array.from({ length: 11 }, (_, i) => ({
    title: `Slide ${i + 1} & <tag>`,
    bullets: i === 0 ? ["要点一", "bullet & <two>", "line\nbreak"] : [`b${i + 1}`],
  }));
  slides[0].notes = ["speaker note & <secret>", "second note"];
  slides[10].bullets = [];
  const res = await createPptx({ title: "Deck <Meta> & Co", slides }, file);
  assert.equal(res.ok, true);
  assert.equal(res.path, resolve(file));
  assert.equal(res.bytes, statSync(file).size);
  assert.equal(res.slides, 11);
  const preview = await previewOfficeFile(file);
  assert.equal(preview.ok, true);
  assert.equal(preview.kind, "pptx");
  assert.equal(preview.truncated, false);
  assert.deepEqual(preview.slides.map((s) => s.index), [1,2,3,4,5,6,7,8,9,10,11]);
  assert.deepEqual(preview.slides[0].texts, ["Slide 1 & <tag>", "要点一", "bullet & <two>", "line\nbreak"]);
  assert.deepEqual(preview.slides[9].texts, ["Slide 10 & <tag>", "b10"]);
  assert.deepEqual(preview.slides[10].texts, ["Slide 11 & <tag>"]);
  assert.deepEqual(previewOfficeBuffer(readFileSync(file), basename(file)), preview);
  const { entries } = inspectZip(file);
  for (const part of ["[Content_Types].xml", "_rels/.rels", "ppt/presentation.xml", "ppt/_rels/presentation.xml.rels", "ppt/slideMasters/slideMaster1.xml", "ppt/slideMasters/_rels/slideMaster1.xml.rels", "ppt/slideLayouts/slideLayout1.xml", "ppt/slideLayouts/_rels/slideLayout1.xml.rels", "ppt/theme/theme1.xml", "ppt/notesMasters/notesMaster1.xml", "ppt/notesMasters/_rels/notesMaster1.xml.rels", "ppt/slides/slide10.xml", "ppt/slides/_rels/slide1.xml.rels", "ppt/notesSlides/notesSlide1.xml", "ppt/notesSlides/_rels/notesSlide1.xml.rels", "docProps/core.xml"]) {
    assert.ok(entries.has(part), `missing ${part}`);
  }
  const slide1 = xmlOf(entries, "ppt/slides/slide1.xml");
  assert.ok(slide1.includes("bullet &amp; &lt;two&gt;"));
  assert.ok(!slide1.includes("speaker note"));
  const notes1 = xmlOf(entries, "ppt/notesSlides/notesSlide1.xml");
  assert.ok(notes1.includes("speaker note &amp; &lt;secret&gt;"));
  assert.ok(!notes1.includes("<secret>"));
  assert.ok(xmlOf(entries, "docProps/core.xml").includes("Deck &lt;Meta&gt; &amp; Co"));
  assert.ok(xmlOf(entries, "ppt/presentation.xml").includes("r:id=\"rId3\""));
  assert.ok(xmlOf(entries, "ppt/_rels/presentation.xml.rels").includes("slides/slide11.xml"));
  assert.equal(readdirSync(dir).length, 1);
});

test("pptx validation and limits", async (t) => {
  const dir = tempDir(t);
  const file = join(dir, "x.pptx");
  const goodSlide = { title: "T" };
  const cases = [
    [null, "OFFICE_INVALID_ARGUMENT"],
    [{ slides: [] }, "OFFICE_INVALID_ARGUMENT"],
    [{ slides: [{ title: "  " }] }, "OFFICE_INVALID_ARGUMENT"],
    [{ slides: [null] }, "OFFICE_INVALID_ARGUMENT"],
    [{ slides: [{ title: "T", bullets: ["ok", ""] }] }, "OFFICE_INVALID_ARGUMENT"],
    [{ slides: [{ title: "T", notes: [5] }] }, "OFFICE_INVALID_ARGUMENT"],
    [{ title: 9, slides: [goodSlide] }, "OFFICE_INVALID_ARGUMENT"],
    [{ slides: Array.from({ length: 61 }, () => ({ title: "T" })) }, "OFFICE_LIMIT_EXCEEDED"],
    [{ slides: [{ title: "T", bullets: Array.from({ length: 100 }, () => "b") }] }, "OFFICE_LIMIT_EXCEEDED"],
    [{ slides: [{ title: "a".repeat(1001) }] }, "OFFICE_LIMIT_EXCEEDED"],
    [{ slides: [{ title: "T", notes: Array.from({ length: 101 }, () => "n") }] }, "OFFICE_LIMIT_EXCEEDED"],
    [{ slides: [{ title: "T", notes: ["n".repeat(1001)] }] }, "OFFICE_LIMIT_EXCEEDED"],
  ];
  for (const [input, code] of cases) {
    const res = await createPptx(input, file);
    assert.equal(res.ok, false, JSON.stringify(input).slice(0, 80));
    assert.equal(res.code, code);
  }
  const ext = await createPptx({ slides: [goodSlide] }, join(dir, "x.docm"));
  assert.equal(ext.code, "OFFICE_UNSUPPORTED_EXTENSION");
  assert.deepEqual(readdirSync(dir), []);
  const boundary = await createPptx({ slides: [{ title: "T", bullets: Array.from({ length: 99 }, (_, i) => `b${i}`) }] }, file);
  assert.equal(boundary.ok, true);
  const preview = await previewOfficeFile(file);
  assert.equal(preview.slides[0].texts.length, 100);
  assert.equal(preview.truncated, false);
});

test("xlsx round-trip: inline strings, sanitized unique sheet names and rows", async (t) => {
  const dir = tempDir(t);
  const file = join(dir, "book.xlsx");
  const longName = "L".repeat(40);
  const input = {
    title: "Sales & <Book>",
    sheets: [
      { name: "Data", rows: [["Name", "Score", "Note"], ["Alice", "90", "a & <b>"], ["Bob", "  padded  ", ""], [], ["empty", "", "middle"]] },
      { name: "Q1: Sales/2025?", rows: [["ok", "line1\nline2"]] },
      { name: "data", rows: [["dup case"]] },
      { name: "Data", rows: [["dup exact"]] },
      { name: longName, rows: [["long"]] },
      { name: "'quoted'", rows: [] },
    ],
  };
  const res = await createXlsx(input, file);
  assert.equal(res.ok, true);
  assert.equal(res.path, resolve(file));
  assert.equal(res.bytes, statSync(file).size);
  assert.equal(res.sheets, 6);
  const preview = await previewOfficeFile(file);
  assert.equal(preview.ok, true);
  assert.equal(preview.kind, "xlsx");
  assert.equal(preview.truncated, false);
  const names = preview.sheets.map((s) => s.name);
  assert.deepEqual(names, ["Data", "Q1_ Sales_2025_", "data (2)", "Data (3)", "L".repeat(31), "quoted"]);
  for (const name of names) {
    assert.ok(name.length <= 31);
    assert.ok(!/[\[\]:*?/\\]/.test(name));
  }
  assert.deepEqual(preview.sheets[0].rows.slice(0, 4), [["Name", "Score", "Note"], ["Alice", "90", "a & <b>"], ["Bob", "  padded  "], []]);
  assert.deepEqual(preview.sheets[0].rows[4], ["empty", "", "middle"]);
  assert.deepEqual(preview.sheets[1].rows, [["ok", "line1\nline2"]]);
  assert.deepEqual(preview.sheets[5].rows, []);
  assert.deepEqual(previewOfficeBuffer(readFileSync(file), basename(file)), preview);
  const { entries } = inspectZip(file);
  for (const part of ["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/worksheets/sheet1.xml", "xl/worksheets/sheet6.xml", "docProps/core.xml"]) {
    assert.ok(entries.has(part), `missing ${part}`);
  }
  const sheet1 = xmlOf(entries, "xl/worksheets/sheet1.xml");
  assert.ok(sheet1.includes('t="inlineStr"'));
  assert.ok(sheet1.includes("a &amp; &lt;b&gt;"));
  assert.ok(xmlOf(entries, "xl/workbook.xml").includes('name="Q1_ Sales_2025_"'));
  assert.ok(xmlOf(entries, "docProps/core.xml").includes("Sales &amp; &lt;Book&gt;"));
  assert.equal(readdirSync(dir).length, 1);
});

test("xlsx validation, limits, sheet name fallback and no leftover files", async (t) => {
  const dir = tempDir(t);
  const file = join(dir, "x.xlsx");
  const cases = [
    [null, "OFFICE_INVALID_ARGUMENT"],
    [{ sheets: [] }, "OFFICE_INVALID_ARGUMENT"],
    [{ sheets: [null] }, "OFFICE_INVALID_ARGUMENT"],
    [{ sheets: [{ name: 1, rows: [] }] }, "OFFICE_INVALID_ARGUMENT"],
    [{ sheets: [{ name: "A", rows: "no" }] }, "OFFICE_INVALID_ARGUMENT"],
    [{ sheets: [{ name: "A", rows: [[1]] }] }, "OFFICE_INVALID_ARGUMENT"],
    [{ sheets: Array.from({ length: 21 }, (_, i) => ({ name: `S${i}`, rows: [] })) }, "OFFICE_LIMIT_EXCEEDED"],
    [{ sheets: [{ name: "A", rows: Array.from({ length: 201 }, () => ["x"]) }] }, "OFFICE_LIMIT_EXCEEDED"],
    [{ sheets: [{ name: "A", rows: [Array.from({ length: 51 }, () => "x")] }] }, "OFFICE_LIMIT_EXCEEDED"],
    [{ sheets: [{ name: "A", rows: [["x".repeat(501)]] }] }, "OFFICE_LIMIT_EXCEEDED"],
  ];
  for (const [input, code] of cases) {
    const res = await createXlsx(input, file);
    assert.equal(res.ok, false);
    assert.equal(res.code, code);
  }
  const ext = await createXlsx({ sheets: [{ name: "A", rows: [] }] }, join(dir, "x.xlsm"));
  assert.equal(ext.code, "OFFICE_UNSUPPORTED_EXTENSION");
  assert.deepEqual(readdirSync(dir), []);
  const fallback = join(dir, "fallback.xlsx");
  const res = await createXlsx({ sheets: [{ name: "   ", rows: [] }, { name: "[]:*?/\\", rows: [] }] }, fallback);
  assert.equal(res.ok, true);
  assert.deepEqual((await previewOfficeFile(fallback)).sheets.map((s) => s.name), ["Sheet1", "_______"]);
  const boundary = join(dir, "boundary.xlsx");
  const maxRow = Array.from({ length: 50 }, (_, i) => i === 49 ? "c".repeat(500) : `c${i}`);
  const b = await createXlsx({ sheets: [{ name: "A", rows: [maxRow, ...Array.from({ length: 199 }, () => ["r"])] }] }, boundary);
  assert.equal(b.ok, true);
  const p = await previewOfficeFile(boundary);
  assert.equal(p.sheets[0].rows.length, 200);
  assert.equal(p.sheets[0].rows[0][49].length, 500);
});

test("overwrite defaults to false and opt-in replaces atomically", async (t) => {
  const dir = tempDir(t);
  const file = join(dir, "same.docx");
  assert.equal((await createDocx({ paragraphs: ["first"] }, file)).ok, true);
  const blocked = await createDocx({ paragraphs: ["second"] }, file);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.code, "OFFICE_ALREADY_EXISTS");
  assert.deepEqual((await previewOfficeFile(file)).paragraphs, ["first"]);
  const replaced = await createDocx({ paragraphs: ["second"] }, file, { overwrite: true });
  assert.equal(replaced.ok, true);
  assert.deepEqual((await previewOfficeFile(file)).paragraphs, ["second"]);
  const badOpt = await createDocx({ paragraphs: ["x"] }, join(dir, "opt.docx"), { overwrite: "yes" });
  assert.equal(badOpt.code, "OFFICE_INVALID_ARGUMENT");
  mkdirSync(join(dir, "target-as-dir.docx"));
  const unsafe = await createDocx({ paragraphs: ["x"] }, join(dir, "target-as-dir.docx"), { overwrite: true });
  assert.equal(unsafe.code, "OFFICE_UNSAFE_TARGET");
  assert.deepEqual(readdirSync(dir).sort(), ["same.docx", "target-as-dir.docx"]);
});

test("allowedRoots: lexical and realpath containment, symlink escape, missing parent", async (t) => {
  const base = tempDir(t);
  const root = join(base, "root");
  const outside = join(base, "outside");
  mkdirSync(root);
  mkdirSync(outside);
  const inside = join(root, "ok.docx");
  const ok = await createDocx({ paragraphs: ["inside"] }, inside, { allowedRoots: [root] });
  assert.equal(ok.ok, true);
  const outsidePath = join(outside, "no.docx");
  const no = await createDocx({ paragraphs: ["x"] }, outsidePath, { allowedRoots: [root] });
  assert.equal(no.ok, false);
  assert.equal(no.code, "OFFICE_OUTSIDE_ROOT");
  const traversal = await createDocx({ paragraphs: ["x"] }, join(root, "..", "outside", "t.docx"), { allowedRoots: [root] });
  assert.equal(traversal.code, "OFFICE_OUTSIDE_ROOT");
  const emptyRoots = await createDocx({ paragraphs: ["x"] }, join(root, "e.docx"), { allowedRoots: [] });
  assert.equal(emptyRoots.code, "OFFICE_OUTSIDE_ROOT");
  const badRoots = await createDocx({ paragraphs: ["x"] }, join(root, "b.docx"), { allowedRoots: "root" });
  assert.equal(badRoots.code, "OFFICE_INVALID_ARGUMENT");
  const missingParent = await createDocx({ paragraphs: ["x"] }, join(root, "missing", "m.docx"), { allowedRoots: [root] });
  assert.equal(missingParent.code, "OFFICE_PARENT_NOT_FOUND");
  assert.equal(existsSync(join(root, "missing")), false);
  linkDir(outside, join(root, "link"));
  const escaped = await createDocx({ paragraphs: ["x"] }, join(root, "link", "evil.docx"), { allowedRoots: [root] });
  assert.equal(escaped.ok, false);
  assert.equal(escaped.code, "OFFICE_SYMLINK_ESCAPE");
  assert.equal(existsSync(join(outside, "evil.docx")), false);
  // A root that is itself a link is allowed when the real target is what the root names.
  const aliased = join(base, "alias-root");
  linkDir(root, aliased);
  const viaAlias = await createDocx({ paragraphs: ["alias"] }, join(aliased, "via-alias.docx"), { allowedRoots: [aliased] });
  assert.equal(viaAlias.ok, true);
  assert.deepEqual(readdirSync(outside), []);
});

test("typed failures for invalid outPath and options never throw", async () => {
  const bad = await createDocx({ paragraphs: ["x"] }, "", {});
  assert.deepEqual(bad.ok, false);
  assert.equal(bad.code, "OFFICE_INVALID_ARGUMENT");
  const nul = await createDocx({ paragraphs: ["x"] }, "a\0.docx");
  assert.equal(nul.code, "OFFICE_INVALID_ARGUMENT");
  const opts = await createPptx({ slides: [{ title: "T" }] }, "a.pptx", { allowedRoots: [1] });
  assert.equal(opts.code, "OFFICE_INVALID_ARGUMENT");
  assert.equal(typeof OFFICE_WRITE_LIMITS.docxParagraphs, "number");
});
