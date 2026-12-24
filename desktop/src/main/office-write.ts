/**
 * Dependency-free OOXML writers for .docx, .pptx and .xlsx files.
 *
 * Files are pure data packages: XML parts inside a ZIP, built with Node's zlib
 * and a local CRC32 implementation. Nothing is evaluated as a macro, script or
 * external relationship. Every public helper returns a typed result value and
 * never throws raw: build output in memory first, then write it atomically
 * (temp file in the verified real parent directory, then rename).
 *
 * Safety defaults: overwrite is false (OPT-IN with { overwrite: true }); when
 * allowedRoots is present both the lexical path and the realpath-resolved parent
 * directory must stay inside the roots; symlink/junction targets are refused.
 */
import { randomBytes } from "node:crypto";
import { lstat, open, realpath, rename, stat, unlink } from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import type { Stats } from "node:fs";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { deflateRawSync } from "node:zlib";

export type OfficeWriteCode =
  | "OFFICE_INVALID_ARGUMENT"
  | "OFFICE_UNSUPPORTED_EXTENSION"
  | "OFFICE_OUTSIDE_ROOT"
  | "OFFICE_SYMLINK_ESCAPE"
  | "OFFICE_UNSAFE_TARGET"
  | "OFFICE_PARENT_NOT_FOUND"
  | "OFFICE_ALREADY_EXISTS"
  | "OFFICE_LIMIT_EXCEEDED"
  | "OFFICE_WRITE_FAILED"
  | "OFFICE_INTERNAL";

export interface OfficeWriteOptions {
  /** When present, writes must stay lexically and really inside one of these roots. */
  allowedRoots?: string[];
  /** Default false: an existing target fails with OFFICE_ALREADY_EXISTS. */
  overwrite?: boolean;
}

export interface DocxInput { title?: string; paragraphs: string[]; }
export interface PptxSlideInput { title: string; bullets?: string[]; notes?: string[]; }
export interface PptxInput { title?: string; slides: PptxSlideInput[]; }
export interface XlsxSheetInput { name: string; rows: string[][]; }
export interface XlsxInput { title?: string; sheets: XlsxSheetInput[]; }

export interface OfficeWriteFailure { ok: false; code: OfficeWriteCode; message: string; }
export interface DocxWriteSuccess { ok: true; path: string; bytes: number; paragraphs: number; }
export interface PptxWriteSuccess { ok: true; path: string; bytes: number; slides: number; }
export interface XlsxWriteSuccess { ok: true; path: string; bytes: number; sheets: number; }
export type DocxWriteResult = DocxWriteSuccess | OfficeWriteFailure;
export type PptxWriteResult = PptxWriteSuccess | OfficeWriteFailure;
export type XlsxWriteResult = XlsxWriteSuccess | OfficeWriteFailure;

/** Kept <= the limits accepted by office-preview.ts so round-trips do not truncate. */
export const OFFICE_WRITE_LIMITS = {
  docxParagraphs: 1000,
  paragraphChars: 2000,
  titleChars: 2000,
  pptxSlides: 60,
  pptxTextsPerSlide: 100,
  pptxTextChars: 1000,
  xlsxSheets: 20,
  xlsxRows: 200,
  xlsxColumns: 50,
  xlsxSheetNameChars: 31,
  xlsxCellChars: 500,
  packageUncompressedBytes: 20 * 1024 * 1024,
} as const;
const LIMITS = OFFICE_WRITE_LIMITS;

/** Thrown internally and converted to an OfficeWriteFailure by the public helpers. */
export class OfficeWriteError extends Error {
  readonly code: OfficeWriteCode;
  constructor(code: OfficeWriteCode, message: string) {
    super(message);
    this.name = "OfficeWriteError";
    this.code = code;
  }
}

function fail(code: OfficeWriteCode, message: string): OfficeWriteFailure {
  return { ok: false, code, message: message.slice(0, 300) };
}
function failureFromError(error: unknown): OfficeWriteFailure {
  if (error instanceof OfficeWriteError) return fail(error.code, error.message);
  const detail = error instanceof Error ? error.message : String(error);
  return fail("OFFICE_INTERNAL", "Office write failed: " + detail.slice(0, 160));
}
function invalid(message: string): OfficeWriteError {
  return new OfficeWriteError("OFFICE_INVALID_ARGUMENT", message);
}
function limit(message: string): OfficeWriteError {
  return new OfficeWriteError("OFFICE_LIMIT_EXCEEDED", message);
}

// ---------------------------------------------------------------------------
// XML text handling
// ---------------------------------------------------------------------------

const XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const NS_REL = "http://schemas.openxmlformats.org/package/2006/relationships";
const NS_CONTENT_TYPES = "http://schemas.openxmlformats.org/package/2006/content-types";
const NS_W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const NS_X = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const NS_A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const NS_R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const NS_P = "http://schemas.openxmlformats.org/presentationml/2006/main";
const PML_NS = `xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}"`;

