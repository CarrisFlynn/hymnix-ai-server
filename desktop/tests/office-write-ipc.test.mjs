import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { stripTypeScriptTypes } from "node:module";
import vm from "node:vm";
import {
  callLocalTool, configureTools, hasLocalTool, isDangerousTool, listToolDefs, officeAllowedRoots, officeWriteAllowedRoots, resolveOfficeWritePath,
} from "../src/main/agent-tools.ts";
import { clearGrants, grantAccess } from "../src/main/access-grants.ts";
import { createDocx, createPptx, createXlsx, OFFICE_WRITE_LIMITS } from "../src/main/office-write.ts";
import { previewOfficeFile } from "../src/main/office-preview.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");
const START = "// ---------- office write IPC ----------";
const END = "// ---------- end office write IPC ----------";

function extractIpcBlock() {
  const text = read("src/main/main.ts");
  const start = text.indexOf(START);
  const end = text.indexOf(END);
  assert.ok(start >= 0 && end > start, "main.ts must delimit the office write IPC block");
  return text.slice(start, end + END.length);
}

function createHarness(overrides = {}) {
  const handlers = new Map();
  const calls = { docx: [], pptx: [], xlsx: [], senders: 0 };
  const deps = {
    assertSender: () => { calls.senders += 1; },
    officeAllowedRoots: () => ["HOST_ROOT", "HOST_GRANT"],
    officeWriteAllowedRoots: () => ["HOST_ROOT", "HOST_GRANT"],
    resolveOfficeWritePath: (raw) => typeof raw === "string" && raw.trim()
      ? { ok: true, path: raw.trim() }
      : { ok: false, code: "OFFICE_INVALID_ARGUMENT", message: "path must be a non-empty string" },
    createDocx: async (...args) => { calls.docx.push(JSON.parse(JSON.stringify(args))); return { ok: true, path: args[1], bytes: 11, paragraphs: 2 }; },
    createPptx: async (...args) => { calls.pptx.push(JSON.parse(JSON.stringify(args))); return { ok: true, path: args[1], bytes: 22, slides: 3 }; },
    createXlsx: async (...args) => { calls.xlsx.push(JSON.parse(JSON.stringify(args))); return { ok: true, path: args[1], bytes: 33, sheets: 4 }; },
    ...overrides,
  };
  const script = stripTypeScriptTypes(extractIpcBlock(), { mode: "strip" });
  const context = vm.createContext({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    assertSender: deps.assertSender,
    officeAllowedRoots: deps.officeAllowedRoots,
    officeWriteAllowedRoots: deps.officeWriteAllowedRoots,
    resolveOfficeWritePath: deps.resolveOfficeWritePath,
    createDocx: deps.createDocx,
    createPptx: deps.createPptx,
    createXlsx: deps.createXlsx,
  });
  new vm.Script(script + "\nregisterOfficeWriteIpc();", { filename: "main-office-write-ipc.js" }).runInContext(context);
  const invoke = async (channel, input) => {
    const handler = handlers.get(channel);
    assert.ok(handler, "missing IPC handler: " + channel);
    const value = await handler({ sender: { getURL: () => "app://hymnix/index.html" } }, input);
    return value === undefined ? value : JSON.parse(JSON.stringify(value));
  };
  return { handlers, calls, invoke };
}

function makeWorkspace() {
  const dir = mkdtempSync(join(tmpdir(), "hx-office-write-ipc-"));
  mkdirSync(join(dir, "docs"), { recursive: true });
  configureTools(dir);
  return dir;
}

