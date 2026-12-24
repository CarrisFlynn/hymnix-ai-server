/**
 * Read-only preview core for .docx, .pptx and .xlsx files.
 *
 * The parser is deliberately self-contained: OOXML is a ZIP of XML parts, and the
 * preview only needs text and basic spreadsheet positions. No macros are executed,
 * no relationships or external links are followed, and no network is used. The ZIP
 * reader trusts the central directory, handles stored and deflated entries, ignores
 * CRC values, and refuses archives that exceed fixed count/size limits.
 */
import { open, realpath } from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import { basename, extname, isAbsolute, relative, resolve, sep } from "node:path";
import { inflateRawSync } from "node:zlib";

export type OfficeKind = "docx" | "pptx" | "xlsx";
export type OfficeErrorCode =
  | "OFFICE_INVALID_ARGUMENT" | "OFFICE_UNSUPPORTED_EXTENSION" | "OFFICE_UNSUPPORTED_KIND" | "OFFICE_KIND_MISMATCH"
  | "OFFICE_NOT_FOUND" | "OFFICE_NOT_A_FILE" | "OFFICE_OUTSIDE_ROOT" | "OFFICE_SYMLINK_ESCAPE"
  | "OFFICE_TOO_LARGE" | "OFFICE_READ_FAILED" | "OFFICE_INVALID_ZIP" | "OFFICE_CORRUPT_ZIP"
  | "OFFICE_UNSUPPORTED_ZIP" | "OFFICE_ZIP_LIMIT" | "OFFICE_PATH_TRAVERSAL" | "OFFICE_MISSING_PART" | "OFFICE_INTERNAL";

/** Thrown by the low-level helpers; previewOfficeFile/Buffer return a failure value instead. */
export class OfficePreviewError extends Error {
  readonly code: OfficeErrorCode;
  constructor(code: OfficeErrorCode, message: string) {
    super(message); this.name = "OfficePreviewError"; this.code = code;
  }
}

export const OFFICE_LIMITS = {
  fileBytes: 25 * 1024 * 1024, zipEntries: 2000, zipUncompressedBytes: 25 * 1024 * 1024, docxParagraphs: 1000,
  paragraphChars: 2000, pptxSlides: 60, pptxTextsPerSlide: 100, pptxTextChars: 1000, xlsxSheets: 20,
  xlsxRows: 200, xlsxColumns: 50, xlsxSheetNameChars: 100, cellChars: 500, previewChars: 500000, textChars: 50000,
} as const;

export interface ZipLimits { maxEntries: number; maxTotalUncompressed: number; }
export const DEFAULT_ZIP_LIMITS: ZipLimits = { maxEntries: OFFICE_LIMITS.zipEntries, maxTotalUncompressed: OFFICE_LIMITS.zipUncompressedBytes };
export interface ZipEntry {
  name: string; method: number; compressedSize: number; uncompressedSize: number;
  localHeaderOffset: number; flags: number; isDirectory: boolean;
}
export interface ZipDirectory { entries: ZipEntry[]; totalUncompressed: number; }
export interface DocxPreview { ok: true; kind: "docx"; paragraphs: string[]; truncated: boolean; text: string; }
export interface PptxSlide { index: number; texts: string[]; }
export interface PptxPreview { ok: true; kind: "pptx"; slides: PptxSlide[]; truncated: boolean; text: string; }
export interface XlsxSheet { name: string; rows: string[][]; truncated: boolean; }
export interface XlsxPreview { ok: true; kind: "xlsx"; sheets: XlsxSheet[]; truncated: boolean; text: string; }
export interface OfficePreviewFailure {
  ok: false; kind: "error"; code: OfficeErrorCode; error: OfficeErrorCode; message: string;
}
export type OfficePreview = DocxPreview | PptxPreview | XlsxPreview | OfficePreviewFailure;
export interface OfficePreviewOptions { allowedRoots?: string[]; maxBytes?: number; zipLimits?: Partial<ZipLimits>; }
export interface OfficeBufferOptions { maxBytes?: number; zipLimits?: Partial<ZipLimits>; }
type OfficePreviewSuccess = DocxPreview | PptxPreview | XlsxPreview;

function failure(code: OfficeErrorCode, message: string): OfficePreviewFailure {
  const safe = message.slice(0, 300);
  return { ok: false, kind: "error", code, error: code, message: safe };
}

function failureFromError(error: unknown): OfficePreviewFailure {
  if (error instanceof OfficePreviewError) return failure(error.code, error.message);
  const detail = error instanceof Error ? error.message : String(error);
  return failure("OFFICE_INTERNAL", "Office preview failed: " + detail.slice(0, 160));
}

function asBuffer(input: Uint8Array): Buffer {
  return Buffer.isBuffer(input) ? input : Buffer.from(input);
}