const REL_OFFICE_DOCUMENT = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument";
const REL_CORE = "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties";
const REL_STYLES = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles";
const REL_SLIDE_MASTER = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster";
const REL_SLIDE_LAYOUT = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout";
const REL_NOTES_MASTER = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesMaster";
const REL_NOTES_SLIDE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide";
const REL_SLIDE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide";
const REL_THEME = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme";
const REL_PRES_PROPS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/presProps";
const REL_VIEW_PROPS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/viewProps";
const REL_TABLE_STYLES = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/tableStyles";
const REL_WORKSHEET = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet";

const CT_CORE = "application/vnd.openxmlformats-package.core-properties+xml";

/** Strip characters forbidden in XML 1.0 (C0 controls, DEL/C1, lone surrogates, U+FFFE/U+FFFF). */
function sanitizeXmlText(value: string): string {
  const normalized = value.replace(/\r\n?/g, "\n");
  let out = "";
  for (const ch of normalized) {
    const cp = ch.codePointAt(0);
    if (cp === undefined) continue;
    const allowed =
      cp === 0x09 || cp === 0x0a ||
      (cp >= 0x20 && cp <= 0x7e) ||
      (cp >= 0xa0 && cp <= 0xd7ff) ||
      (cp >= 0xe000 && cp <= 0xfffd) ||
      (cp >= 0x10000 && cp <= 0x10ffff);
    if (allowed) out += ch;
  }
  return out;
}

const XML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&apos;",
};
function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => XML_ESCAPES[ch] ?? ch);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readBoundedText(value: unknown, label: string, maxChars: number): string {
  if (typeof value !== "string") throw invalid(`${label} must be a string`);
  const clean = sanitizeXmlText(value);
  if (clean.trim() === "") throw invalid(`${label} must not be empty`);
  if (clean.length > maxChars) throw limit(`${label} exceeds ${maxChars} characters`);
  return clean;
}

function optionalTitle(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw invalid("title must be a string");
  const clean = sanitizeXmlText(value);
  if (clean.length > LIMITS.titleChars) throw limit(`title exceeds ${LIMITS.titleChars} characters`);
  return clean.trim() === "" ? undefined : clean;
}

function relationshipsXml(rels: Array<{ id: string; type: string; target: string }>): string {
  const body = rels
    .map((rel) => `<Relationship Id="${rel.id}" Type="${rel.type}" Target="${escapeXml(rel.target)}"/>`)
    .join("");
  return `${XML_DECL}<Relationships xmlns="${NS_REL}">${body}</Relationships>`;
}

function corePropsXml(title: string | undefined): string {
  const titleTag = title ? `<dc:title>${escapeXml(title)}</dc:title>` : "";
  return `${XML_DECL}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">${titleTag}<dc:creator>Hymnix AI Orbit</dc:creator></cp:coreProperties>`;
}

function contentTypesXml(overrides: string[]): string {
  return `${XML_DECL}<Types xmlns="${NS_CONTENT_TYPES}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${overrides.join("")}</Types>`;
}

function packageRelsXml(mainTarget: string): string {
  return relationshipsXml([
    { id: "rId1", type: REL_OFFICE_DOCUMENT, target: mainTarget },
    { id: "rId2", type: REL_CORE, target: "docProps/core.xml" },
  ]);
}

// ---------------------------------------------------------------------------
// DOCX plan
// ---------------------------------------------------------------------------

function docxRuns(text: string): string {
  const parts = text.split("\n");
  const out: string[] = [];
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index];
    if (part.length > 0) {
      out.push(`<w:r><w:t xml:space="preserve">${escapeXml(part)}</w:t></w:r>`);
    }
    if (index < parts.length - 1) out.push("<w:r><w:br/></w:r>");
  }
  return out.join("");
}

function docxParagraphXml(text: string, style?: string): string {
  const pPr = style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : "";
  return `<w:p>${pPr}${docxRuns(text)}</w:p>`;
}

const DOCX_STYLES_XML =
  `${XML_DECL}<w:styles xmlns:w="${NS_W}">` +
  '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Microsoft YaHei" w:cs="Times New Roman"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="259" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
  '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
  '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:before="240" w:after="240"/><w:jc w:val="left"/></w:pPr><w:rPr><w:b/><w:sz w:val="48"/><w:szCs w:val="48"/></w:rPr></w:style>' +
  "</w:styles>";

function docxDocumentXml(body: string): string {
  return `${XML_DECL}<w:document xmlns:w="${NS_W}"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`;
}

interface DocxPlan { entries: ZipEntryInput[]; paragraphs: number; }