test("main.ts registers office write channels, validates raw input and forwards only host options", async () => {
  assert.ok(read("src/main/main.ts").includes("registerOfficeWriteIpc();"), "main must register the office write IPC");
  const { handlers, calls, invoke } = createHarness();
  assert.deepEqual([...handlers.keys()].sort(), ["office:create-docx", "office:create-pptx", "office:create-xlsx"]);

  for (const raw of [null, undefined, "text", 5, [], true]) {
    for (const channel of handlers.keys()) {
      const bad = await invoke(channel, raw);
      assert.deepEqual(bad, { ok: false, code: "OFFICE_INVALID_ARGUMENT", message: "Office write request must be an object with a path" });
    }
  }
  assert.equal(calls.docx.length + calls.pptx.length + calls.xlsx.length, 0, "invalid requests must not reach the core");
  assert.ok(calls.senders >= 18, "every request passes the sender check");

  const unresolved = await invoke("office:create-docx", { path: "", paragraphs: ["x"] });
  assert.equal(unresolved.ok, false); assert.equal(unresolved.code, "OFFICE_INVALID_ARGUMENT");
  assert.equal(calls.docx.length, 0, "path errors stop before the core");

  const forged = { allowedRoots: ["C:/evil"], overwrite: true };
  const docx = await invoke("office:create-docx", { path: "out.docx", title: "T", paragraphs: ["a", "b"], ...forged });
  assert.deepEqual(docx, { ok: true, path: "out.docx", bytes: 11, paragraphs: 2 });
  assert.equal(calls.docx.length, 1);
  assert.deepEqual(calls.docx[0][0], { title: "T", paragraphs: ["a", "b"] });
  assert.equal(calls.docx[0][1], "out.docx");
  assert.deepEqual(calls.docx[0][2], { allowedRoots: ["HOST_ROOT", "HOST_GRANT"], overwrite: true });

  const pptx = await invoke("office:create-pptx", { path: "deck.pptx", title: "D", slides: [{ title: "S1", bullets: ["b"], notes: ["n"] }], ...forged });
  assert.deepEqual(pptx, { ok: true, path: "deck.pptx", bytes: 22, slides: 3 });
  assert.deepEqual(calls.pptx[0][0], { title: "D", slides: [{ title: "S1", bullets: ["b"], notes: ["n"] }] });
  assert.deepEqual(calls.pptx[0][2], { allowedRoots: ["HOST_ROOT", "HOST_GRANT"], overwrite: true });

  const xlsx = await invoke("office:create-xlsx", { path: "book.xlsx", title: "B", sheets: [{ name: "Data", rows: [["a"]] }], ...forged });
  assert.deepEqual(xlsx, { ok: true, path: "book.xlsx", bytes: 33, sheets: 4 });
  assert.deepEqual(calls.xlsx[0][0], { title: "B", sheets: [{ name: "Data", rows: [["a"]] }] });
  assert.deepEqual(calls.xlsx[0][2], { allowedRoots: ["HOST_ROOT", "HOST_GRANT"], overwrite: true });

  await invoke("office:create-docx", { path: "plain.docx", paragraphs: ["x"] });
  assert.equal(calls.docx[1][0].title, undefined);
  assert.equal(calls.docx[1][2].overwrite, undefined, "omitted overwrite stays undefined so the core default (false) applies");
});

test("office write IPC passes core failures through and converts thrown errors to typed failures", async () => {
  const failure = { ok: false, code: "OFFICE_ALREADY_EXISTS", message: "Output file already exists" };
  const { invoke } = createHarness({ createDocx: async () => failure });
  const result = await invoke("office:create-docx", { path: "same.docx", paragraphs: ["x"] });
  assert.deepEqual(result, failure);
  const thrown = createHarness({ createPptx: async () => { throw new Error("boom"); } });
  const failed = await thrown.invoke("office:create-pptx", { path: "bad.pptx", slides: [{ title: "S" }] });
  assert.equal(failed.ok, false);
  assert.equal(failed.code, "OFFICE_INTERNAL");
  assert.deepEqual(Object.keys(failed).sort(), ["code", "message", "ok"]);
  assert.match(failed.message, /boom/);
  const resolveFail = { ok: false, code: "OFFICE_INVALID_ARGUMENT", message: "bad path" };
  const rejected = createHarness({ resolveOfficeWritePath: () => resolveFail, createXlsx: async () => { throw new Error("must not run"); } });
  assert.deepEqual(await rejected.invoke("office:create-xlsx", { path: 5, sheets: [] }), resolveFail);
});

