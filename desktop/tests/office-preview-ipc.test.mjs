import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { stripTypeScriptTypes } from "node:module";
import vm from "node:vm";
import {
  callLocalTool, configureTools, hasLocalTool, isDangerousTool, listToolDefs, previewOfficePath,
} from "../src/main/agent-tools.ts";
import { grantAccess, clearGrants } from "../src/main/access-grants.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");

/** Minimal stored ZIP builder (the preview core ignores CRC values). */
function buildZip(entries) {
  const locals = [], centrals = []; let offset = 0;
  for (const [name, data] of entries) {
    const nameBuf = Buffer.from(name, "utf8"), raw = Buffer.from(data, "utf8");
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6);
    local.writeUInt32LE(raw.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, raw);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8);
    central.writeUInt32LE(raw.length, 20); central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(nameBuf.length, 28); central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);
    offset += local.length + nameBuf.length + raw.length;
  }
  const cd = Buffer.concat(centrals), eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

const DOCX_XML = '<w:document xmlns:w="x"><w:body><w:p><w:r><w:t>Hello office</w:t></w:r></w:p><w:p><w:r><w:t>Second paragraph</w:t></w:r></w:p></w:body></w:document>';
const PPTX = [
  ["ppt/presentation.xml", '<p:presentation xmlns:p="x"/>'],
  ["ppt/slides/slide1.xml", '<p:sld xmlns:p="x" xmlns:a="y"><a:p><a:r><a:t>Slide one text</a:t></a:r></a:p></p:sld>'],
];
const XLSX = [
  ["xl/workbook.xml", '<workbook xmlns:r="x"><sheets><sheet name="Data" r:id="rId1"/></sheets></workbook>'],
  ["xl/_rels/workbook.xml.rels", '<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'],
  ["xl/worksheets/sheet1.xml", '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Alpha</t></is></c><c r="B1"><v>42</v></c></row></sheetData></worksheet>'],
];

function makeWorkspace() {
  const dir = mkdtempSync(join(tmpdir(), "hx-office-ipc-"));
  mkdirSync(join(dir, "docs"), { recursive: true });
  writeFileSync(join(dir, "docs", "report.docx"), buildZip([["word/document.xml", DOCX_XML]]));
  writeFileSync(join(dir, "docs", "deck.pptx"), buildZip(PPTX));
  writeFileSync(join(dir, "docs", "book.xlsx"), buildZip(XLSX));
  writeFileSync(join(dir, "docs", "macro.docm"), buildZip([["word/document.xml", DOCX_XML]]));
  writeFileSync(join(dir, "docs", "broken.docx"), "not a zip archive");
  configureTools(dir);
  return dir;
}

function extractIpcBlock() {
  const text = read("src/main/main.ts");
  const start = text.indexOf("// ---------- office preview IPC ----------");
  const end = text.indexOf("// ---------- end office preview IPC ----------");
  assert.ok(start >= 0 && end > start, "main.ts must delimit the office preview IPC block");
  return text.slice(start, end + "// ---------- end office preview IPC ----------".length);
}

function createHarness() {
  const handlers = new Map();
  const script = stripTypeScriptTypes(extractIpcBlock(), { mode: "strip" });
  const context = vm.createContext({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    assertSender: () => {},
    previewOfficePath,
  });
  new vm.Script(script + "\nregisterOfficePreviewIpc();", { filename: "main-office-ipc.js" }).runInContext(context);
  const invoke = async (channel, input) => {
    const handler = handlers.get(channel);
    assert.ok(handler, "missing IPC handler: " + channel);
    const value = await handler({ sender: { getURL: () => "app://hymnix/index.html" } }, input);
    return value === undefined ? value : JSON.parse(JSON.stringify(value));
  };
  return { handlers, invoke };
}