function normalizeZipLimits(input?: Partial<ZipLimits>): ZipLimits {
  const limits = input && typeof input === "object" ? input : {};
  const maxEntries = limits.maxEntries ?? DEFAULT_ZIP_LIMITS.maxEntries;
  const maxTotalUncompressed = limits.maxTotalUncompressed ?? DEFAULT_ZIP_LIMITS.maxTotalUncompressed;
  if (!Number.isSafeInteger(maxEntries) || maxEntries < 1) {
    throw new OfficePreviewError("OFFICE_INVALID_ARGUMENT", "maxEntries must be a positive integer");
  }
  if (!Number.isSafeInteger(maxTotalUncompressed) || maxTotalUncompressed < 1) {
    throw new OfficePreviewError("OFFICE_INVALID_ARGUMENT", "maxTotalUncompressed must be a positive integer");
  }
  return { maxEntries, maxTotalUncompressed };
}

function validateEntryName(name: string): { isDirectory: boolean; key: string } {
  if (!name || name.includes("\0")) {
    throw new OfficePreviewError("OFFICE_CORRUPT_ZIP", "ZIP entry has an invalid name");
  }
  const isDirectory = name.endsWith("/");
  const path = isDirectory ? name.slice(0, -1) : name;
  if (!path) throw new OfficePreviewError("OFFICE_CORRUPT_ZIP", "ZIP entry has an empty name");
  if (name.includes("\\") || path.startsWith("/") || /^[A-Za-z]:/.test(path)) {
    throw new OfficePreviewError("OFFICE_PATH_TRAVERSAL", "ZIP entry uses an unsafe path");
  }
  const segments = path.split("/");
  if (segments.some((part) => part === ".." || part === ".")) {
    throw new OfficePreviewError("OFFICE_PATH_TRAVERSAL", "ZIP entry attempts path traversal");
  }
  if (segments.some((part) => part === "")) {
    throw new OfficePreviewError("OFFICE_CORRUPT_ZIP", "ZIP entry path contains an empty segment");
  }
  return { isDirectory, key: path };
}

/**
 * Read the ZIP central directory. Throws OfficePreviewError with a stable code.
 * Entry names are validated even when the caller will only read a few of them.
 */
export function parseZipDirectory(input: Uint8Array, limits?: Partial<ZipLimits>): ZipDirectory {
  const buf = asBuffer(input);
  const lim = normalizeZipLimits(limits);
  if (buf.length < 22) throw new OfficePreviewError("OFFICE_INVALID_ZIP", "Not a ZIP archive");

  let eocd = -1;
  const floor = Math.max(0, buf.length - 22 - 0xffff);
  for (let at = buf.length - 22; at >= floor; at -= 1) {
    if (buf.readUInt32LE(at) === 0x06054b50 && at + 22 + buf.readUInt16LE(at + 20) === buf.length) {
      eocd = at;
      break;
    }
  }
  if (eocd < 0) throw new OfficePreviewError("OFFICE_INVALID_ZIP", "ZIP end record was not found");

  const disk = buf.readUInt16LE(eocd + 4);
  const cdDisk = buf.readUInt16LE(eocd + 6);
  const onDisk = buf.readUInt16LE(eocd + 8);
  const total = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (disk !== 0 || cdDisk !== 0 || onDisk !== total) {
    throw new OfficePreviewError("OFFICE_UNSUPPORTED_ZIP", "Multi-disk ZIP archives are not supported");
  }
  if (total === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new OfficePreviewError("OFFICE_UNSUPPORTED_ZIP", "ZIP64 archives are not supported");
  }
  if (total > lim.maxEntries) {
    throw new OfficePreviewError("OFFICE_ZIP_LIMIT", "ZIP entry count exceeds the preview limit");
  }
  if (cdOffset + cdSize > eocd) {
    throw new OfficePreviewError("OFFICE_CORRUPT_ZIP", "ZIP central directory is out of bounds");
  }

  const entries: ZipEntry[] = [];
  const seen = new Set<string>();
  let totalUncompressed = 0;
  let pos = cdOffset;
  const cdEnd = cdOffset + cdSize;
  for (let index = 0; index < total; index += 1) {
    if (pos + 46 > cdEnd || buf.readUInt32LE(pos) !== 0x02014b50) {
      throw new OfficePreviewError("OFFICE_CORRUPT_ZIP", "ZIP central directory entry is malformed");
    }
    const flags = buf.readUInt16LE(pos + 8);
    const method = buf.readUInt16LE(pos + 10);
    const compressedSize = buf.readUInt32LE(pos + 20);
    const uncompressedSize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const diskStart = buf.readUInt16LE(pos + 34);
    const localHeaderOffset = buf.readUInt32LE(pos + 42);
    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff || localHeaderOffset === 0xffffffff) {
      throw new OfficePreviewError("OFFICE_UNSUPPORTED_ZIP", "ZIP64 entries are not supported");
    }
    if (diskStart !== 0) {
      throw new OfficePreviewError("OFFICE_UNSUPPORTED_ZIP", "Multi-disk ZIP entries are not supported");
    }
    if ((flags & 0x41) !== 0) {
      throw new OfficePreviewError("OFFICE_UNSUPPORTED_ZIP", "Encrypted ZIP entries are not supported");
    }
    if (method !== 0 && method !== 8) {
      throw new OfficePreviewError("OFFICE_UNSUPPORTED_ZIP", "ZIP compression method is not supported");
    }
    const next = pos + 46 + nameLen + extraLen + commentLen;
    if (next > cdEnd) {
      throw new OfficePreviewError("OFFICE_CORRUPT_ZIP", "ZIP entry extends past the central directory");
    }
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString("utf8");
    const checked = validateEntryName(name);
    if (seen.has(checked.key)) throw new OfficePreviewError("OFFICE_CORRUPT_ZIP", "ZIP contains duplicate entries");
    seen.add(checked.key);
    if (uncompressedSize > lim.maxTotalUncompressed - totalUncompressed) {
      throw new OfficePreviewError("OFFICE_ZIP_LIMIT", "ZIP uncompressed size exceeds the preview limit");
    }
    totalUncompressed += uncompressedSize;
    entries.push({
      name,
      method,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
      flags,
      isDirectory: checked.isDirectory,
    });
    pos = next;
  }
  if (pos !== cdEnd) throw new OfficePreviewError("OFFICE_CORRUPT_ZIP", "ZIP central directory size is inconsistent");
  return { entries, totalUncompressed };
}