test("office tools expose bounded schemas and are classified as dangerous", () => {
  const defs = new Map(listToolDefs().map((tool) => [tool.name, tool]));
  const docx = defs.get("office.create_docx");
  const pptx = defs.get("office.create_pptx");
  const xlsx = defs.get("office.create_xlsx");
  assert.ok(docx && pptx && xlsx, "all three office create tools must be registered");
  for (const name of ["office.create_docx", "office.create_pptx", "office.create_xlsx"]) {
    assert.equal(hasLocalTool(name), true);
    assert.equal(isDangerousTool(name), true, name + " must require approval");
  }
  assert.equal(isDangerousTool("office.preview"), false, "preview stays read-only");

  assert.deepEqual(docx.schema.required, ["path", "paragraphs"]);
  assert.equal(docx.schema.properties.path.type, "string");
  assert.equal(docx.schema.properties.title.type, "string");
  assert.equal(docx.schema.properties.title.maxLength, OFFICE_WRITE_LIMITS.titleChars);
  assert.equal(docx.schema.properties.paragraphs.type, "array");
  assert.equal(docx.schema.properties.paragraphs.maxItems, OFFICE_WRITE_LIMITS.docxParagraphs);
  assert.equal(docx.schema.properties.paragraphs.items.maxLength, OFFICE_WRITE_LIMITS.paragraphChars);
  assert.equal(docx.schema.properties.overwrite.type, "boolean");
  assert.ok(!docx.schema.required.includes("overwrite"));

  assert.deepEqual(pptx.schema.required, ["path", "slides"]);
  assert.equal(pptx.schema.properties.slides.minItems, 1);
  assert.equal(pptx.schema.properties.slides.maxItems, OFFICE_WRITE_LIMITS.pptxSlides);
  const slide = pptx.schema.properties.slides.items;
  assert.deepEqual(slide.required, ["title"]);
  assert.equal(slide.properties.title.maxLength, OFFICE_WRITE_LIMITS.pptxTextChars);
  assert.equal(slide.properties.bullets.maxItems, OFFICE_WRITE_LIMITS.pptxTextsPerSlide - 1);
  assert.equal(slide.properties.notes.maxItems, OFFICE_WRITE_LIMITS.pptxTextsPerSlide);
  assert.equal(slide.properties.notes.items.maxLength, OFFICE_WRITE_LIMITS.pptxTextChars);

  assert.deepEqual(xlsx.schema.required, ["path", "sheets"]);
  assert.equal(xlsx.schema.properties.sheets.minItems, 1);
  assert.equal(xlsx.schema.properties.sheets.maxItems, OFFICE_WRITE_LIMITS.xlsxSheets);
  const sheet = xlsx.schema.properties.sheets.items;
  assert.deepEqual(sheet.required, ["name", "rows"]);
  assert.equal(sheet.properties.name.maxLength, OFFICE_WRITE_LIMITS.xlsxSheetNameChars);
  assert.equal(sheet.properties.rows.maxItems, OFFICE_WRITE_LIMITS.xlsxRows);
  assert.equal(sheet.properties.rows.items.maxItems, OFFICE_WRITE_LIMITS.xlsxColumns);
  assert.equal(sheet.properties.rows.items.items.maxLength, OFFICE_WRITE_LIMITS.xlsxCellChars);
  assert.equal(xlsx.schema.properties.overwrite.type, "boolean");
});

