/**
 * A real language server, when one is installed.
 *
 * code.* scans text with regular expressions, which is why it cannot follow an
 * import or tell two same-named symbols apart. This module speaks LSP over stdio
 * to typescript-language-server instead, and returns a structured
 * LSP_UNAVAILABLE when nothing is installed rather than pretending a text scan
 * is a definition lookup.
 *
 * Nothing here ships a server: the binary is discovered, never bundled.
 */
import { spawn } from "node:child_process";
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";

export type LspQuery = {
  root: string;
  operation: "definition" | "references" | "symbols" | "rename";
  /** For rename: the new name the language server should compute edits for. */
  newName?: string;
  file: string;
  line?: number;
  character?: number;
};

/**
 * The identifier at one position, so a rename can look for the files that mention it.
 * LSP positions are 0-based; the caller's are 1-based.
 */
export function identifierAt(source: string, line: number, character: number): string {
  const rows = String(source || "").split("\n");
  const text = rows[Math.max(0, line)] ?? "";
  const isPart = (char: string) => /[A-Za-z0-9_$]/.test(char);
  let start = Math.max(0, Math.min(text.length, character));
  while (start > 0 && isPart(text[start - 1])) start -= 1;
  let end = Math.max(0, Math.min(text.length, character));
  while (end < text.length && isPart(text[end])) end += 1;
  return text.slice(start, end).slice(0, 120);
}

/** Source files under the root that mention this identifier, bounded so a rename stays quick. */
export function filesMentioning(root: string, identifier: string, limit = 24): string[] {
  const name = String(identifier || "").trim();
  if (name.length < 2) return [];
  const pattern = new RegExp("(^|[^A-Za-z0-9_$])" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "([^A-Za-z0-9_$]|$)");
  const skip = new Set([".git", "node_modules", "dist", "build", "release", "out", "coverage", ".next", "target"]);
  const found: string[] = [];
  let visited = 0;
  const walk = (dir: string, depth: number) => {
    if (found.length >= limit || depth > 6 || visited > 4000) return;
    let entries: Array<{ name: string; isDirectory: () => boolean; isFile: () => boolean }>;
    try { entries = readdirSync(dir, { withFileTypes: true }) as never; } catch { return; }
    for (const entry of entries) {
      if (found.length >= limit || visited > 4000) return;
      if (entry.isDirectory()) {
        if (skip.has(entry.name)) continue;
        walk(join(dir, entry.name), depth + 1);
        continue;
      }
      if (!entry.isFile() || !/\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/i.test(entry.name)) continue;
      visited += 1;
      try {
        if (pattern.test(readFileSync(join(dir, entry.name), "utf8"))) found.push(join(dir, entry.name));
      } catch { /* unreadable file */ }
    }
  };
  walk(root, 0);
  return found;
}

export type LspAnswer = {
  ok: boolean;
  operation?: string;
  server?: string;
  results?: Array<{ file: string; line: number; character: number; name?: string }>;
  /** Dry-run rename: every place the server would rewrite, with the text it would put there. */
  edits?: Array<{ file: string; line: number; character: number; endLine: number; endCharacter: number; oldText: string; newText: string }>;
  error?: string;
  hint?: string;
};

const DEFAULT_TIMEOUT = 12_000;

/** Where a TypeScript language server could live, most specific first. */
export function serverCandidates(root: string): string[] {
  const bin = process.platform === "win32" ? ".cmd" : "";
  return [
    process.env.HYMNIX_LSP_TYPESCRIPT || "",
    join(root, "node_modules", ".bin", "typescript-language-server" + bin),
    join(process.cwd(), "node_modules", ".bin", "typescript-language-server" + bin),
    join(root, "node_modules", "typescript-language-server", "lib", "cli.mjs"),
  ].filter(Boolean);
}

export function findServer(root: string): string | null {
  for (const candidate of serverCandidates(root)) {
    try { if (existsSync(candidate)) return candidate; } catch { /* unreadable path */ }
  }
  return null;
}

/** One JSON-RPC frame: a Content-Length header, a blank line, then the body. */
export function encodeFrame(payload: unknown): string {
  const body = JSON.stringify(payload);
  return "Content-Length: " + Buffer.byteLength(body, "utf8") + "\r\n\r\n" + body;
}

/**
 * Pull complete messages out of a byte buffer, returning the unconsumed tail.
 *
 * Everything here works on Buffer, not string: LSP writes Content-Length in
 * BYTES, while a JS string is counted in UTF-16 code units. Slicing a string by
 * a byte count cuts a multi-byte character in half, the JSON fails to parse, and
 * the message is silently dropped — which is exactly how a symbol named 中文
 * turned every request into a 12 s timeout.
 */