/** Decode one central-directory entry. Throws OfficePreviewError for damaged data. */
export function readZipEntry(input: Uint8Array, entry: ZipEntry): Buffer {
  const buf = asBuffer(input);
  if (entry.isDirectory) return Buffer.alloc(0);
  const local = entry.localHeaderOffset;
  if (local < 0 || local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) {
    throw new OfficePreviewError("OFFICE_CORRUPT_ZIP", "ZIP local header is missing");
  }
  const flags = buf.readUInt16LE(local + 6);
  const method = buf.readUInt16LE(local + 8);
  if ((flags & 0x41) !== 0) throw new OfficePreviewError("OFFICE_UNSUPPORTED_ZIP", "Encrypted ZIP entries are not supported");
  if (method !== entry.method) throw new OfficePreviewError("OFFICE_CORRUPT_ZIP", "ZIP compression method disagrees with its directory");
  const nameLen = buf.readUInt16LE(local + 26);
  const extraLen = buf.readUInt16LE(local + 28);
  const start = local + 30 + nameLen + extraLen;
  const end = start + entry.compressedSize;
  if (start > buf.length || end > buf.length) {
    throw new OfficePreviewError("OFFICE_CORRUPT_ZIP", "ZIP entry data is truncated");
  }
  const data = buf.subarray(start, end);
  if (entry.method === 0) {
    if (entry.compressedSize !== entry.uncompressedSize) {
      throw new OfficePreviewError("OFFICE_CORRUPT_ZIP", "Stored ZIP entry has inconsistent sizes");
    }
    return Buffer.from(data);
  }
  if (entry.method !== 8) throw new OfficePreviewError("OFFICE_UNSUPPORTED_ZIP", "ZIP compression method is not supported");
  let out: Buffer;
  try {
    out = inflateRawSync(data, { maxOutputLength: Math.max(1, entry.uncompressedSize) });
  } catch {
    throw new OfficePreviewError("OFFICE_CORRUPT_ZIP", "Deflated ZIP entry could not be decoded");
  }
  if (out.length !== entry.uncompressedSize) {
    throw new OfficePreviewError("OFFICE_CORRUPT_ZIP", "Deflated ZIP entry has an unexpected size");
  }
  return out;
}

interface XmlTag { local: string; closing: boolean; selfClosing: boolean; attrs: Record<string, string>; }

const XML_NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decodeXmlEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (whole, body: string) => {
    if (XML_NAMED[body]) return XML_NAMED[body];
    const hex = body.startsWith("#x");
    const value = Number.parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
    if (!Number.isFinite(value) || value < 0 || value > 0x10ffff || (value >= 0xd800 && value <= 0xdfff)) return whole;
    return String.fromCodePoint(value);
  }).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
}