function planDocx(input: unknown): DocxPlan {
  if (!isRecord(input)) throw invalid("DOCX input must be an object");
  const title = optionalTitle(input.title);
  if (!Array.isArray(input.paragraphs)) throw invalid("paragraphs must be an array of strings");
  const body: string[] = input.paragraphs.map((value: unknown, index: number) =>
    readBoundedText(value, `paragraphs[${index}]`, LIMITS.paragraphChars));
  const count = body.length + (title ? 1 : 0);
  if (count === 0) throw invalid("At least one paragraph or a title is required");
  if (count > LIMITS.docxParagraphs) throw limit(`DOCX supports at most ${LIMITS.docxParagraphs} paragraphs including the title`);

  let blocks = title ? docxParagraphXml(title, "Title") : "";
  for (const text of body) blocks += docxParagraphXml(text);
  const overrides = [
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>',
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>',
    `<Override PartName="/docProps/core.xml" ContentType="${CT_CORE}"/>`,
  ];
  const entries: ZipEntryInput[] = [
    textEntry("[Content_Types].xml", contentTypesXml(overrides)),
    textEntry("_rels/.rels", packageRelsXml("word/document.xml")),
    textEntry("docProps/core.xml", corePropsXml(title)),
    textEntry("word/document.xml", docxDocumentXml(blocks)),
    textEntry("word/_rels/document.xml.rels", relationshipsXml([{ id: "rId1", type: REL_STYLES, target: "styles.xml" }])),
    textEntry("word/styles.xml", DOCX_STYLES_XML),
  ];
  return { entries, paragraphs: count };
}

// ---------------------------------------------------------------------------
// PPTX plan
// ---------------------------------------------------------------------------

const GROUP_PROPS_XML =
  '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
  '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
const PPTX_TITLE_RPR =
  '<a:rPr lang="en-US" sz="3200" b="1" dirty="0"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mj-lt"/><a:ea typeface="+mj-ea"/><a:cs typeface="+mj-cs"/></a:rPr>';
const PPTX_BODY_RPR =
  '<a:rPr lang="en-US" sz="2000" dirty="0"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:rPr>';
const PPTX_BULLET_PPR =
  '<a:pPr marL="342900" indent="-342900"><a:spcBef><a:spcPts val="600"/></a:spcBef><a:buFont typeface="Arial"/><a:buChar char="&#8226;"/></a:pPr>';

const PPTX_THEME_XML =
  `${XML_DECL}<a:theme xmlns:a="${NS_A}" name="Office Theme"><a:themeElements>` +
  '<a:clrScheme name="Office"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2><a:accent1><a:srgbClr val="4472C4"/></a:accent1><a:accent2><a:srgbClr val="ED7D31"/></a:accent2><a:accent3><a:srgbClr val="A5A5A5"/></a:accent3><a:accent4><a:srgbClr val="FFC000"/></a:accent4><a:accent5><a:srgbClr val="5B9BD5"/></a:accent5><a:accent6><a:srgbClr val="70AD47"/></a:accent6><a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme>' +
  '<a:fontScheme name="Office"><a:majorFont><a:latin typeface="Calibri Light"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>' +
  '<a:fmtScheme name="Office">' +
  '<a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>' +
  '<a:lnStyleLst><a:ln w="6350" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/><a:miter lim="800000"/></a:ln><a:ln w="12700" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/><a:miter lim="800000"/></a:ln><a:ln w="19050" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/><a:miter lim="800000"/></a:ln></a:lnStyleLst>' +
  '<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>' +
  '<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst>' +
  "</a:fmtScheme></a:themeElements></a:theme>";

function pptxTitleShapeXml(text: string): string {
  return '<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title 1"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="838200" y="365125"/><a:ext cx="10515600" cy="1325563"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></p:spPr>' +
    `<p:txBody><a:bodyPr wrap="square" lIns="91440" tIns="45720" rIns="91440" bIns="45720" anchor="ctr"><a:normAutofit/></a:bodyPr><a:lstStyle/><a:p><a:r>${PPTX_TITLE_RPR}<a:t>${escapeXml(text)}</a:t></a:r></a:p></p:txBody></p:sp>`;
}

function pptxBulletsShapeXml(bullets: string[]): string {
  const paragraphs = bullets
    .map((bullet) => `<a:p>${PPTX_BULLET_PPR}<a:r>${PPTX_BODY_RPR}<a:t>${escapeXml(bullet)}</a:t></a:r></a:p>`)
    .join("");
  return '<p:sp><p:nvSpPr><p:cNvPr id="3" name="Content Placeholder 2"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="838200" y="1825625"/><a:ext cx="10515600" cy="4351338"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></p:spPr>' +
    `<p:txBody><a:bodyPr wrap="square" lIns="91440" tIns="45720" rIns="91440" bIns="45720" anchor="t"><a:normAutofit/></a:bodyPr><a:lstStyle/>${paragraphs}</p:txBody></p:sp>`;
}

function pptxSlideXml(slide: SlidePlan): string {
  const title = pptxTitleShapeXml(slide.title);
  const bullets = slide.bullets.length > 0 ? pptxBulletsShapeXml(slide.bullets) : "";
  return `${XML_DECL}<p:sld ${PML_NS}><p:cSld><p:spTree>${GROUP_PROPS_XML}${title}${bullets}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
}

function pptxNotesSlideXml(notes: string[]): string {
  const paragraphs = notes
    .map((note) => `<a:p><a:r>${PPTX_BODY_RPR}<a:t>${escapeXml(note)}</a:t></a:r></a:p>`)
    .join("");
  return `${XML_DECL}<p:notes ${PML_NS}><p:cSld><p:spTree>${GROUP_PROPS_XML}<p:sp><p:nvSpPr><p:cNvPr id="2" name="Notes Text 1"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="685800" y="4343400"/><a:ext cx="5486400" cy="3200400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></p:spPr><p:txBody><a:bodyPr wrap="square" lIns="91440" tIns="45720" rIns="91440" bIns="45720" anchor="t"><a:normAutofit/></a:bodyPr><a:lstStyle/>${paragraphs}</p:txBody></p:sp></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`;
}

