import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  OFFICE_LIMITS,
  OfficePreviewError,
  parseZipDirectory,
  previewOfficeBuffer,
  previewOfficeFile,
  readZipEntry,
} from "../src/main/office-preview.ts";

/** Build a small ZIP whose local and central headers deliberately carry CRC 0. */
function buildZip(entries, options = {}) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const item of entries) {
    const entry = typeof item === "string" ? { name: item, data: "" } : item;
    const name = Buffer.from(entry.name, "utf8");
    const raw = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data ?? "", "utf8");
    const method = entry.method ?? 8;
    if (method !== 0 && method !== 8) throw new Error("test zip supports stored/deflated entries only");
    const body = method === 8 ? deflateRawSync(raw) : raw;
    const flags = options.flags ?? 0x0800;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(0, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, name, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(0, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += local.length + name.length + body.length;
  }
  const centralDirectory = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirectory.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...locals, centralDirectory, eocd]);
}

function docxXml(inner) {
  return '<?xml version="1.0" encoding="UTF-8"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    inner + '</w:body></w:document>';
}

function slideXml(inner) {
  return '<?xml version="1.0" encoding="UTF-8"?>' +
    '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
    'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
    '<p:cSld><p:spTree><p:sp><p:txBody>' + inner + '</p:txBody></p:sp></p:spTree></p:cSld></p:sld>';
}

function workbookXml(sheets) {
  return '<?xml version="1.0" encoding="UTF-8"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
    sheets + '</sheets></workbook>';
}

function worksheetXml(rows) {
  return '<?xml version="1.0" encoding="UTF-8"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
    rows + '</sheetData></worksheet>';
}

function minimalDocxZip() {
  return buildZip([
    {
      name: "word/document.xml",
      data: docxXml('<w:p><w:r><w:t>Inside root</w:t></w:r></w:p>'),
      method: 8,
    },
  ]);
}

test("zip reader accepts stored and deflated entries without checking CRC", () => {
  const archive = buildZip([
    { name: "stored.txt", data: "stored body", method: 0 },
    { name: "deflated.txt", data: "deflated body ".repeat(20), method: 8 },
    { name: "folder/", data: "", method: 0 },
  ]);
  const directory = parseZipDirectory(archive);
  assert.equal(directory.entries.length, 3);
  const stored = directory.entries.find((entry) => entry.name === "stored.txt");
  const deflated = directory.entries.find((entry) => entry.name === "deflated.txt");
  assert.equal(stored.method, 0);
  assert.equal(deflated.method, 8);
  assert.equal(readZipEntry(archive, stored).toString("utf8"), "stored body");
  assert.equal(readZipEntry(archive, deflated).toString("utf8"), "deflated body ".repeat(20));
  assert.equal(directory.totalUncompressed, "stored body".length + "deflated body ".length * 20);
  assert.ok(directory.entries.some((entry) => entry.isDirectory));
});

test("zip reader enforces entry count and total uncompressed limits", () => {
  const archive = buildZip([
    { name: "a.txt", data: "a".repeat(60), method: 0 },
    { name: "b.txt", data: "b".repeat(60), method: 8 },
  ]);
  assert.equal(parseZipDirectory(archive).totalUncompressed, 120);
  assert.throws(
    () => parseZipDirectory(archive, { maxTotalUncompressed: 100 }),
    (error) => error instanceof OfficePreviewError && error.code === "OFFICE_ZIP_LIMIT",
  );
  const tooMany = buildZip(
    Array.from({ length: OFFICE_LIMITS.zipEntries + 1 }, (_, index) => ({ name: "e" + index, data: "", method: 0 })),
  );
  assert.throws(
    () => parseZipDirectory(tooMany),
    (error) => error instanceof OfficePreviewError && error.code === "OFFICE_ZIP_LIMIT",
  );
});