function scanXml(xml: string, handlers: { open?: (tag: XmlTag) => void; close?: (tag: XmlTag) => void; text?: (text: string) => void }): void {
  let pos = 0;
  while (pos < xml.length) {
    const lt = xml.indexOf("<", pos);
    if (lt < 0) {
      handlers.text?.(decodeXmlEntities(xml.slice(pos)));
      break;
    }
    if (lt > pos) handlers.text?.(decodeXmlEntities(xml.slice(pos, lt)));
    if (xml.startsWith("<!--", lt)) {
      const end = xml.indexOf("-->", lt + 4);
      pos = end < 0 ? xml.length : end + 3;
      continue;
    }
    if (xml.startsWith("<![CDATA[", lt)) {
      const end = xml.indexOf("]]>", lt + 9);
      handlers.text?.(xml.slice(lt + 9, end < 0 ? xml.length : end));
      if (end < 0) break;
      pos = end + 3;
      continue;
    }
    if (xml.startsWith("<?", lt)) {
      const end = xml.indexOf("?>", lt + 2);
      pos = end < 0 ? xml.length : end + 2;
      continue;
    }
    if (xml.startsWith("<!", lt)) {
      let at = lt + 2, quote = "", depth = 0;
      for (; at < xml.length; at += 1) {
        const ch = xml[at];
        if (quote) { if (ch === quote) quote = ""; }
        else if (ch === '"' || ch === "'") quote = ch;
        else if (ch === "[") depth += 1;
        else if (ch === "]") depth = Math.max(0, depth - 1);
        else if (ch === ">" && depth === 0) { at += 1; break; }
      }
      pos = at;
      continue;
    }
    let gt = lt + 1;
    let quote = "";
    for (; gt < xml.length; gt += 1) {
      const ch = xml[gt];
      if (quote) {
        if (ch === quote) quote = "";
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === ">") {
        break;
      }
    }
    if (gt >= xml.length) break;
    let inside = xml.slice(lt + 1, gt).trim();
    pos = gt + 1;
    if (!inside) continue;
    let closing = false;
    if (inside.startsWith("/")) {
      closing = true;
      inside = inside.slice(1).trim();
    }
    let selfClosing = false;
    if (!closing && inside.endsWith("/")) {
      selfClosing = true;
      inside = inside.slice(0, -1).trim();
    }
    let nameEnd = 0;
    while (nameEnd < inside.length && !/\s/.test(inside[nameEnd])) nameEnd += 1;
    const name = inside.slice(0, nameEnd);
    if (!name) continue;
    const colon = name.lastIndexOf(":");
    const local = colon >= 0 ? name.slice(colon + 1) : name;
    const attrs: Record<string, string> = {};
    if (!closing && nameEnd < inside.length) {
      const attrText = inside.slice(nameEnd);
      const attrRe = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
      let match: RegExpExecArray | null;
      while ((match = attrRe.exec(attrText)) !== null) {
        attrs[match[1]] = decodeXmlEntities(match[2] ?? match[3] ?? "");
      }
    }
    const tag: XmlTag = { local, closing, selfClosing, attrs };
    if (closing) handlers.close?.(tag);
    else {
      handlers.open?.(tag);
      if (selfClosing) handlers.close?.(tag);
    }
  }
}

function extractParagraphs(xml: string, options: { maxParagraphs: number; maxLength: number; budget: { remaining: number } }): { paragraphs: string[]; truncated: boolean } {
  const paragraphs: string[] = [];
  const stack: string[][] = [];
  let textDepth = 0;
  let truncated = false;
  scanXml(xml, {
    open(tag) {
      if (tag.local === "p") stack.push([]);
      else if (tag.local === "t") textDepth += 1;
      else if (stack.length > 0) {
        if (tag.local === "tab") stack[stack.length - 1].push("\t");
        else if (tag.local === "br" || tag.local === "cr") stack[stack.length - 1].push("\n");
      }
    },
    close(tag) {
      if (tag.local === "t") {
        if (textDepth > 0) textDepth -= 1;
        return;
      }
      if (tag.local !== "p") return;
      const parts = stack.pop();
      if (!parts) return;
      const clean = parts.join("").replace(/\r\n?/g, "\n").trim();
      if (!clean) return;
      if (paragraphs.length >= options.maxParagraphs) { truncated = true; return; }
      let paragraph = clean;
      if (paragraph.length > options.maxLength) { paragraph = paragraph.slice(0, options.maxLength); truncated = true; }
      if (options.budget.remaining <= 0) { truncated = true; return; }
      if (paragraph.length > options.budget.remaining) { paragraph = paragraph.slice(0, options.budget.remaining); truncated = true; }
      options.budget.remaining -= paragraph.length;
      paragraphs.push(paragraph);
    },
    text(text) {
      if (textDepth > 0 && stack.length > 0) stack[stack.length - 1].push(text);
    },
  });
  return { paragraphs, truncated };
}

function clipText(value: string): { text: string; truncated: boolean } {
  if (value.length <= OFFICE_LIMITS.textChars) return { text: value, truncated: false };
  return { text: value.slice(0, OFFICE_LIMITS.textChars), truncated: true };
}

