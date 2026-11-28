/**
 * Writing the console's own encoding, not UTF-8.
 *
 * Node can decode GBK (TextDecoder) but cannot encode it, so typing Chinese into a
 * Chinese-Windows console sent UTF-8 bytes into a pipe that reads GBK and the shell
 * echoed garbage. The mapping can be built from the decoder itself: decode every
 * valid two-byte pair once, invert it, and encode through that table. Built lazily
 * and cached — a session that never types Chinese never pays for it.
 */

type GbkTable = Map<string, number[]>;

let table: GbkTable | null = null;

/** The reverse map, built from the decoder by trying every valid GBK pair. */
export function gbkTable(): GbkTable {
  if (table) return table;
  const map: GbkTable = new Map();
  const decoder = new TextDecoder("gbk", { fatal: true });
  for (let lead = 0x81; lead <= 0xfe; lead += 1) {
    for (let trail = 0x40; trail <= 0xfe; trail += 1) {
      if (trail === 0x7f) continue;
      let char = "";
      try { char = decoder.decode(Buffer.from([lead, trail])); } catch { continue; }
      if (!char || Array.from(char).length !== 1) continue;
      if (!map.has(char)) map.set(char, [lead, trail]);
    }
  }
  table = map;
  return map;
}

/**
 * Text as the console expects it. A character with no GBK mapping keeps its UTF-8
 * bytes rather than disappearing, and the caller is told which ones they were.
 */
export function encodeConsoleText(text: string): { bytes: Buffer; unmapped: string[] } {
  const map = gbkTable();
  const chunks: number[] = [];
  const unmapped: string[] = [];
  for (const char of String(text ?? "")) {
    const code = char.codePointAt(0) || 0;
    if (code < 0x80) { chunks.push(code); continue; }
    const pair = map.get(char);
    if (pair) { chunks.push(pair[0], pair[1]); continue; }
    unmapped.push(char);
    for (const byte of Buffer.from(char, "utf8")) chunks.push(byte);
  }
  return { bytes: Buffer.from(chunks), unmapped };
}
