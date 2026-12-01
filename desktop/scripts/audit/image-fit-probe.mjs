import { _electron as electron } from "@playwright/test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { deflateSync } from "node:zlib";

// DSH's read_image normalizes a picture before the next request "so the model need not
// create a thumbnail first". Orbit sent the file exactly as it sat on disk: a 4K
// screenshot is 3840x2160, billed by pixels and refused by some routes. This probe
// feeds the real preload API a 3000x2000 PNG and a 400x300 one, and reads back what the
// model would actually receive.

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

/** A real RGBA PNG of the given size; a solid fill keeps the file small. */
function makePng(width, height, color) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  const row = Buffer.alloc(1 + width * 4);
  for (let x = 0; x < width; x += 1) {
    row[1 + x * 4] = color[0];
    row[2 + x * 4] = color[1];
    row[3 + x * 4] = color[2];
    row[4 + x * 4] = 255;
  }
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw, { level: 6 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const dir = mkdtempSync(resolve(tmpdir(), "hymnix-image-probe-"));
const profile = mkdtempSync(resolve(tmpdir(), "hymnix-image-profile-"));
const bigPath = resolve(dir, "big.png");
const smallPath = resolve(dir, "small.png");
const bigBytes = makePng(3000, 2000, [20, 120, 200]);
const smallBytes = makePng(400, 300, [200, 40, 40]);
writeFileSync(bigPath, bigBytes);
writeFileSync(smallPath, smallBytes);

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

let app;
const problems = [];
try {
  app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd: resolve(process.cwd()), env });
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
  const answer = await win.evaluate(async (paths) => {
    const big = await window.hymnix.files.image(paths.big);
    const small = await window.hymnix.files.image(paths.small);
    return {
      big: { ...big, data: undefined, head: String(big.data || "").slice(0, 48) },
      small: { ...small, data: undefined, head: String(small.data || "").slice(0, 48) },
    };
  }, { big: bigPath, small: smallPath });

  const pngSize = (head) => {
    const bytes = Buffer.from(head, "base64");
    if (bytes.length < 24 || bytes.readUInt32BE(0) !== 0x89504e47) return null;
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  };
  const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

  check("the big image was read", answer.big.ok === true, String(answer.big.error));
  check("it is a PNG", answer.big.mime === "image/png", String(answer.big.mime));
  const scaled = answer.big.resized || {};
  check("it was scaled", Boolean(answer.big.resized), JSON.stringify(answer.big.original));
  check("no edge exceeds 1568", scaled.width <= 1568 && scaled.height <= 1568, JSON.stringify(scaled));
  check("the pixel budget holds", scaled.width * scaled.height <= 1150000, JSON.stringify(scaled));
  const bigHead = pngSize(answer.big.head);
  check("the bytes really are the scaled size", Boolean(bigHead) && bigHead.width === scaled.width && bigHead.height === scaled.height, JSON.stringify({ head: bigHead, reported: scaled }));
  check("the original size is reported", answer.big.original && answer.big.original.width === 3000 && answer.big.original.height === 2000, JSON.stringify(answer.big.original));

  check("the small image was read", answer.small.ok === true, String(answer.small.error));
  check("it was not scaled", !answer.small.resized, JSON.stringify(answer.small.resized));
  check("its size is reported", answer.small.size && answer.small.size.width === 400 && answer.small.size.height === 300, JSON.stringify(answer.small.size));
  const smallHead = pngSize(answer.small.head);
  check("its bytes are its own", smallHead && smallHead.width === 400 && smallHead.height === 300, JSON.stringify(smallHead));

  console.log("IMAGEFIT " + JSON.stringify({
    ok: problems.length === 0,
    problems,
    big: { from: answer.big.original, to: answer.big.resized, sentBytes: answer.big.bytes, fileBytes: bigBytes.length },
    small: { size: answer.small.size, scaled: Boolean(answer.small.resized), bytes: answer.small.bytes },
  }));
  if (problems.length) process.exitCode = 1;
} finally {
  try { await app?.close(); } catch { /* gone */ }
  for (const target of [dir, profile]) {
    try { rmSync(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* held */ }
  }
}