function partXml(buf: Buffer, entry: ZipEntry): string {
  return readZipEntry(buf, entry).toString("utf8").replace(/^\uFEFF/, "");
}

function previewDocx(buf: Buffer, files: Map<string, ZipEntry>): DocxPreview {
  const main = files.get("word/document.xml");
  if (!main) throw new OfficePreviewError("OFFICE_MISSING_PART", "This Word file has no word/document.xml part");
  const parsed = extractParagraphs(partXml(buf, main), { maxParagraphs: OFFICE_LIMITS.docxParagraphs, maxLength: OFFICE_LIMITS.paragraphChars, budget: { remaining: OFFICE_LIMITS.previewChars } });
  const clipped = clipText(parsed.paragraphs.join("\n\n"));
  return { ok: true, kind: "docx", paragraphs: parsed.paragraphs, truncated: parsed.truncated || clipped.truncated, text: clipped.text };
}

function previewPptx(buf: Buffer, files: Map<string, ZipEntry>): PptxPreview {
  const found: Array<{ index: number; entry: ZipEntry }> = [];
  for (const entry of files.values()) {
    const match = /^ppt\/slides\/slide(\d+)\.xml$/.exec(entry.name);
    if (match) found.push({ index: Number.parseInt(match[1], 10), entry });
  }
  found.sort((left, right) => left.index - right.index || left.entry.name.localeCompare(right.entry.name));
  let truncated = found.length > OFFICE_LIMITS.pptxSlides;
  const budget = { remaining: OFFICE_LIMITS.previewChars };
  const slides: PptxSlide[] = found.slice(0, OFFICE_LIMITS.pptxSlides).map(({ index, entry }) => {
    const parsed = extractParagraphs(partXml(buf, entry), { maxParagraphs: OFFICE_LIMITS.pptxTextsPerSlide, maxLength: OFFICE_LIMITS.pptxTextChars, budget });
    if (parsed.truncated) truncated = true;
    return { index, texts: parsed.paragraphs };
  });
  const simple = slides.map((slide) => "Slide " + slide.index + "\n" + slide.texts.join("\n")).join("\n\n");
  const clipped = clipText(simple);
  return { ok: true, kind: "pptx", slides, truncated: truncated || clipped.truncated, text: clipped.text };
}

function lettersToColumn(letters: string): number {
  let value = 0;
  for (const ch of letters.toUpperCase()) value = value * 26 + (ch.charCodeAt(0) - 64);
  return value;
}

function resolveXlsxTarget(target: string): string | null {
  const clean = target.trim();
  if (!clean || clean.includes("\\") || clean.includes("\0") || clean.startsWith("#") || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(clean)) {
    return null;
  }
  const parts = (clean.startsWith("/") ? clean.slice(1) : "xl/" + clean).split("/");
  const out: string[] = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (out.length <= 1) return null;
      out.pop();
      continue;
    }
    out.push(part);
  }
  if (out.length < 2 || out[0] !== "xl") return null;
  return out.join("/");
}

function parseWorkbookRels(xml: string): Map<string, string> {
  const map = new Map<string, string>();
  scanXml(xml, {
    open(tag) {
      if (tag.local !== "Relationship") return;
      const id = tag.attrs.Id;
      const target = tag.attrs.Target;
      if (!id || !target) return;
      if ((tag.attrs.TargetMode || "").toLowerCase() === "external") return;
      if (!(tag.attrs.Type || "").endsWith("/worksheet")) return;
      const resolved = resolveXlsxTarget(target);
      if (resolved) map.set(id, resolved);
    },
  });
  return map;
}

function parseSharedStrings(xml: string): string[] {
  const strings: string[] = [];
  let inSi = false;
  let inText = false;
  let phonetic = 0;
  let parts: string[] = [];
  scanXml(xml, {
    open(tag) {
      if (tag.local === "si") {
        inSi = true;
        phonetic = 0;
        parts = [];
      } else if (!inSi) return;
      else if (tag.local === "rPh") phonetic += 1;
      else if (tag.local === "t" && phonetic === 0) inText = true;
    },
    close(tag) {
      if (tag.local === "t") inText = false;
      else if (tag.local === "rPh" && phonetic > 0) phonetic -= 1;
      else if (tag.local === "si" && inSi) {
        strings.push(parts.join(""));
        inSi = false;
        inText = false;
      }
    },
    text(text) {
      if (inSi && inText && phonetic === 0) parts.push(text);
    },
  });
  return strings;
}

interface PendingCell {
  row: number; col: number; type: string; value: string; formula: string; inline: string;
  hasValue: boolean; hasFormula: boolean; inValue: boolean; inFormula: boolean; inInline: boolean; inText: boolean;
}