test("zip path traversal and unsafe absolute names are rejected before reading", () => {
  for (const badName of ["../evil.xml", "word/../../evil.xml", "/absolute.xml", "C:evil.xml", "word\\evil.xml"]) {
    const archive = buildZip([{ name: "word/document.xml", data: docxXml(""), method: 0 }, { name: badName, data: "x", method: 0 }]);
    assert.throws(
      () => parseZipDirectory(archive),
      (error) => error instanceof OfficePreviewError && error.code === "OFFICE_PATH_TRAVERSAL",
      badName,
    );
    const preview = previewOfficeBuffer(archive, "sample.docx");
    assert.equal(preview.ok, false);
    assert.equal(preview.kind, "error");
    assert.equal(preview.code, "OFFICE_PATH_TRAVERSAL");
    assert.equal(preview.error, "OFFICE_PATH_TRAVERSAL");
  }
});

test("corrupt zips return explicit failures instead of throwing", () => {
  const invalid = previewOfficeBuffer(Buffer.from("this is not a zip"), "broken.docx");
  assert.equal(invalid.ok, false);
  assert.equal(invalid.code, "OFFICE_INVALID_ZIP");
  const valid = minimalDocxZip();
  const truncated = previewOfficeBuffer(valid.subarray(0, valid.length - 5), "broken.docx");
  assert.equal(truncated.code, "OFFICE_INVALID_ZIP");

  const badHeader = Buffer.from(valid);
  const directory = parseZipDirectory(badHeader);
  const documentEntry = directory.entries.find((entry) => entry.name === "word/document.xml");
  badHeader.writeUInt32LE(0, documentEntry.localHeaderOffset);
  const headerResult = previewOfficeBuffer(badHeader, "sample.docx");
  assert.equal(headerResult.ok, false);
  assert.equal(headerResult.code, "OFFICE_CORRUPT_ZIP");

  const badDeflate = Buffer.from(valid);
  const entry = parseZipDirectory(badDeflate).entries.find((candidate) => candidate.name === "word/document.xml");
  const nameLength = badDeflate.readUInt16LE(entry.localHeaderOffset + 26);
  const extraLength = badDeflate.readUInt16LE(entry.localHeaderOffset + 28);
  const dataStart = entry.localHeaderOffset + 30 + nameLength + extraLength;
  badDeflate.fill(0xff, dataStart, dataStart + entry.compressedSize);
  const deflateResult = previewOfficeBuffer(badDeflate, "sample.docx");
  assert.equal(deflateResult.code, "OFFICE_CORRUPT_ZIP");
});

test("docx paragraphs keep runs, tabs, breaks and entities; instruction text is ignored", () => {
  const body =
    '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Project &amp; Plan</w:t></w:r></w:p>' +
    '<w:p><w:r><w:t xml:space="preserve">Hello </w:t></w:r><w:r><w:t>world</w:t></w:r><w:r><w:tab/></w:r><w:r><w:t>next</w:t></w:r></w:p>' +
    '<w:p><w:r><w:t>Line</w:t><w:br/><w:t>two</w:t></w:r></w:p>' +
    '<w:p><w:r><w:instrText>HYPERLINK &quot;https://example.invalid/link&quot;</w:instrText></w:r></w:p>';
  const archive = buildZip([{ name: "word/document.xml", data: docxXml(body), method: 8 }]);
  const preview = previewOfficeBuffer(archive, "plan.docx");
  assert.equal(preview.ok, true);
  assert.equal(preview.kind, "docx");
  assert.deepEqual(preview.paragraphs, ["Project & Plan", "Hello world\tnext", "Line\ntwo"]);
  assert.equal(preview.truncated, false);
  assert.equal(preview.text, "Project & Plan\n\nHello world\tnext\n\nLine\ntwo");
  assert.equal(preview.text.includes("https://example.invalid"), false);
});

test("docx paragraph count is capped", () => {
  const paragraphs = Array.from({ length: OFFICE_LIMITS.docxParagraphs + 5 }, (_, index) => '<w:p><w:r><w:t>p' + index + '</w:t></w:r></w:p>').join("");
  const archive = buildZip([{ name: "word/document.xml", data: docxXml(paragraphs), method: 8 }]);
  const preview = previewOfficeBuffer(archive, "long.docx");
  assert.equal(preview.ok, true);
  assert.equal(preview.paragraphs.length, OFFICE_LIMITS.docxParagraphs);
  assert.equal(preview.paragraphs[0], "p0");
  assert.equal(preview.paragraphs[OFFICE_LIMITS.docxParagraphs - 1], "p" + (OFFICE_LIMITS.docxParagraphs - 1));
  assert.equal(preview.truncated, true);
});