test("office tools create real files, default to no overwrite and enforce the workspace root", async (t) => {
  const ws = makeWorkspace();
  const outside = mkdtempSync(join(tmpdir(), "hx-office-outside-"));
  t.after(() => { clearGrants(); rmSync(ws, { recursive: true, force: true, maxRetries: 3 }); rmSync(outside, { recursive: true, force: true, maxRetries: 3 }); });

  const docx = await callLocalTool("office.create_docx", { path: "docs/report.docx", title: "Report", paragraphs: ["Hello", "World"] });
  assert.equal(docx.ok, true);
  assert.equal(docx.result.ok, true);
  assert.equal(docx.result.path, resolve(ws, "docs", "report.docx"));
  assert.ok(docx.result.bytes > 0);
  assert.equal(docx.result.paragraphs, 3);
  assert.deepEqual(Object.keys(docx.result).sort(), ["bytes", "ok", "paragraphs", "path"]);
  assert.deepEqual((await previewOfficeFile(docx.result.path)).paragraphs, ["Report", "Hello", "World"]);

  const blocked = await callLocalTool("office.create_docx", { path: "docs/report.docx", paragraphs: ["Replacement"] });
  assert.equal(blocked.ok, true);
  assert.equal(blocked.result.ok, false);
  assert.equal(blocked.result.code, "OFFICE_ALREADY_EXISTS");
  assert.deepEqual((await previewOfficeFile(docx.result.path)).paragraphs, ["Report", "Hello", "World"]);
  const replaced = await callLocalTool("office.create_docx", { path: "docs/report.docx", paragraphs: ["Replacement"], overwrite: true });
  assert.equal(replaced.result.ok, true);
  assert.deepEqual((await previewOfficeFile(docx.result.path)).paragraphs, ["Replacement"]);

  const pptx = await callLocalTool("office.create_pptx", { path: "docs/deck.pptx", slides: [{ title: "One", bullets: ["B1"], notes: ["N1"] }, { title: "Two" }] });
  assert.equal(pptx.result.ok, true);
  assert.equal(pptx.result.path, resolve(ws, "docs", "deck.pptx"));
  assert.equal(pptx.result.slides, 2);
  const deck = await previewOfficeFile(pptx.result.path);
  assert.equal(deck.ok, true); assert.equal(deck.kind, "pptx"); assert.equal(deck.slides.length, 2);

  const xlsx = await callLocalTool("office.create_xlsx", { path: "docs/book.xlsx", title: "Book", sheets: [{ name: "Data", rows: [["A", "1"], ["B", "2"]] }, { name: "Empty", rows: [] }] });
  assert.equal(xlsx.result.ok, true);
  assert.equal(xlsx.result.path, resolve(ws, "docs", "book.xlsx"));
  assert.equal(xlsx.result.sheets, 2);
  const book = await previewOfficeFile(xlsx.result.path);
  assert.equal(book.ok, true); assert.equal(book.kind, "xlsx");
  assert.deepEqual(book.sheets[0].rows.slice(0, 2), [["A", "1"], ["B", "2"]]);

  const escape = await callLocalTool("office.create_docx", { path: join(outside, "evil.docx"), paragraphs: ["x"], allowedRoots: [outside] });
  assert.equal(escape.result.ok, false);
  assert.equal(escape.result.code, "OFFICE_OUTSIDE_ROOT");
  assert.equal(existsSync(join(outside, "evil.docx")), false, "renderer-supplied allowedRoots must be ignored");
  const traversal = await callLocalTool("office.create_docx", { path: "../outside/evil.docx", paragraphs: ["x"] });
  assert.equal(traversal.result.code, "OFFICE_OUTSIDE_ROOT");
  const missingParent = await callLocalTool("office.create_docx", { path: "missing/out.docx", paragraphs: ["x"] });
  assert.equal(missingParent.result.code, "OFFICE_PARENT_NOT_FOUND");
  const wrongExt = await callLocalTool("office.create_docx", { path: "docs/note.txt", paragraphs: ["x"] });
  assert.equal(wrongExt.result.code, "OFFICE_UNSUPPORTED_EXTENSION");
  const badOverwrite = await callLocalTool("office.create_docx", { path: "docs/bad.docx", paragraphs: ["x"], overwrite: "yes" });
  assert.equal(badOverwrite.result.code, "OFFICE_INVALID_ARGUMENT");
  const badPath = await callLocalTool("office.create_pptx", { path: "", slides: [{ title: "S" }] });
  assert.equal(badPath.result.code, "OFFICE_INVALID_ARGUMENT");
  assert.equal(existsSync(join(ws, "docs", "bad.docx")), false);

  grantAccess(outside, "write");
  const granted = await callLocalTool("office.create_docx", { path: join(outside, "granted.docx"), paragraphs: ["granted"] });
  assert.equal(granted.result.ok, true);
  assert.equal(granted.result.path, resolve(outside, "granted.docx"));
});

test("office write IPC works end-to-end with the real core and root policy", async (t) => {
  const ws = makeWorkspace();
  const outside = mkdtempSync(join(tmpdir(), "hx-office-ipc-outside-"));
  t.after(() => { clearGrants(); rmSync(ws, { recursive: true, force: true, maxRetries: 3 }); rmSync(outside, { recursive: true, force: true, maxRetries: 3 }); });
  assert.deepEqual(officeAllowedRoots(), [ws]);
  const { invoke } = createHarness({ officeWriteAllowedRoots, resolveOfficeWritePath, createDocx, createPptx, createXlsx });

  const docx = await invoke("office:create-docx", { path: "docs/ipc.docx", title: "IPC", paragraphs: ["one"] });
  assert.equal(docx.ok, true);
  assert.equal(docx.path, resolve(ws, "docs", "ipc.docx"));
  assert.equal(docx.paragraphs, 2);
  assert.deepEqual((await previewOfficeFile(docx.path)).paragraphs, ["IPC", "one"]);

  const pptx = await invoke("office:create-pptx", { path: "docs/ipc.pptx", slides: [{ title: "S1" }] });
  assert.equal(pptx.ok, true); assert.equal(pptx.slides, 1);
  const xlsx = await invoke("office:create-xlsx", { path: "docs/ipc.xlsx", sheets: [{ name: "Data", rows: [["v"]] }] });
  assert.equal(xlsx.ok, true); assert.equal(xlsx.sheets, 1);

  const exists = await invoke("office:create-docx", { path: "docs/ipc.docx", paragraphs: ["again"] });
  assert.equal(exists.ok, false); assert.equal(exists.code, "OFFICE_ALREADY_EXISTS");
  const overwritten = await invoke("office:create-docx", { path: "docs/ipc.docx", paragraphs: ["again"], overwrite: true });
  assert.equal(overwritten.ok, true);
  assert.deepEqual((await previewOfficeFile(overwritten.path)).paragraphs, ["again"]);

  const outsidePath = join(outside, "escape.docx");
  const denied = await invoke("office:create-docx", { path: outsidePath, paragraphs: ["x"], allowedRoots: [outside] });
  assert.equal(denied.ok, false); assert.equal(denied.code, "OFFICE_OUTSIDE_ROOT");
  assert.equal(existsSync(outsidePath), false);
  const emptyPath = await invoke("office:create-docx", { path: "   ", paragraphs: ["x"] });
  assert.equal(emptyPath.ok, false); assert.equal(emptyPath.code, "OFFICE_INVALID_ARGUMENT");
  const nulPath = await invoke("office:create-xlsx", { path: "docs/a\0.xlsx", sheets: [] });
  assert.equal(nulPath.ok, false); assert.equal(nulPath.code, "OFFICE_INVALID_ARGUMENT");
  assert.deepEqual(Object.keys(emptyPath).sort(), ["code", "message", "ok"]);
});