function parseWorksheet(xml: string, shared: string[], budget: { remaining: number }): { rows: string[][]; truncated: boolean } {
  const rows: Array<Array<string | undefined>> = [];
  let truncated = false;
  let currentRow = 0;
  let lastRow = 0;
  let nextCol = 0;
  let cell: PendingCell | null = null;
  const ensureRow = (rowNo: number): Array<string | undefined> | null => {
    if (rowNo < 1 || rowNo > OFFICE_LIMITS.xlsxRows) return null;
    while (rows.length < rowNo) rows.push([]);
    return rows[rowNo - 1];
  };
  scanXml(xml, {
    open(tag) {
      if (tag.local === "row") {
        cell = null;
        const stated = Number(tag.attrs.r);
        const rowNo = Number.isSafeInteger(stated) && stated > 0 ? stated : lastRow + 1;
        currentRow = rowNo;
        lastRow = rowNo;
        nextCol = 0;
        if (rowNo > OFFICE_LIMITS.xlsxRows) truncated = true;
        else ensureRow(rowNo);
        return;
      }
      if (tag.local === "c") {
        let rowNo = currentRow || 1;
        let colNo = nextCol + 1;
        const ref = /^([A-Za-z]{1,3})([1-9]\d*)$/.exec(tag.attrs.r || "");
        if (ref) {
          colNo = lettersToColumn(ref[1]);
          rowNo = Number(ref[2]);
          if (Number.isSafeInteger(rowNo) && rowNo > 0) lastRow = Math.max(lastRow, rowNo);
        }
        nextCol = colNo;
        currentRow = rowNo;
        if (!Number.isSafeInteger(rowNo) || rowNo < 1 || rowNo > OFFICE_LIMITS.xlsxRows || colNo < 1 || colNo > OFFICE_LIMITS.xlsxColumns) {
          truncated = true;
          cell = null;
          return;
        }
        ensureRow(rowNo);
        cell = { row: rowNo, col: colNo, type: tag.attrs.t || "n", value: "", formula: "", inline: "",
          hasValue: false, hasFormula: false, inValue: false, inFormula: false, inInline: false, inText: false };
        return;
      }
      if (!cell) return;
      if (tag.local === "v") {
        cell.inValue = true;
        cell.hasValue = true;
      } else if (tag.local === "f") {
        cell.inFormula = true;
        cell.hasFormula = true;
      } else if (tag.local === "is") {
        cell.inInline = true;
      } else if (tag.local === "t" && cell.inInline) {
        cell.inText = true;
      }
    },
    close(tag) {
      if (tag.local === "v" && cell) {
        cell.inValue = false;
        return;
      }
      if (tag.local === "f" && cell) {
        cell.inFormula = false;
        return;
      }
      if (tag.local === "t" && cell) {
        cell.inText = false;
        return;
      }
      if (tag.local === "is" && cell) {
        cell.inInline = false;
        cell.inText = false;
        return;
      }
      if (tag.local === "c" && cell) {
        const done = cell;
        cell = null;
        let raw = "";
        if (done.type === "inlineStr" && done.inline) raw = done.inline;
        else if (done.hasValue) {
          if (done.type === "s") {
            const sharedIndex = Number.parseInt(done.value, 10);
            raw = Number.isSafeInteger(sharedIndex) && sharedIndex >= 0 && sharedIndex < shared.length ? shared[sharedIndex] : "";
          } else if (done.type === "b") {
            raw = done.value === "1" ? "TRUE" : done.value === "0" ? "FALSE" : done.value;
          } else {
            raw = done.value;
          }
        } else if (done.inline) raw = done.inline;
        else if (done.hasFormula) raw = "=" + done.formula;
        if (!raw) return;
        let clipped = raw;
        if (clipped.length > OFFICE_LIMITS.cellChars) {
          clipped = clipped.slice(0, OFFICE_LIMITS.cellChars);
          truncated = true;
        }
        if (budget.remaining <= 0) {
          truncated = true;
          return;
        }
        if (clipped.length > budget.remaining) {
          clipped = clipped.slice(0, budget.remaining);
          truncated = true;
        }
        budget.remaining -= clipped.length;
        const row = ensureRow(done.row);
        if (row) row[done.col - 1] = clipped;
        return;
      }
      if (tag.local === "row") {
        cell = null;
        currentRow = 0;
        nextCol = 0;
      }
    },
    text(text) {
      if (!cell) return;
      if (cell.inValue) cell.value += text;
      else if (cell.inFormula) cell.formula += text;
      else if (cell.inInline && cell.inText) cell.inline += text;
    },
  });
  const normalized = rows.map((row) => {
    const out = Array.from(row, (value) => value ?? "");
    while (out.length > 0 && out[out.length - 1] === "") out.pop();
    return out;
  });
  return { rows: normalized, truncated };
}