export function decodeFrames(input: Buffer | string): { messages: unknown[]; rest: Buffer } {
  let rest = Buffer.isBuffer(input) ? input : Buffer.from(input, "utf8");
  const messages: unknown[] = [];
  for (;;) {
    const headerEnd = rest.indexOf("\r\n\r\n");
    if (headerEnd < 0) break;
    const header = rest.subarray(0, headerEnd).toString("latin1");
    const start = headerEnd + 4;
    const match = /content-length:\s*(\d+)/i.exec(header);
    if (!match) { rest = rest.subarray(start); continue; }
    const length = Number(match[1]);
    if (rest.length < start + length) break;
    const body = rest.subarray(start, start + length).toString("utf8");
    rest = rest.subarray(start + length);
    try { messages.push(JSON.parse(body)); } catch { /* a frame we cannot read */ }
  }
  return { messages, rest };
}

/**
 * Resolve a workspace-relative path and prove it stays inside the root.
 *
 * Absolute paths and ..\ escapes are refused here rather than at the caller:
 * this used to hand any readable file to the language server and report the
 * outside path back to the model, while the tool description promised a
 * workspace-relative path.
 */
export function resolveInside(root: string, file: string): string | null {
  const value = String(file || "").trim();
  if (!value) return null;
  if (/^[A-Za-z]:[\\/]/.test(value) || value.startsWith("/") || value.startsWith("\\\\")) return null;
  let rootReal: string;
  try { rootReal = realpathSync(root); } catch { return null; }
  let real: string;
  try { real = realpathSync(resolve(rootReal, value)); } catch { return null; }
  // A directory is a valid-looking workspace-relative path, but readFileSync on one
  // throws EISDIR inside the LSP stream callback and takes the main process with it.
  try { if (!statSync(real).isFile()) return null; } catch { return null; }
  const rel = relative(rootReal, real);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) return null;
  return real;
}

const URI_SPLIT = /^file:\/\/([A-Za-z]:)?(.*)$/;