test("pptx slides are ordered numerically and only slide parts are read", () => {
  const presentation = { name: "ppt/presentation.xml", data: '<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>', method: 8 };
  const archive = buildZip([
    presentation,
    { name: "ppt/slides/slide10.xml", data: slideXml('<a:p><a:r><a:t>Tenth</a:t></a:r></a:p>'), method: 8 },
    { name: "ppt/slides/slide2.xml", data: slideXml('<a:p><a:r><a:t>One</a:t></a:r><a:br/><a:r><a:t>Two</a:t></a:r></a:p><a:p><a:r><a:t>Second</a:t></a:r></a:p>'), method: 8 },
    { name: "ppt/slides/slide1.xml", data: slideXml('<a:p><a:r><a:t>Hel</a:t></a:r><a:r><a:t>lo &amp; hi</a:t></a:r></a:p><a:p><a:r><a:t>Intro</a:t></a:r></a:p>'), method: 0 },
    { name: "ppt/slides/_rels/slide1.xml.rels", data: '<Relationships><Relationship Target="https://example.invalid"/></Relationships>', method: 8 },
    { name: "ppt/slideLayouts/slideLayout1.xml", data: slideXml('<a:p><a:r><a:t>Layout only</a:t></a:r></a:p>'), method: 8 },
  ]);
  const preview = previewOfficeBuffer(archive, "deck.pptx");
  assert.equal(preview.ok, true);
  assert.equal(preview.kind, "pptx");
  assert.deepEqual(preview.slides.map((slide) => slide.index), [1, 2, 10]);
  assert.deepEqual(preview.slides[0].texts, ["Hello & hi", "Intro"]);
  assert.deepEqual(preview.slides[1].texts, ["One\nTwo", "Second"]);
  assert.deepEqual(preview.slides[2].texts, ["Tenth"]);
  assert.equal(preview.truncated, false);
  assert.equal(preview.text.includes("https://example.invalid"), false);
  assert.equal(preview.text.includes("Layout only"), false);
});

test("pptx slide count is capped at 60", () => {
  const entries = [
    { name: "ppt/presentation.xml", data: '<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>', method: 8 },
  ];
  for (let index = OFFICE_LIMITS.pptxSlides + 1; index >= 1; index -= 1) {
    entries.push({
      name: "ppt/slides/slide" + index + ".xml",
      data: slideXml('<a:p><a:r><a:t>Slide ' + index + '</a:t></a:r></a:p>'),
      method: 8,
    });
  }
  const preview = previewOfficeBuffer(buildZip(entries), "many.pptx");
  assert.equal(preview.ok, true);
  assert.equal(preview.slides.length, OFFICE_LIMITS.pptxSlides);
  assert.equal(preview.slides[0].index, 1);
  assert.equal(preview.slides[OFFICE_LIMITS.pptxSlides - 1].index, OFFICE_LIMITS.pptxSlides);
  assert.deepEqual(preview.slides[OFFICE_LIMITS.pptxSlides - 1].texts, ["Slide " + OFFICE_LIMITS.pptxSlides]);
  assert.equal(preview.truncated, true);
});