function previewXlsx(buf: Buffer, files: Map<string, ZipEntry>): XlsxPreview {
  const workbook = files.get("xl/workbook.xml");
  if (!workbook) throw new OfficePreviewError("OFFICE_MISSING_PART", "This Excel file has no xl/workbook.xml part");
  const sheetDefs: Array<{ name: string; rId?: string }> = [];
  scanXml(partXml(buf, workbook), {
    open(tag) {
      if (tag.local !== "sheet") return;
      if (sheetDefs.length > OFFICE_LIMITS.xlsxSheets) return;
      sheetDefs.push({
        name: tag.attrs.name || "Sheet" + (sheetDefs.length + 1),
        rId: tag.attrs["r:id"] || tag.attrs.id,
      });
    },
  });
  let truncated = sheetDefs.length > OFFICE_LIMITS.xlsxSheets;
  const selected = sheetDefs.slice(0, OFFICE_LIMITS.xlsxSheets);
  const relsEntry = files.get("xl/_rels/workbook.xml.rels");
  const rels = relsEntry ? parseWorkbookRels(partXml(buf, relsEntry)) : new Map<string, string>();
  const sharedEntry = files.get("xl/sharedStrings.xml");
  const shared = sharedEntry ? parseSharedStrings(partXml(buf, sharedEntry)) : [];
  const budget = { remaining: OFFICE_LIMITS.previewChars };
  const sheets: XlsxSheet[] = [];
  selected.forEach((definition, index) => {
    let name = definition.name;
    if (name.length > OFFICE_LIMITS.xlsxSheetNameChars) {
      name = name.slice(0, OFFICE_LIMITS.xlsxSheetNameChars);
      truncated = true;
    }
    const mapped = definition.rId ? rels.get(definition.rId) : undefined;
    const entry = (mapped ? files.get(mapped) : undefined) || files.get("xl/worksheets/sheet" + (index + 1) + ".xml");
    if (!entry) throw new OfficePreviewError("OFFICE_MISSING_PART", "Worksheet part for " + name + " is missing");
    const parsed = parseWorksheet(partXml(buf, entry), shared, budget);
    if (parsed.truncated) truncated = true;
    sheets.push({ name, rows: parsed.rows, truncated: parsed.truncated });
  });
  const simple = sheets.map((sheet) => "[" + sheet.name + "]\n" + sheet.rows.map((row) => row.join("\t")).join("\n")).join("\n\n");
  const clipped = clipText(simple);
  return { ok: true, kind: "xlsx", sheets, truncated: truncated || clipped.truncated, text: clipped.text };
}

const MACRO_EXTENSIONS = new Set([".docm", ".dotm", ".pptm", ".potm", ".xlsm", ".xltm", ".xlam"]);

function detectKind(fileName: string, names: string[]): OfficeKind {
  const extension = extname(fileName).toLowerCase();
  if (MACRO_EXTENSIONS.has(extension)) {
    throw new OfficePreviewError("OFFICE_UNSUPPORTED_EXTENSION", "Macro-enabled Office files are not previewed");
  }
  const extensionKind: OfficeKind | null =
    extension === ".docx" ? "docx" : extension === ".pptx" ? "pptx" : extension === ".xlsx" ? "xlsx" : null;
  const has = new Set(names);
  const marks: OfficeKind[] = [];
  if (has.has("word/document.xml")) marks.push("docx");
  if (has.has("ppt/presentation.xml") || names.some((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))) marks.push("pptx");
  if (has.has("xl/workbook.xml") || names.some((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))) marks.push("xlsx");
  const entryKind = marks.length === 1 ? marks[0] : null;
  if (extensionKind && entryKind && extensionKind !== entryKind) {
    throw new OfficePreviewError("OFFICE_KIND_MISMATCH", "File extension and Office parts disagree");
  }
  if (extensionKind) return extensionKind;
  if (entryKind) return entryKind;
  if (extension) throw new OfficePreviewError("OFFICE_UNSUPPORTED_EXTENSION", "Only .docx, .pptx and .xlsx files are previewed");
  throw new OfficePreviewError("OFFICE_UNSUPPORTED_KIND", "Could not identify this file as Word, PowerPoint or Excel");
}