const PPTX_SLIDE_MASTER_XML =
  `${XML_DECL}<p:sldMaster ${PML_NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree>${GROUP_PROPS_XML}</p:spTree></p:cSld>` +
  '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>' +
  '<p:sldLayoutIdLst><p:sldLayoutId id="2147483650" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>';
const PPTX_SLIDE_LAYOUT_XML =
  `${XML_DECL}<p:sldLayout ${PML_NS} type="blank" preserve="1"><p:cSld name="Blank"><p:spTree>${GROUP_PROPS_XML}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;
const PPTX_NOTES_MASTER_XML =
  `${XML_DECL}<p:notesMaster ${PML_NS}><p:cSld><p:spTree>${GROUP_PROPS_XML}</p:spTree></p:cSld>` +
  '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>' +
  '<p:notesStyle><a:lvl1pPr marL="0" algn="l" defTabSz="914400" rtl="0"><a:defRPr sz="1200" kern="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl1pPr></p:notesStyle></p:notesMaster>';
const PPTX_PRES_PROPS_XML = `${XML_DECL}<p:presentationPr ${PML_NS}/>`;
const PPTX_VIEW_PROPS_XML = `${XML_DECL}<p:viewPr ${PML_NS}><p:normalViewPr><p:restoredLeft sz="15620"/><p:restoredTop sz="94660"/></p:normalViewPr><p:gridSpacing cx="76200" cy="76200"/></p:viewPr>`;
const PPTX_TABLE_STYLES_XML = `${XML_DECL}<a:tblStyleLst xmlns:a="${NS_A}" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>`;

interface SlidePlan { title: string; bullets: string[]; notes: string[]; }
interface PptxPlan { entries: ZipEntryInput[]; slides: number; }

function readTextList(value: unknown, label: string, maxItems: number, maxChars: number): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw invalid(`${label} must be an array of strings`);
  if (value.length > maxItems) throw limit(`${label} exceeds ${maxItems} items`);
  return value.map((item, index) => readBoundedText(item, `${label}[${index}]`, maxChars));
}

function planPptx(input: unknown): PptxPlan {
  if (!isRecord(input)) throw invalid("PPTX input must be an object");
  const deckTitle = optionalTitle(input.title);
  if (!Array.isArray(input.slides)) throw invalid("slides must be an array");
  if (input.slides.length === 0) throw invalid("At least one slide is required");
  if (input.slides.length > LIMITS.pptxSlides) throw limit(`PPTX supports at most ${LIMITS.pptxSlides} slides`);
  const slides: SlidePlan[] = input.slides.map((value: unknown, index: number) => {
    const label = `slides[${index}]`;
    if (!isRecord(value)) throw invalid(`${label} must be an object`);
    const title = readBoundedText(value.title, `${label}.title`, LIMITS.pptxTextChars);
    const bullets = readTextList(value.bullets, `${label}.bullets`, LIMITS.pptxTextsPerSlide - 1, LIMITS.pptxTextChars);
    const notes = readTextList(value.notes, `${label}.notes`, LIMITS.pptxTextsPerSlide, LIMITS.pptxTextChars);
    return { title, bullets, notes };
  });
  const count = slides.length;
  const slideIds = slides.map((_, index) => `<p:sldId id="${256 + index}" r:id="rId${index + 3}"/>`).join("");
  const presentationXml = `${XML_DECL}<p:presentation ${PML_NS} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:notesMasterIdLst><p:notesMasterId id="2147483649" r:id="rId2"/></p:notesMasterIdLst><p:sldIdLst>${slideIds}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000" type="screen16x9"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`;
  const presRels: Array<{ id: string; type: string; target: string }> = [
    { id: "rId1", type: REL_SLIDE_MASTER, target: "slideMasters/slideMaster1.xml" },
    { id: "rId2", type: REL_NOTES_MASTER, target: "notesMasters/notesMaster1.xml" },
  ];
  slides.forEach((_, index) => presRels.push({ id: `rId${index + 3}`, type: REL_SLIDE, target: `slides/slide${index + 1}.xml` }));
  let nextId = count + 3;
  presRels.push({ id: `rId${nextId++}`, type: REL_PRES_PROPS, target: "presProps.xml" });
  presRels.push({ id: `rId${nextId++}`, type: REL_VIEW_PROPS, target: "viewProps.xml" });
  presRels.push({ id: `rId${nextId++}`, type: REL_THEME, target: "theme/theme1.xml" });
  presRels.push({ id: `rId${nextId++}`, type: REL_TABLE_STYLES, target: "tableStyles.xml" });

  const overrides = [
    '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>',
    '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>',
    '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>',
    `<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>`,
    '<Override PartName="/ppt/notesMasters/notesMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml"/>',
    '<Override PartName="/ppt/presProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presProps+xml"/>',
    '<Override PartName="/ppt/viewProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml"/>',
    '<Override PartName="/ppt/tableStyles.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml"/>',
    `<Override PartName="/docProps/core.xml" ContentType="${CT_CORE}"/>`,
  ];
  const entries: ZipEntryInput[] = [
    textEntry("_rels/.rels", packageRelsXml("ppt/presentation.xml")),
    textEntry("docProps/core.xml", corePropsXml(deckTitle)),
    textEntry("ppt/presentation.xml", presentationXml),
    textEntry("ppt/_rels/presentation.xml.rels", relationshipsXml(presRels)),
    textEntry("ppt/presProps.xml", PPTX_PRES_PROPS_XML),
    textEntry("ppt/viewProps.xml", PPTX_VIEW_PROPS_XML),
    textEntry("ppt/tableStyles.xml", PPTX_TABLE_STYLES_XML),
    textEntry("ppt/slideMasters/slideMaster1.xml", PPTX_SLIDE_MASTER_XML),
    textEntry("ppt/slideMasters/_rels/slideMaster1.xml.rels", relationshipsXml([
      { id: "rId1", type: REL_SLIDE_LAYOUT, target: "../slideLayouts/slideLayout1.xml" },
      { id: "rId2", type: REL_THEME, target: "../theme/theme1.xml" },
    ])),
    textEntry("ppt/slideLayouts/slideLayout1.xml", PPTX_SLIDE_LAYOUT_XML),
    textEntry("ppt/slideLayouts/_rels/slideLayout1.xml.rels", relationshipsXml([
      { id: "rId1", type: REL_SLIDE_MASTER, target: "../slideMasters/slideMaster1.xml" },
    ])),
    textEntry("ppt/theme/theme1.xml", PPTX_THEME_XML),
    textEntry("ppt/notesMasters/notesMaster1.xml", PPTX_NOTES_MASTER_XML),
    textEntry("ppt/notesMasters/_rels/notesMaster1.xml.rels", relationshipsXml([
      { id: "rId1", type: REL_THEME, target: "../theme/theme1.xml" },
    ])),
  ];
  slides.forEach((slide, index) => {
    const number = index + 1;
    entries.push(textEntry(`ppt/slides/slide${number}.xml`, pptxSlideXml(slide)));
    overrides.push(`<Override PartName="/ppt/slides/slide${number}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`);
    const slideRels: Array<{ id: string; type: string; target: string }> = [
      { id: "rId1", type: REL_SLIDE_LAYOUT, target: "../slideLayouts/slideLayout1.xml" },
    ];
    if (slide.notes.length > 0) {
      slideRels.push({ id: "rId2", type: REL_NOTES_SLIDE, target: `../notesSlides/notesSlide${number}.xml` });
      entries.push(textEntry(`ppt/notesSlides/notesSlide${number}.xml`, pptxNotesSlideXml(slide.notes)));
      entries.push(textEntry(`ppt/notesSlides/_rels/notesSlide${number}.xml.rels`, relationshipsXml([
        { id: "rId1", type: REL_NOTES_MASTER, target: "../notesMasters/notesMaster1.xml" },
        { id: "rId2", type: REL_SLIDE, target: `../slides/slide${number}.xml` },
      ])));
      overrides.push(`<Override PartName="/ppt/notesSlides/notesSlide${number}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>`);
    }
    entries.push(textEntry(`ppt/slides/_rels/slide${number}.xml.rels`, relationshipsXml(slideRels)));
  });
  entries.unshift(textEntry("[Content_Types].xml", contentTypesXml(overrides)));
  return { entries, slides: count };
}