test("xlsx reads sheet names, shared strings, inline values, booleans and formulas", () => {
  const sharedStrings =
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<si><t>Hello &amp; welcome</t></si>' +
    '<si><r><t>Rich</t></r><r><t xml:space="preserve"> Text</t></r><rPh sb="0" eb="1"><t>phonetic</t></rPh></si>' +
    '</sst>';
  const workbook = workbookXml(
    '<sheet name="Summary &amp; Notes" sheetId="1" r:id="rId1"/>' +
    '<sheet name="Data" sheetId="2" r:id="rId2"/>',
  );
  const rels =
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="/xl/worksheets/sheet2.xml"/>' +
    '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="http://example.invalid/ext.xml" TargetMode="External"/>' +
    '</Relationships>';
  const sheet1 = worksheetXml(
    '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>Inline</t></is></c></row>' +
    '<row r="2"><c r="A2"><v>42</v></c><c r="B2" t="b"><v>1</v></c><c r="C2"><f>SUM(A2:B2)</f><v>43</v></c><c r="D2"><f>SUM(A2:B2)</f></c></row>' +
    '<row r="4"><c r="B4" t="s"><v>1</v></c><c r="D4" t="str"><f>&quot;x&quot;</f><v>x</v></c></row>',
  );
  const sheet2 = worksheetXml('<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>3.14</v></c></row>');
  const archive = buildZip([
    { name: "xl/workbook.xml", data: workbook, method: 8 },
    { name: "xl/_rels/workbook.xml.rels", data: rels, method: 8 },
    { name: "xl/sharedStrings.xml", data: sharedStrings, method: 8 },
    { name: "xl/worksheets/sheet1.xml", data: sheet1, method: 8 },
    { name: "xl/worksheets/sheet2.xml", data: sheet2, method: 0 },
  ]);
  const preview = previewOfficeBuffer(archive, "book.xlsx");
  assert.equal(preview.ok, true);
  assert.equal(preview.kind, "xlsx");
  assert.deepEqual(preview.sheets.map((sheet) => sheet.name), ["Summary & Notes", "Data"]);
  assert.deepEqual(preview.sheets[0].rows, [
    ["Hello & welcome", "", "Inline"],
    ["42", "TRUE", "43", "=SUM(A2:B2)"],
    [],
    ["", "Rich Text", "", "x"],
  ]);
  assert.deepEqual(preview.sheets[1].rows, [["Hello & welcome", "3.14"]]);
  assert.equal(preview.sheets[0].truncated, false);
  assert.equal(preview.truncated, false);
});

test("xlsx caps cell length, columns and rows per sheet", () => {
  const longValue = "x".repeat(OFFICE_LIMITS.cellChars + 100);
  const shared = '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>' + longValue + '</t></si></sst>';
  const rows = [
    '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="AY1"><v>51</v></c></row>',
    '<row r="2"><c r="A2" t="inlineStr"><is><t>short</t></is></c></row>',
  ];
  for (let index = 3; index <= OFFICE_LIMITS.xlsxRows + 5; index += 1) {
    rows.push('<row r="' + index + '"><c r="A' + index + '"><v>' + index + '</v></c></row>');
  }
  const archive = buildZip([
    { name: "xl/workbook.xml", data: workbookXml('<sheet name="Rows" sheetId="1" r:id="rId1"/>'), method: 8 },
    { name: "xl/sharedStrings.xml", data: shared, method: 8 },
    { name: "xl/worksheets/sheet1.xml", data: worksheetXml(rows.join("")), method: 8 },
  ]);
  const preview = previewOfficeBuffer(archive, "caps.xlsx");
  assert.equal(preview.ok, true);
  const sheet = preview.sheets[0];
  assert.equal(sheet.name, "Rows");
  assert.equal(sheet.rows.length, OFFICE_LIMITS.xlsxRows);
  assert.equal(sheet.rows[0][0].length, OFFICE_LIMITS.cellChars);
  assert.equal(sheet.rows[0][0], "x".repeat(OFFICE_LIMITS.cellChars));
  assert.equal(sheet.rows[0].length, 1);
  assert.deepEqual(sheet.rows[1], ["short"]);
  assert.equal(sheet.rows[OFFICE_LIMITS.xlsxRows - 1][0], String(OFFICE_LIMITS.xlsxRows));
  assert.equal(sheet.truncated, true);
  assert.equal(preview.truncated, true);
});