/** Parse an in-memory OOXML archive. Returns a failure value instead of throwing. */
export function previewOfficeBuffer(input: Uint8Array, fileName = "", options: OfficeBufferOptions = {}): OfficePreview {
  try {
    const buf = asBuffer(input);
    const opts = options && typeof options === "object" ? options : {};
    const maxBytes = opts.maxBytes ?? OFFICE_LIMITS.fileBytes;
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new OfficePreviewError("OFFICE_INVALID_ARGUMENT", "maxBytes must be a positive integer");
    if (buf.length > maxBytes) throw new OfficePreviewError("OFFICE_TOO_LARGE", "File exceeds maxBytes");
    const directory = parseZipDirectory(buf, opts.zipLimits);
    const files = new Map<string, ZipEntry>();
    const names: string[] = [];
    for (const entry of directory.entries) {
      if (entry.isDirectory) continue;
      files.set(entry.name, entry);
      names.push(entry.name);
    }
    const kind = detectKind(fileName, names);
    const preview: OfficePreviewSuccess = kind === "docx" ? previewDocx(buf, files) : kind === "pptx" ? previewPptx(buf, files) : previewXlsx(buf, files);
    return preview;
  } catch (error) {
    return failureFromError(error);
  }
}

function isWithin(root: string, target: string): boolean {
  const rel = relative(root, target);
  return rel === "" || (rel !== ".." && !rel.startsWith(".." + sep) && !isAbsolute(rel));
}

async function readBounded(handle: FileHandle, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  const chunkSize = 256 * 1024;
  while (true) {
    const size = Math.min(chunkSize, maxBytes - total + 1);
    const chunk = Buffer.allocUnsafe(size);
    const { bytesRead } = await handle.read(chunk, 0, size, null);
    if (bytesRead === 0) break;
    total += bytesRead;
    if (total > maxBytes) throw new OfficePreviewError("OFFICE_TOO_LARGE", "File exceeds maxBytes");
    chunks.push(chunk.subarray(0, bytesRead));
  }
  return Buffer.concat(chunks, total);
}

/**
 * Preview a local Office file. The promise resolves to a typed failure value for
 * missing/unreadable files, root or symlink escapes, size limits, and bad ZIPs.
 */
export async function previewOfficeFile(filePath: string, options: OfficePreviewOptions = {}): Promise<OfficePreview> {
  try {
    if (typeof filePath !== "string" || !filePath.trim() || filePath.includes("\0")) throw new OfficePreviewError("OFFICE_INVALID_ARGUMENT", "filePath must be a non-empty path");
    const opts = options && typeof options === "object" ? options : {};
    const maxBytes = opts.maxBytes ?? OFFICE_LIMITS.fileBytes;
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new OfficePreviewError("OFFICE_INVALID_ARGUMENT", "maxBytes must be a positive integer");
    if (opts.allowedRoots !== undefined && !Array.isArray(opts.allowedRoots)) throw new OfficePreviewError("OFFICE_INVALID_ARGUMENT", "allowedRoots must be an array of paths");
    const lexicalTarget = resolve(filePath);
    const roots: Array<{ lexical: string; real: string }> = [];
    if (opts.allowedRoots !== undefined) {
      for (const rawRoot of opts.allowedRoots) {
        if (typeof rawRoot !== "string" || !rawRoot.trim() || rawRoot.includes("\0")) throw new OfficePreviewError("OFFICE_INVALID_ARGUMENT", "allowedRoots must contain valid paths");
        const lexical = resolve(rawRoot);
        let real: string;
        try {
          real = await realpath(lexical);
        } catch {
          continue;
        }
        roots.push({ lexical, real });
      }
      if (!roots.some((root) => isWithin(root.lexical, lexicalTarget))) throw new OfficePreviewError("OFFICE_OUTSIDE_ROOT", "File is outside the allowed roots");
    }
    let realTarget: string;
    try {
      realTarget = await realpath(lexicalTarget);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | null)?.code;
      if (code === "ENOENT" || code === "ENOTDIR") throw new OfficePreviewError("OFFICE_NOT_FOUND", "File was not found");
      throw new OfficePreviewError("OFFICE_READ_FAILED", "File could not be resolved");
    }
    if (opts.allowedRoots !== undefined && !roots.some((root) => isWithin(root.real, realTarget))) throw new OfficePreviewError("OFFICE_SYMLINK_ESCAPE", "File resolves through a link outside the allowed roots");
    let handle: FileHandle;
    try {
      handle = await open(realTarget, "r");
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | null)?.code;
      if (code === "ENOENT" || code === "ENOTDIR") throw new OfficePreviewError("OFFICE_NOT_FOUND", "File was not found");
      throw new OfficePreviewError("OFFICE_READ_FAILED", "File could not be opened");
    }
    try {
      const info = await handle.stat();
      if (!info.isFile()) throw new OfficePreviewError("OFFICE_NOT_A_FILE", "Path is not a regular file");
      if (info.size > maxBytes) throw new OfficePreviewError("OFFICE_TOO_LARGE", "File exceeds maxBytes");
      const bytes = await readBounded(handle, maxBytes);
      return previewOfficeBuffer(bytes, basename(lexicalTarget), { maxBytes, zipLimits: opts.zipLimits });
    } finally {
      await handle.close().catch(() => {});
    }
  } catch (error) {
    return failureFromError(error);
  }
}