// ---------------------------------------------------------------------------
// XLSX plan
// ---------------------------------------------------------------------------

const XLSX_STYLES_XML =
  `${XML_DECL}<styleSheet xmlns="${NS_X}">` +
  '<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>' +
  '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
  "</styleSheet>";

function trimSheetNameEdges(name: string): string {
  return name.trim().replace(/^'+|'+$/g, "").trim();
}

/** Excel rules: <=31 chars, no []:*?/\\, no leading/trailing apostrophe, non-empty. */
function sanitizeSheetName(raw: string, index: number): string {
  let name = sanitizeXmlText(raw).replace(/[\t\n]+/g, " ").replace(/[\[\]:*?/\\]/g, "_");
  name = trimSheetNameEdges(name);
  if (name.length > LIMITS.xlsxSheetNameChars) {
    name = trimSheetNameEdges(name.slice(0, LIMITS.xlsxSheetNameChars));
  }
  return name || `Sheet${index + 1}`;
}

function uniqueSheetName(base: string, used: Set<string>): string {
  let candidate = base;
  let counter = 2;
  while (used.has(candidate.toLowerCase())) {
    const suffix = ` (${counter})`;
    const room = Math.max(1, LIMITS.xlsxSheetNameChars - suffix.length);
    candidate = trimSheetNameEdges(base.slice(0, room)) + suffix;
    counter += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function columnName(index: number): string {
  let n = index;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function xlsxWorksheetXml(rows: string[][]): string {
  let body = "";
  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    const row = rows[rowIndex];
    const rowNumber = rowIndex + 1;
    let cells = "";
    for (let colIndex = 0; colIndex < row.length; colIndex += 1) {
      const text = row[colIndex];
      if (text === "") continue;
      const ref = `${columnName(colIndex + 1)}${rowNumber}`;
      cells += `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(text)}</t></is></c>`;
    }
    body += cells === "" ? `<row r="${rowNumber}"/>` : `<row r="${rowNumber}">${cells}</row>`;
  }
  return `${XML_DECL}<worksheet xmlns="${NS_X}"><sheetData>${body}</sheetData></worksheet>`;
}

interface SheetPlan { name: string; rows: string[][]; }
interface XlsxPlan { entries: ZipEntryInput[]; sheets: number; }

function planXlsx(input: unknown): XlsxPlan {
  if (!isRecord(input)) throw invalid("XLSX input must be an object");
  const title = optionalTitle(input.title);
  if (!Array.isArray(input.sheets)) throw invalid("sheets must be an array");
  if (input.sheets.length === 0) throw invalid("At least one sheet is required");
  if (input.sheets.length > LIMITS.xlsxSheets) throw limit(`XLSX supports at most ${LIMITS.xlsxSheets} sheets`);
  const usedNames = new Set<string>();
  const sheets: SheetPlan[] = input.sheets.map((value: unknown, sheetIndex: number) => {
    const label = `sheets[${sheetIndex}]`;
    if (!isRecord(value)) throw invalid(`${label} must be an object`);
    if (typeof value.name !== "string") throw invalid(`${label}.name must be a string`);
    const name = uniqueSheetName(sanitizeSheetName(value.name, sheetIndex), usedNames);
    if (!Array.isArray(value.rows)) throw invalid(`${label}.rows must be an array`);
    if (value.rows.length > LIMITS.xlsxRows) throw limit(`${label}.rows exceeds ${LIMITS.xlsxRows} rows`);
    const rows: string[][] = value.rows.map((row: unknown, rowIndex: number) => {
      if (!Array.isArray(row)) throw invalid(`${label}.rows[${rowIndex}] must be an array`);
      if (row.length > LIMITS.xlsxColumns) throw limit(`${label}.rows[${rowIndex}] exceeds ${LIMITS.xlsxColumns} columns`);
      return row.map((cell: unknown, colIndex: number) => {
        if (typeof cell !== "string") throw invalid(`${label}.rows[${rowIndex}][${colIndex}] must be a string`);
        const clean = sanitizeXmlText(cell);
        if (clean.length > LIMITS.xlsxCellChars) throw limit(`${label}.rows[${rowIndex}][${colIndex}] exceeds ${LIMITS.xlsxCellChars} characters`);
        return clean;
      });
    });
    return { name, rows };
  });
  const count = sheets.length;
  const sheetTags = sheets.map((sheet, index) => `<sheet name="${escapeXml(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join("");
  const workbookXml = `${XML_DECL}<workbook xmlns="${NS_X}" xmlns:r="${NS_R}"><bookViews><workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="12000"/></bookViews><sheets>${sheetTags}</sheets></workbook>`;
  const workbookRels: Array<{ id: string; type: string; target: string }> = sheets.map((_, index) => ({
    id: `rId${index + 1}`, type: REL_WORKSHEET, target: `worksheets/sheet${index + 1}.xml`,
  }));
  workbookRels.push({ id: `rId${count + 1}`, type: REL_STYLES, target: "styles.xml" });
  const overrides = [
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
    ...sheets.map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`),
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
    `<Override PartName="/docProps/core.xml" ContentType="${CT_CORE}"/>`,
  ];
  const entries: ZipEntryInput[] = [
    textEntry("[Content_Types].xml", contentTypesXml(overrides)),
    textEntry("_rels/.rels", packageRelsXml("xl/workbook.xml")),
    textEntry("docProps/core.xml", corePropsXml(title)),
    textEntry("xl/workbook.xml", workbookXml),
    textEntry("xl/_rels/workbook.xml.rels", relationshipsXml(workbookRels)),
    textEntry("xl/styles.xml", XLSX_STYLES_XML),
  ];
  sheets.forEach((sheet, index) => {
    entries.push(textEntry(`xl/worksheets/sheet${index + 1}.xml`, xlsxWorksheetXml(sheet.rows)));
  });
  return { entries, sheets: count };
}

// ---------------------------------------------------------------------------
// ZIP writer (UTF-8 names, CRC32, deflate/stored)
// ---------------------------------------------------------------------------

interface ZipEntryInput { name: string; data: Buffer; }

function textEntry(name: string, text: string): ZipEntryInput {
  return { name, data: Buffer.from(text, "utf8") };
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) {
    crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

const ZIP_FLAG_UTF8 = 0x0800;
const DOS_TIME = 0;
const DOS_DATE = ((2024 - 1980) << 9) | (1 << 5) | 1;

function buildZip(files: ZipEntryInput[]): Buffer {
  if (files.length > 0xffff) throw limit("Office package has too many ZIP entries");
  let totalUncompressed = 0;
  for (const file of files) {
    totalUncompressed += file.data.length;
    if (totalUncompressed > LIMITS.packageUncompressedBytes) {
      throw limit("Office package exceeds the uncompressed size limit");
    }
  }
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name, "utf8");
    const raw = file.data;
    const crc = crc32(raw);
    let body: Buffer = deflateRawSync(raw);
    let method = 8;
    if (body.length >= raw.length) { body = raw; method = 0; }
    if (offset + 30 + name.length + body.length > 0xffffffff || raw.length > 0xffffffff) {
      throw limit("Office package exceeds the ZIP size limit");
    }
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(ZIP_FLAG_UTF8, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, name, body);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(ZIP_FLAG_UTF8, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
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
  if (centralDirectory.length > 0xffffffff || offset > 0xffffffff) throw limit("Office package exceeds the ZIP size limit");
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDirectory.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...locals, centralDirectory, eocd]);
}