test("xlsx sheet count is capped at 20 and falls back to numeric sheet parts", () => {
  const defs = [];
  const entries = [];
  for (let index = 1; index <= OFFICE_LIMITS.xlsxSheets + 1; index += 1) {
    defs.push('<sheet name="S' + index + '" sheetId="' + index + '" r:id="rId' + index + '"/>');
    entries.push({
      name: "xl/worksheets/sheet" + index + ".xml",
      data: worksheetXml('<row r="1"><c r="A1"><v>' + index + '</v></c></row>'),
      method: index % 2 === 0 ? 8 : 0,
    });
  }
  entries.push({ name: "xl/workbook.xml", data: workbookXml(defs.join("")), method: 8 });
  const preview = previewOfficeBuffer(buildZip(entries), "many-sheets.xlsx");
  assert.equal(preview.ok, true);
  assert.equal(preview.sheets.length, OFFICE_LIMITS.xlsxSheets);
  assert.equal(preview.sheets[0].name, "S1");
  assert.deepEqual(preview.sheets[0].rows, [["1"]]);
  assert.deepEqual(preview.sheets[OFFICE_LIMITS.xlsxSheets - 1].rows, [[String(OFFICE_LIMITS.xlsxSheets)]]);
  assert.equal(preview.truncated, true);
});

test("kind is cross-checked between extension and zip entries", () => {
  const archive = minimalDocxZip();
  assert.equal(previewOfficeBuffer(archive, "renamed.bin").kind, "docx");
  assert.equal(previewOfficeBuffer(archive, "renamed.bin").ok, true);

  const mismatch = previewOfficeBuffer(archive, "deck.pptx");
  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.code, "OFFICE_KIND_MISMATCH");

  const macro = previewOfficeBuffer(archive, "macro.docm");
  assert.equal(macro.ok, false);
  assert.equal(macro.code, "OFFICE_UNSUPPORTED_EXTENSION");

  const plain = previewOfficeBuffer(buildZip([{ name: "readme.txt", data: "hi", method: 0 }]), "readme.txt");
  assert.equal(plain.ok, false);
  assert.equal(plain.code, "OFFICE_UNSUPPORTED_EXTENSION");

  const tooBig = previewOfficeBuffer(archive, "sample.docx", { maxBytes: 16 });
  assert.equal(tooBig.ok, false);
  assert.equal(tooBig.code, "OFFICE_TOO_LARGE");
});

test("previewOfficeFile enforces allowed roots, symlink confinement and size limits", async () => {
  const work = mkdtempSync(join(tmpdir(), "hx-office-"));
  const root = join(work, "root");
  const outside = join(work, "outside");
  mkdirSync(root);
  mkdirSync(outside);
  try {
    const insideFile = join(root, "inside.docx");
    const outsideFile = join(outside, "outside.docx");
    writeFileSync(insideFile, minimalDocxZip());
    writeFileSync(outsideFile, minimalDocxZip());

    const allowed = await previewOfficeFile(insideFile, { allowedRoots: [root] });
    assert.equal(allowed.ok, true);
    assert.equal(allowed.kind, "docx");
    assert.deepEqual(allowed.paragraphs, ["Inside root"]);

    const denied = await previewOfficeFile(outsideFile, { allowedRoots: [root] });
    assert.equal(denied.ok, false);
    assert.equal(denied.code, "OFFICE_OUTSIDE_ROOT");

    symlinkSync(outside, join(root, "escape"), "junction");
    const linked = await previewOfficeFile(join(root, "escape", "outside.docx"), { allowedRoots: [root] });
    assert.equal(linked.ok, false);
    assert.equal(linked.code, "OFFICE_SYMLINK_ESCAPE");

    const oversized = await previewOfficeFile(insideFile, { allowedRoots: [root], maxBytes: 16 });
    assert.equal(oversized.ok, false);
    assert.equal(oversized.code, "OFFICE_TOO_LARGE");

    const missing = await previewOfficeFile(join(root, "missing.docx"), { allowedRoots: [root] });
    assert.equal(missing.ok, false);
    assert.equal(missing.code, "OFFICE_NOT_FOUND");

    const unrestricted = await previewOfficeFile(outsideFile);
    assert.equal(unrestricted.ok, true);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