test("office:preview IPC returns core OfficePreview results and typed failures", async () => {
  const ws = makeWorkspace();
  try {
    const { handlers, invoke } = createHarness();
    assert.equal(handlers.has("office:preview"), true);
    assert.ok(read("src/main/main.ts").includes("registerOfficePreviewIpc();"), "main must register the office IPC");

    const docx = await invoke("office:preview", { path: "docs/report.docx" });
    assert.equal(docx.ok, true); assert.equal(docx.kind, "docx");
    assert.deepEqual(docx.paragraphs, ["Hello office", "Second paragraph"]);
    assert.equal(docx.truncated, false); assert.match(docx.text, /Second paragraph/);
    assert.deepEqual(Object.keys(docx).sort(), ["kind", "ok", "paragraphs", "text", "truncated"]);

    const pptx = await invoke("office:preview", { path: join(ws, "docs", "deck.pptx") });
    assert.equal(pptx.ok, true); assert.equal(pptx.kind, "pptx");
    assert.deepEqual(pptx.slides, [{ index: 1, texts: ["Slide one text"] }]);
    assert.equal(pptx.truncated, false); assert.match(pptx.text, /Slide 1/);

    const xlsx = await invoke("office:preview", { path: "docs/book.xlsx" });
    assert.equal(xlsx.ok, true); assert.equal(xlsx.kind, "xlsx");
    assert.deepEqual(xlsx.sheets, [{ name: "Data", rows: [["Alpha", "42"]], truncated: false }]);
    assert.equal(xlsx.truncated, false); assert.match(xlsx.text, /\[Data\]/);

    const invalid = await invoke("office:preview", { path: "" });
    assert.equal(invalid.ok, false); assert.equal(invalid.kind, "error"); assert.equal(invalid.code, "OFFICE_INVALID_ARGUMENT"); assert.equal(invalid.error, "OFFICE_INVALID_ARGUMENT"); assert.equal(typeof invalid.message, "string");
    const nonObject = await invoke("office:preview", null);
    assert.equal(nonObject.code, "OFFICE_INVALID_ARGUMENT"); assert.equal(nonObject.kind, "error");

    const outside = await invoke("office:preview", { path: join(tmpdir(), "definitely-not-in-workspace.docx") });
    assert.equal(outside.code, "OFFICE_OUTSIDE_ROOT");
    const macro = await invoke("office:preview", { path: "docs/macro.docm" });
    assert.equal(macro.code, "OFFICE_UNSUPPORTED_EXTENSION");
    const broken = await invoke("office:preview", { path: "docs/broken.docx" });
    assert.equal(broken.ok, false); assert.equal(broken.kind, "error"); assert.equal(broken.code, "OFFICE_INVALID_ZIP");
    for (const failure of [invalid, outside, macro, broken]) {
      assert.deepEqual(Object.keys(failure).sort(), ["code", "error", "kind", "message", "ok"]);
      assert.equal(failure.ok, false); assert.equal(failure.kind, "error");
    }
  } finally { rmSync(ws, { recursive: true, force: true, maxRetries: 3 }); clearGrants(); }
});

test("office:preview accepts an access-granted folder via the IPC path", async () => {
  const ws = makeWorkspace();
  const extra = mkdtempSync(join(tmpdir(), "hx-office-granted-"));
  try {
    writeFileSync(join(extra, "granted.docx"), buildZip([["word/document.xml", DOCX_XML]]));
    const { invoke } = createHarness();
    const before = await invoke("office:preview", { path: join(extra, "granted.docx") });
    assert.equal(before.code, "OFFICE_OUTSIDE_ROOT");
    grantAccess(extra, "read");
    const after = await invoke("office:preview", { path: join(extra, "granted.docx") });
    assert.equal(after.ok, true); assert.equal(after.kind, "docx");
  } finally { rmSync(ws, { recursive: true, force: true, maxRetries: 3 }); rmSync(extra, { recursive: true, force: true, maxRetries: 3 }); clearGrants(); }
});