test("resolveOfficeWritePath mirrors workspace resolution and officeAllowedRoots includes grants", (t) => {
  const ws = makeWorkspace();
  const extra = mkdtempSync(join(tmpdir(), "hx-office-helper-"));
  t.after(() => { clearGrants(); rmSync(ws, { recursive: true, force: true, maxRetries: 3 }); rmSync(extra, { recursive: true, force: true, maxRetries: 3 }); });
  assert.deepEqual(resolveOfficeWritePath("docs/a.docx"), { ok: true, path: resolve(ws, "docs", "a.docx") });
  assert.deepEqual(resolveOfficeWritePath(resolve(ws, "abs.docx")), { ok: true, path: resolve(ws, "abs.docx") });
  for (const bad of ["", "   ", "a\0b.docx", null, 7, []]) {
    const failure = resolveOfficeWritePath(bad);
    assert.equal(failure.ok, false);
    assert.equal(failure.code, "OFFICE_INVALID_ARGUMENT");
  }
  const readOnly = mkdtempSync(join(tmpdir(), "hx-office-helper-read-"));
  t.after(() => { clearGrants(); rmSync(readOnly, { recursive: true, force: true, maxRetries: 3 }); });
  grantAccess(extra, "write"); grantAccess(readOnly, "read");
  assert.deepEqual(officeAllowedRoots(), [ws, extra, readOnly]);
  assert.deepEqual(officeWriteAllowedRoots(), [ws, extra]);
});

test("preload and protocol expose typed office create methods", () => {
  const protocol = read("src/shared/protocol.ts");
  const preload = read("src/preload/preload.ts");
  for (const line of [
    "export type OfficeWriteFailure = { ok: false; code: OfficeWriteErrorCode; message: string };",
    "export type OfficeCreateDocxInput = { path: string; title?: string; paragraphs: string[]; overwrite?: boolean };",
    "export type OfficeCreatePptxInput = { path: string; title?: string; slides: OfficeCreatePptxSlide[]; overwrite?: boolean };",
    "export type OfficeCreateXlsxInput = { path: string; title?: string; sheets: OfficeCreateXlsxSheet[]; overwrite?: boolean };",
    "export type OfficeDocxWriteResult = { ok: true; path: string; bytes: number; paragraphs: number } | OfficeWriteFailure;",
    "export type OfficePptxWriteResult = { ok: true; path: string; bytes: number; slides: number } | OfficeWriteFailure;",
    "export type OfficeXlsxWriteResult = { ok: true; path: string; bytes: number; sheets: number } | OfficeWriteFailure;",
    "createDocx(input: OfficeCreateDocxInput): Promise<OfficeDocxWriteResult>;",
    "createPptx(input: OfficeCreatePptxInput): Promise<OfficePptxWriteResult>;",
    "createXlsx(input: OfficeCreateXlsxInput): Promise<OfficeXlsxWriteResult>;",
  ]) {
    assert.ok(protocol.includes(line), "protocol missing: " + line);
  }
  for (const line of [
    "createDocx: (input: OfficeCreateDocxInput): Promise<OfficeDocxWriteResult> => ipcRenderer.invoke(\"office:create-docx\", input),",
    "createPptx: (input: OfficeCreatePptxInput): Promise<OfficePptxWriteResult> => ipcRenderer.invoke(\"office:create-pptx\", input),",
    "createXlsx: (input: OfficeCreateXlsxInput): Promise<OfficeXlsxWriteResult> => ipcRenderer.invoke(\"office:create-xlsx\", input),",
  ]) {
    assert.ok(preload.includes(line), "preload missing: " + line);
  }
  assert.ok(preload.includes("OfficeCreateDocxInput") && preload.includes("OfficeDocxWriteResult"), "preload imports the write input/result types");
  assert.ok(!preload.includes("allowedRoots"), "preload must not let the renderer supply allowedRoots");
});