/** file:///C:/x/y.ts -> C:\x\y.ts (the escaping LSP uses is a plain decode). */
export function uriToPath(uri: string): string {
  const raw = String(uri || "");
  if (!raw.startsWith("file://")) return raw;
  const rest = decodeURIComponent(raw.slice(7));
  return process.platform === "win32" ? rest.replace(/^\//, "") : rest;
}

export function pathToUri(file: string): string {
  const normalized = resolve(file).replace(/\\/g, "/");
  return "file:///" + encodeURI(normalized).replace(/#/g, "%23").replace(/\?/g, "%3F");
}

/** Position from either an LSP Location or a LocationLink. */
/** Both sides to one shape: forward slashes, no trailing separator, lowercased drive. */
function normalizeForCompare(value: string): string {
  return String(value || "").replace(/\\/g, "/").replace(/\/+$/, "").replace(/^([A-Za-z]):/, (_m, drive: string) => drive.toLowerCase() + ":").toLowerCase();
}

function toResult(uri: string, position: { line?: number; character?: number } | undefined, root: string) {
  const file = uriToPath(uri);
  const normalizedFile = normalizeForCompare(file);
  const normalizedRoot = normalizeForCompare(root);
  const relative = normalizedFile.startsWith(normalizedRoot + "/") ? file.slice(normalizedRoot.length + 1) : file;
  return { file: relative.replace(/\\/g, "/"), line: (position?.line ?? 0) + 1, character: (position?.character ?? 0) + 1 };
}

/** Run one LSP request end to end; the process is always killed. */
export function runLspQuery(query: LspQuery, timeoutMs = DEFAULT_TIMEOUT): Promise<LspAnswer> {
  return new Promise((settle) => {
    const binary = findServer(query.root);
    if (!binary) {
      settle({ ok: false, error: "LSP_UNAVAILABLE", hint: "No typescript-language-server found. Install it with npm i -g typescript-language-server typescript, or set HYMNIX_LSP_TYPESCRIPT to the binary." });
      return;
    }
    const file = resolveInside(query.root, query.file);
    if (!file) { settle({ ok: false, error: "out_of_scope", hint: "Pass a path inside the workspace; absolute paths and ../ are refused." }); return; }
    // A bare .mjs is not executable on any platform; run it through node.
    const script = /\.(?:mjs|cjs|js)$/i.test(binary);
    const child = script
      // process.execPath is electron.exe inside the app, so it only behaves as node
      // when ELECTRON_RUN_AS_NODE is set; without it the child exits immediately.
      ? spawn(process.execPath, [binary, "--stdio"], { cwd: query.root, windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } })
      : spawn(binary, ["--stdio"], { cwd: query.root, windowsHide: true, shell: process.platform === "win32" });
    let buffer: Buffer = Buffer.alloc(0);
    let settled = false;
    const finish = (answer: LspAnswer) => {
      if (settled) return;
      settled = true;
      try { child.kill(); } catch { /* already gone */ }
      settle(answer);
    };
    const timer = setTimeout(() => finish({ ok: false, error: "lsp_timeout" }), timeoutMs);
    const send = (payload: unknown) => { try { child.stdin?.write(encodeFrame(payload)); } catch { /* stream closed */ } };
    child.once("error", () => { clearTimeout(timer); finish({ ok: false, error: "lsp_spawn_failed" }); });
    child.once("exit", (code: number | null) => { clearTimeout(timer); finish({ ok: false, error: "lsp_exited_" + String(code) }); });

    const requestedId = 2;
    child.stdout?.on("data", (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      const parsed = decodeFrames(buffer);
      buffer = parsed.rest;
      for (const message of parsed.messages) {
        const row = message as { id?: number; method?: string; result?: unknown };
        if (row.method === "window/workDoneProgress/create" || row.method === "client/registerCapability") {
          if (row.id !== undefined) send({ jsonrpc: "2.0", id: row.id, result: null });
          continue;
        }
        if (row.id === 1) { beginWork(); continue; }
        if (row.id !== requestedId) continue;
        clearTimeout(timer);
        // A refused request (bad newName, position not on a symbol, server error)
        // has to be reported as a refusal: an undefined result and an empty edit
        // list look identical to "succeeded, nothing to change".
        const failure = (row as { error?: { message?: string; code?: number } }).error;
        if (failure) {
          finish({ ok: false, operation: query.operation, server: binary, error: "lsp_error",
                   hint: String(failure.message || ("JSON-RPC error " + (failure.code ?? ""))).slice(0, 300) });
          continue;
        }
        const result = row.result;
        if (query.operation === "rename") {
          finish({ ok: true, operation: "rename", server: binary, edits: flattenWorkspaceEdit(result, query.root).slice(0, 200) });
          continue;
        }
        if (query.operation === "symbols") {
          // TS answers documentSymbol with DocumentSymbol when the client advertises
          // hierarchical support, and with SymbolInformation otherwise; accept both.
          const symbols = Array.isArray(result) ? result as Array<{
            name?: string;
            selectionRange?: { start?: { line?: number; character?: number } };
            location?: { range?: { start?: { line?: number; character?: number } } };
            children?: unknown[];
          }> : [];
          const flat: Array<{ file: string; line: number; character: number; name?: string }> = [];
          const walk = (rows: typeof symbols) => {
            for (const item of rows) {
              const start = item.selectionRange?.start || item.location?.range?.start;
              flat.push({ file: query.file, line: (start?.line ?? 0) + 1, character: (start?.character ?? 0) + 1, name: String(item.name || "").slice(0, 120) });
              if (Array.isArray(item.children)) walk(item.children as typeof symbols);
            }
          };
          walk(symbols);
          finish({ ok: true, operation: "symbols", server: binary, results: flat.slice(0, 200) });
          continue;
        }
        const raw = Array.isArray(result) ? result : (result ? [result] : []);
        const results = raw.flatMap((item: Record<string, unknown>) => {
          const target = (item.targetUri ? { uri: item.targetUri, range: item.targetSelectionRange } : { uri: item.uri, range: item.range }) as { uri?: string; range?: { start?: { line?: number; character?: number } } };
          return target.uri ? [toResult(target.uri, target.range?.start, query.root)] : [];
        });
        finish({ ok: true, operation: query.operation, server: binary, results: results.slice(0, 200) });
      }
    });

    // initialize first; everything else waits for its response.
    send({ jsonrpc: "2.0", id: 1, method: "initialize", params: {
      processId: process.pid,
      rootUri: pathToUri(query.root),
      capabilities: { textDocument: { definition: { linkSupport: true }, references: {}, documentSymbol: {}, rename: {} } },
      rootPath: query.root,
    } });

    const beginWork = () => {
      try {
        send({ jsonrpc: "2.0", method: "initialized", params: {} });
        send({ jsonrpc: "2.0", method: "textDocument/didOpen", params: { textDocument: {
          uri: pathToUri(file),
          languageId: file.endsWith(".tsx") ? "typescriptreact" : file.endsWith(".ts") ? "typescript" : "javascript",
          version: 1,
          text: readFileSync(file, "utf8").slice(0, 400_000),
        } } });
        const position = { line: Math.max(0, (query.line ?? 1) - 1), character: Math.max(0, (query.character ?? 1) - 1) };
        if (query.operation === "symbols") {
          send({ jsonrpc: "2.0", id: requestedId, method: "textDocument/documentSymbol", params: { textDocument: { uri: pathToUri(file) } } });
        } else if (query.operation === "rename") {
          // A server only computes edits for files it knows; open the ones that
          // mention this symbol (the target is already open) before asking.
          const source = readFileSync(file, "utf8");
          const identifier = identifierAt(source, position.line, position.character);
          for (const other of filesMentioning(query.root, identifier)) {
            if (realpathSync(other) === realpathSync(file)) continue;
            let text = "";
            try { text = readFileSync(other, "utf8").slice(0, 400_000); } catch { continue; }
            send({ jsonrpc: "2.0", method: "textDocument/didOpen", params: { textDocument: {
              uri: pathToUri(other),
              languageId: other.endsWith(".tsx") ? "typescriptreact" : other.endsWith(".ts") ? "typescript" : "javascript",
              version: 1,
              text,
            } } });
          }
          send({ jsonrpc: "2.0", id: requestedId, method: "textDocument/rename", params: { textDocument: { uri: pathToUri(file) }, position, newName: String(query.newName || "") } });
        } else {
          send({ jsonrpc: "2.0", id: requestedId, method: "textDocument/" + query.operation, params: { textDocument: { uri: pathToUri(file) }, position, context: { includeDeclaration: true } } });
        }
      } catch (error) {
        finish({ ok: false, error: "lsp_read_failed", hint: String(error instanceof Error ? error.message : error).slice(0, 200) });
      }
    };
  });
}

/**
 * A WorkspaceEdit flattened into what a caller has to change: one row per edit, with
 * the old text read from the file so the change can be shown before it is applied.
 * The server answers either with `changes` keyed by URI or with `documentChanges`.
 */
/**
 * Write the rename rows into the text of one file.
 *
 * LSP positions are 1-based here (the rest of the tool's answer is), and a rename can
 * change several places on one line: applying them from the last position to the first
 * keeps every earlier offset valid. The file's own line endings are kept because the
 * rows are turned into offsets in the original text rather than rebuilt lines.
 */
/**
 * Decide what a rename would write, without touching the disk.
 *
 * All or nothing by default: one row the applier cannot place means the plan is not
 * trustworthy for that file, and a repository half renamed is worse than a rename that
 * reported a conflict. Callers that know what they are doing can ask for the partial
 * result explicitly.
 */
export function planRenameWrites(
  contents: Array<{ file: string; text: string }>,
  edits: Array<{ file: string; line: number; character: number; endLine: number; endCharacter: number; newText: string }>,
  options: { partial?: boolean } = {},
): { writes: Array<{ file: string; text: string }>; skipped: Array<{ file: string; line: number; character: number; reason: string }>; conflict: boolean } {
  const skipped: Array<{ file: string; line: number; character: number; reason: string }> = [];
  const writes: Array<{ file: string; text: string }> = [];
  for (const entry of contents) {
    const rows = edits.filter((edit) => edit.file === entry.file);
    if (!rows.length) continue;
    const result = applyRangeEdits(entry.text, rows);
    for (const row of result.skipped) skipped.push({ file: entry.file, ...row });
    if (result.applied) writes.push({ file: entry.file, text: result.text });
  }
  const conflict = skipped.length > 0;
  return { writes: conflict && !options.partial ? [] : writes, skipped, conflict };
}

export function applyRangeEdits(source: string, edits: Array<{ line: number; character: number; endLine: number; endCharacter: number; newText: string }>): { text: string; applied: number; skipped: Array<{ line: number; character: number; reason: string }> } {
  const raw = String(source || "");
  const lineStarts: number[] = [0];
  for (let index = 0; index < raw.length; index += 1) {
    if (raw[index] === "\n") lineStarts.push(index + 1);
  }
  /** 1-based line/column to an offset, or null when the row points past the text. */
  const offsetOf = (line: number, character: number): number | null => {
    const row = Math.floor(line) - 1;
    if (!Number.isFinite(row) || row < 0 || row >= lineStarts.length) return null;
    return Math.min(raw.length, lineStarts[row] + Math.max(0, Math.floor(character) - 1));
  };
  const editsWithIndex = edits.map((row) => {
    const from = offsetOf(row.line, row.character);
    const to = offsetOf(row.endLine, row.endCharacter);
    const usable = from !== null && to !== null && to >= from;
    return {
      line: row.line,
      character: row.character,
      edit: usable ? { from: from as number, to: to as number, newText: String(row.newText ?? "") } : null,
    };
  }).sort((left, right) => (right.edit?.from ?? -1) - (left.edit?.from ?? -1));

  let text = raw;
  let applied = 0;
  const skipped: Array<{ line: number; character: number; reason: string }> = [];
  // Applied from the end so earlier offsets stay valid; a row that would overlap one
  // already applied is dropped instead of producing a corrupted file — and reported,
  // because a silently dropped edit is a wrong file that looks edited.
  let lastFrom = Number.POSITIVE_INFINITY;
  for (const row of editsWithIndex) {
    if (row.edit === null) { skipped.push({ line: row.line, character: row.character, reason: "out_of_range" }); continue; }
    if (row.edit.to > lastFrom) { skipped.push({ line: row.line, character: row.character, reason: "overlap" }); continue; }
    text = text.slice(0, row.edit.from) + row.edit.newText + text.slice(row.edit.to);
    lastFrom = row.edit.from;
    applied += 1;
  }
  return { text, applied, skipped };
}

export function flattenWorkspaceEdit(result: unknown, root: string): Array<{ file: string; line: number; character: number; endLine: number; endCharacter: number; oldText: string; newText: string }> {
  const rows: Array<{ uri?: string; range?: LspRange; newText?: string }> = [];
  const workspace = result && typeof result === "object" ? result as Record<string, unknown> : {};
  const changes = workspace.changes && typeof workspace.changes === "object" ? workspace.changes as Record<string, Array<Record<string, unknown>>> : null;
  if (changes) {
    for (const [uri, edits] of Object.entries(changes)) {
      for (const edit of Array.isArray(edits) ? edits : []) {
        rows.push({ uri, range: edit.range as LspRange, newText: String(edit.newText ?? "") });
      }
    }
  }
  const documentChanges = Array.isArray(workspace.documentChanges) ? workspace.documentChanges as Array<Record<string, unknown>> : [];
  for (const change of documentChanges) {
    const document = change.textDocument && typeof change.textDocument === "object" ? change.textDocument as Record<string, unknown> : {};
    const edits = Array.isArray(change.edits) ? change.edits as Array<Record<string, unknown>> : [];
    for (const edit of edits) {
      rows.push({ uri: typeof document.uri === "string" ? document.uri : "", range: edit.range as LspRange, newText: String(edit.newText ?? "") });
    }
  }

  const out: Array<{ file: string; line: number; character: number; endLine: number; endCharacter: number; oldText: string; newText: string }> = [];
  for (const row of rows) {
    if (!row.uri || !row.range) continue;
    const absolute = uriToPath(row.uri);
    const file = relative(root, absolute).split("\\").join("/");
    if (file.startsWith("..") || isAbsolute(file)) continue;
    let source = "";
    try { source = readFileSync(absolute, "utf8"); } catch { continue; }
    const start = row.range.start || {};
    const end = row.range.end || {};
    out.push({
      file,
      line: (start.line ?? 0) + 1,
      character: (start.character ?? 0) + 1,
      endLine: (end.line ?? 0) + 1,
      endCharacter: (end.character ?? 0) + 1,
      oldText: sliceRange(source, start.line ?? 0, start.character ?? 0, end.line ?? 0, end.character ?? 0),
      newText: row.newText || "",
    });
  }
  return out;
}

type LspRange = { start?: { line?: number; character?: number }; end?: { line?: number; character?: number } };

/** The text between two LSP positions (0-based lines and UTF-16 columns). */
function sliceRange(source: string, startLine: number, startChar: number, endLine: number, endChar: number): string {
  const lines = source.split("\n");
  if (startLine === endLine) return (lines[startLine] || "").slice(startChar, endChar);
  const first = (lines[startLine] || "").slice(startChar);
  const middle = lines.slice(startLine + 1, endLine);
  const last = (lines[endLine] || "").slice(0, endChar);
  return [first, ...middle, last].join("\n").replace(/\r$/, "");
}