// ---------------------------------------------------------------------------
// Safe atomic target writing
// ---------------------------------------------------------------------------

interface ResolvedWriteTarget { lexicalPath: string; parentReal: string; canonicalTarget: string; overwrite: boolean; }

function errnoOf(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? code : undefined;
}
function errnoSuffix(error: unknown): string {
  const code = errnoOf(error);
  return code ? ` (${code})` : "";
}

function isWithin(root: string, target: string): boolean {
  const rel = relative(root, target);
  return rel === "" || (rel !== ".." && !rel.startsWith(".." + sep) && !isAbsolute(rel));
}

function normalizeOptions(options: unknown): { allowedRoots?: string[]; overwrite: boolean } {
  if (options === undefined) return { overwrite: false };
  if (!isRecord(options)) throw invalid("options must be an object");
  let allowedRoots: string[] | undefined;
  if (options.allowedRoots !== undefined) {
    if (!Array.isArray(options.allowedRoots)) throw invalid("allowedRoots must be an array of paths");
    allowedRoots = options.allowedRoots.map((rawRoot: unknown) => {
      if (typeof rawRoot !== "string" || !rawRoot.trim() || rawRoot.includes("\0")) {
        throw invalid("allowedRoots must contain valid paths");
      }
      return rawRoot;
    });
  }
  if (options.overwrite !== undefined && typeof options.overwrite !== "boolean") {
    throw invalid("overwrite must be a boolean");
  }
  return { allowedRoots, overwrite: options.overwrite === true };
}