test("preload exposes window.hymnix.office.preview -> office:preview {path}", async () => {
  const calls = [];
  let exposed = null;
  let script = stripTypeScriptTypes(read("src/preload/preload.ts"), { mode: "strip" });
  script = script.replace(/import\s*\{[^}]*\}\s*from\s*"electron";/, "const { contextBridge, ipcRenderer } = globalThis.__electron;");
  script = script.replace(/import\s+type[^;]*;/g, "");
  const context = vm.createContext({
    __electron: {
      contextBridge: { exposeInMainWorld: (name, api) => { exposed = { name, api }; } },
      ipcRenderer: { invoke: async (channel, payload) => { calls.push({ channel, path: payload && payload.path }); return { ok: true, kind: "docx", paragraphs: [], truncated: false, text: "" }; }, on: () => {}, send: () => {}, removeListener: () => {} },
    },
  });
  new vm.Script(script, { filename: "preload-office.js" }).runInContext(context);
  assert.equal(exposed.name, "hymnix");
  assert.equal(typeof exposed.api.office.preview, "function");
  const value = await exposed.api.office.preview("docs/report.docx");
  assert.equal(value.kind, "docx");
  assert.deepEqual(calls, [{ channel: "office:preview", path: "docs/report.docx" }]);
});

test("protocol declares OfficePreviewResult / OfficeApi and DesktopApi.office matching the core shape", () => {
  const protocol = read("src/shared/protocol.ts");
  for (const token of ["OfficePreviewResult", "OfficeApi", "office: OfficeApi", "OfficeDocxPreview", "OfficePptxSlide", "OfficeXlsxSheet", "OfficePreviewFailure", "preview(path: string): Promise<OfficePreviewResult>"]) {
    assert.ok(protocol.includes(token), "protocol missing " + token);
  }
  for (const fragment of ["kind: \"docx\"; paragraphs: string[]; truncated: boolean; text: string", "kind: \"pptx\"; slides: OfficePptxSlide[]; truncated: boolean; text: string", "sheets: OfficeXlsxSheet[]; truncated: boolean; text: string", "ok: false; kind: \"error\"; code: OfficePreviewErrorCode; error: OfficePreviewErrorCode; message: string"]) {
    assert.ok(protocol.includes(fragment), "protocol shape drifted: " + fragment);
  }
});

test("office.preview local tool is registered danger:false with {path} and uses the shared preview", async () => {
  const defs = listToolDefs();
  const tool = defs.find((item) => item.name === "office.preview");
  assert.ok(tool, "office.preview tool must be registered");
  assert.equal(hasLocalTool("office.preview"), true);
  assert.equal(isDangerousTool("office.preview"), false);
  assert.equal(tool.schema.type, "object");
  assert.deepEqual(tool.schema.required, ["path"]);
  assert.equal(tool.schema.properties.path.type, "string");

  const ws = makeWorkspace();
  try {
    const ok = await callLocalTool("office.preview", { path: "docs/report.docx" });
    assert.equal(ok.ok, true); assert.equal(ok.result.ok, true); assert.equal(ok.result.kind, "docx"); assert.deepEqual(ok.result.paragraphs, ["Hello office", "Second paragraph"]);
    const missing = await callLocalTool("office.preview", {});
    assert.equal(missing.ok, true); assert.equal(missing.result.ok, false); assert.equal(missing.result.kind, "error"); assert.equal(missing.result.code, "OFFICE_INVALID_ARGUMENT");
    const outside = await callLocalTool("office.preview", { path: join(tmpdir(), "outside-hx.docx") });
    assert.equal(outside.ok, true); assert.equal(outside.result.ok, false); assert.equal(outside.result.code, "OFFICE_OUTSIDE_ROOT");
    const macro = await callLocalTool("office.preview", { path: "docs/macro.docm" });
    assert.equal(macro.result.ok, false); assert.equal(macro.result.code, "OFFICE_UNSUPPORTED_EXTENSION");
    const direct = await previewOfficePath("docs/deck.pptx");
    assert.equal(direct.ok, true); assert.equal(direct.kind, "pptx");
  } finally { rmSync(ws, { recursive: true, force: true, maxRetries: 3 }); clearGrants(); }
});
