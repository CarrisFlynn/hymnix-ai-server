/** Office preview probe: /office opens the renderer dialog through main IPC using a real DOCX fixture. */
import { _electron as electron } from "@playwright/test";
import { mkdtempSync, rmSync, writeFileSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) { crc ^= byte; for (let i = 0; i < 8; i += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1)); }
  return (crc ^ 0xffffffff) >>> 0;
}
function makeZip(entries) {
  const locals = []; const centrals = []; let offset = 0;
  for (const [name, text] of entries) {
    const nameBuf = Buffer.from(name, "utf8"); const data = Buffer.from(text, "utf8"); const crc = crc32(data);
    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0, 6); local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10); local.writeUInt16LE(0, 12); local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26); local.writeUInt16LE(0, 28); nameBuf.copy(local, 30);
    locals.push(local, data);
    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0, 8); central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12); central.writeUInt16LE(0, 14); central.writeUInt32LE(crc, 16); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28); central.writeUInt16LE(0, 30); central.writeUInt16LE(0, 32); central.writeUInt16LE(0, 34); central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38); central.writeUInt32LE(offset, 42); nameBuf.copy(central, 46);
    centrals.push(central); offset += local.length + data.length;
  }
  const centralBuf = Buffer.concat(centrals); const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(0, 4); eocd.writeUInt16LE(0, 6); eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12); eocd.writeUInt32LE(offset, 16); eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...locals, centralBuf, eocd]);
}
const fixtureName = "office-preview-probe.docx";
const fixturePath = resolve(process.cwd(), fixtureName);
const documentXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Probe paragraph</w:t></w:r></w:p><w:p><w:r><w:t>Second line</w:t></w:r></w:p></w:body></w:document>';
writeFileSync(fixturePath, makeZip([["word/document.xml", documentXml]]));
const profile = mkdtempSync(resolve(tmpdir(), "hx-office-probe-"));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd: resolve(process.cwd()), env });
const problems = [];
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 90000 });
  await win.evaluate(() => { localStorage.setItem("hymnix.welcome", "1"); localStorage.setItem("hymnix.whatsNew", "99.99.99"); localStorage.setItem("hymnix.lang", "zh"); localStorage.setItem("hymnix.surface", "orbit"); });
  await win.reload(); await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 90000 }); await win.waitForTimeout(350);
  const composer = win.locator('textarea[aria-label="消息"]');
  const target = (await composer.count()) ? composer.first() : win.locator("textarea").first();
  await target.fill("/office " + fixtureName);
  await target.press("Enter");
  await win.waitForSelector(".office-preview-dialog", { timeout: 15000 }).catch(() => problems.push("Office dialog did not open"));
  await win.waitForSelector(".office-doc", { timeout: 15000 }).catch(() => problems.push("docx preview body did not appear"));
  const modalText = await win.locator(".office-preview-body").innerText().catch(() => "");
  if (!modalText.includes("Probe paragraph")) problems.push("docx paragraph missing; body=" + modalText.slice(0, 200));
  const body = await win.locator(".office-doc").innerText().catch(() => "");
  if (!body.includes("Probe paragraph")) problems.push("docx paragraph missing: " + body.slice(0, 120));
  if (!body.includes("Second line")) problems.push("docx second paragraph missing");
  await win.screenshot({ path: resolve(process.cwd(), "..", "docs", "redesign-1.7.0", "zh-pages", "27-Office预览.png") });
  await win.locator(".office-preview-head button").click(); await win.waitForTimeout(200);
  if (await win.locator(".office-preview-dialog").count()) problems.push("dialog did not close");
} finally { try { await app.close(); } catch {} rmSync(profile, { recursive: true, force: true }); try { unlinkSync(fixturePath); } catch {} }
if (problems.length) { console.log("FAIL: office preview probe (" + problems.length + ")"); for (const p of problems) console.log("  " + p); process.exitCode = 1; }
else console.log("PASS: /office previews a DOCX through main IPC and closes cleanly");