async function resolveWriteTarget(
  outPath: unknown,
  extension: ".docx" | ".pptx" | ".xlsx",
  options: unknown,
): Promise<ResolvedWriteTarget> {
  const opts = normalizeOptions(options);
  if (typeof outPath !== "string" || !outPath.trim() || outPath.includes("\0")) {
    throw invalid("outPath must be a non-empty path");
  }
  const lexicalPath = resolve(outPath);
  if (extname(lexicalPath).toLowerCase() !== extension) {
    throw new OfficeWriteError("OFFICE_UNSUPPORTED_EXTENSION", `This helper only writes ${extension} files`);
  }
  const fileName = basename(lexicalPath);
  if (!fileName || fileName === "." || fileName === "..") throw invalid("outPath must name a file");
  const lexicalParent = dirname(lexicalPath);

  const roots: Array<{ lexical: string; real: string }> = [];
  if (opts.allowedRoots !== undefined) {
    for (const rawRoot of opts.allowedRoots) {
      const lexical = resolve(rawRoot);
      try {
        roots.push({ lexical, real: await realpath(lexical) });
      } catch {
        // Missing roots cannot authorize anything (same behavior as office-preview.ts).
      }
    }
    if (!roots.some((root) => isWithin(root.lexical, lexicalPath))) {
      throw new OfficeWriteError("OFFICE_OUTSIDE_ROOT", "Output path is outside allowedRoots");
    }
  }

  let parentReal = lexicalParent;
  try {
    parentReal = await realpath(lexicalParent);
  } catch (error) {
    const code = errnoOf(error);
    if (code === "ENOENT" || code === "ENOTDIR") {
      throw new OfficeWriteError("OFFICE_PARENT_NOT_FOUND", "Output directory does not exist");
    }
    throw new OfficeWriteError("OFFICE_WRITE_FAILED", "Output directory could not be resolved" + errnoSuffix(error));
  }
  let parentInfo: Stats | null = null;
  try {
    parentInfo = await stat(parentReal);
  } catch (error) {
    throw new OfficeWriteError("OFFICE_PARENT_NOT_FOUND", "Output directory could not be read" + errnoSuffix(error));
  }
  if (!parentInfo || !parentInfo.isDirectory()) {
    throw new OfficeWriteError("OFFICE_PARENT_NOT_FOUND", "Output parent is not a directory");
  }
  if (opts.allowedRoots !== undefined && !roots.some((root) => isWithin(root.real, parentReal))) {
    throw new OfficeWriteError("OFFICE_SYMLINK_ESCAPE", "Output directory resolves outside allowedRoots");
  }

  const canonicalTarget = join(parentReal, fileName);
  let existing: Stats | null = null;
  try {
    existing = await lstat(canonicalTarget);
  } catch (error) {
    if (errnoOf(error) !== "ENOENT") {
      throw new OfficeWriteError("OFFICE_WRITE_FAILED", "Output path could not be checked" + errnoSuffix(error));
    }
  }
  if (existing) {
    if (existing.isSymbolicLink()) {
      let realTarget = canonicalTarget;
      try {
        realTarget = await realpath(canonicalTarget);
      } catch {
        throw new OfficeWriteError("OFFICE_SYMLINK_ESCAPE", "Output target is an unresolved symbolic link");
      }
      if (opts.allowedRoots !== undefined && !roots.some((root) => isWithin(root.real, realTarget))) {
        throw new OfficeWriteError("OFFICE_SYMLINK_ESCAPE", "Output target resolves outside allowedRoots");
      }
      throw new OfficeWriteError("OFFICE_UNSAFE_TARGET", "Refusing to overwrite a symbolic link");
    }
    if (!existing.isFile()) {
      throw new OfficeWriteError("OFFICE_UNSAFE_TARGET", "Output target is not a regular file");
    }
    if (!opts.overwrite) {
      throw new OfficeWriteError("OFFICE_ALREADY_EXISTS", "Output file already exists");
    }
  }
  return { lexicalPath, parentReal, canonicalTarget, overwrite: opts.overwrite };
}

async function atomicWrite(target: ResolvedWriteTarget, data: Buffer): Promise<void> {
  const tempName = `.orbit-office-write-${process.pid}-${randomBytes(8).toString("hex")}.tmp`;
  const tempPath = join(target.parentReal, tempName);
  let handle: FileHandle | null = null;
  let tempExists = false;
  try {
    try {
      handle = await open(tempPath, "wx", 0o600);
    } catch (error) {
      throw new OfficeWriteError("OFFICE_WRITE_FAILED", "Temporary file could not be created" + errnoSuffix(error));
    }
    tempExists = true;
    try {
      await handle.writeFile(data);
      await handle.sync().catch(() => {});
      await handle.close();
      handle = null;
    } catch (error) {
      throw new OfficeWriteError("OFFICE_WRITE_FAILED", "Output file could not be written" + errnoSuffix(error));
    }
    if (!target.overwrite) {
      let appeared = true;
      try {
        await lstat(target.canonicalTarget);
      } catch (error) {
        if (errnoOf(error) === "ENOENT") appeared = false;
        else throw new OfficeWriteError("OFFICE_WRITE_FAILED", "Output path could not be checked" + errnoSuffix(error));
      }
      if (appeared) throw new OfficeWriteError("OFFICE_ALREADY_EXISTS", "Output file already exists");
    }
    try {
      await rename(tempPath, target.canonicalTarget);
    } catch (error) {
      throw new OfficeWriteError("OFFICE_WRITE_FAILED", "Output file could not be finalized" + errnoSuffix(error));
    }
    tempExists = false;
  } finally {
    if (handle) await handle.close().catch(() => {});
    if (tempExists) await unlink(tempPath).catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// Public helpers
// ---------------------------------------------------------------------------

/** Create a minimal Word document. Paragraphs plus an optional title must be 1..1000. */
export async function createDocx(input: DocxInput, outPath: string, options?: OfficeWriteOptions): Promise<DocxWriteResult> {
  try {
    const plan = planDocx(input);
    const target = await resolveWriteTarget(outPath, ".docx", options);
    const archive = buildZip(plan.entries);
    await atomicWrite(target, archive);
    return { ok: true, path: target.lexicalPath, bytes: archive.length, paragraphs: plan.paragraphs };
  } catch (error) {
    return failureFromError(error);
  }
}

/** Create a minimal PowerPoint deck. 1..60 slides; title plus up to 99 bullets per slide. */
export async function createPptx(input: PptxInput, outPath: string, options?: OfficeWriteOptions): Promise<PptxWriteResult> {
  try {
    const plan = planPptx(input);
    const target = await resolveWriteTarget(outPath, ".pptx", options);
    const archive = buildZip(plan.entries);
    await atomicWrite(target, archive);
    return { ok: true, path: target.lexicalPath, bytes: archive.length, slides: plan.slides };
  } catch (error) {
    return failureFromError(error);
  }
}

/** Create a minimal Excel workbook. 1..20 sheets; rows <=200, columns <=50, cells <=500 chars; names sanitized and unique. */
export async function createXlsx(input: XlsxInput, outPath: string, options?: OfficeWriteOptions): Promise<XlsxWriteResult> {
  try {
    const plan = planXlsx(input);
    const target = await resolveWriteTarget(outPath, ".xlsx", options);
    const archive = buildZip(plan.entries);
    await atomicWrite(target, archive);
    return { ok: true, path: target.lexicalPath, bytes: archive.length, sheets: plan.sheets };
  } catch (error) {
    return failureFromError(error);
  }
}
