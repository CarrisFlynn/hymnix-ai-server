/**
 * The command, terminal and network tools, in the main process.
 *
 * Same contract as the Python versions they replace, including the parts that
 * are easy to forget: a timed-out command is killed as a whole process tree,
 * console output is decoded with the console code page rather than assumed to
 * be UTF-8, and web.fetch refuses private destinations by resolving the host and
 * checking the address it would actually connect to.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { fail, registerTool, relPath, safePath, toolRoot, writeToolLog } from "./agent-tools.ts";
import { request as httpRequest, type IncomingMessage, type RequestOptions } from "node:http";
import { request as httpsRequest } from "node:https";
import { encodeConsoleText } from "./gbk.ts";
import { cutAtCharBoundary } from "./text-boundary.ts";
import { htmlTitle, htmlToText, looksLikeHtml } from "./html-text.ts";
import type { JobCenter } from "./job-center.ts";

/**
 * Where a timed-out command goes instead of dying.
 *
 * DSH's bash tool keeps a foreground command that reaches its timeout running as a
 * background job (its promoteOnTimeout setting, default true): a build that needs four
 * minutes should not be killed at two and asked to start over. The registry lives in
 * the main process, so it is handed in here rather than imported (main.ts owns it).
 */
let shellJobs: JobCenter | null = null;
export function setShellJobCenter(center: JobCenter | null): void {
  shellJobs = center;
}

/** The registry a timed-out command is promoted into; test.run uses the same one. */
export function shellJobCenter(): JobCenter | null {
  return shellJobs;
}

/* ------------------------------------------------------------------ decoding */

/** Decode bytes the way this machine's console writes them (CP936 on a Chinese Windows). */
export function decodeConsole(bytes: Buffer): string {
  if (!bytes.length) return "";
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    try { return new TextDecoder("gbk").decode(bytes); } catch { return bytes.toString("utf8"); }
  }
}

/**
 * A console decoder that survives chunk boundaries.
 *
 * decodeConsole() reads one buffer at a time, which is fine for a captured output but
 * wrong for a stream: a Chinese character is two GBK bytes (three UTF-8), and the pipe
 * splits wherever it likes, so a per-chunk read turns one character into two halves of
 * garbage. This keeps a stateful TextDecoder and decides the encoding once, from the
 * first chunk that actually contains non-ASCII bytes.
 */
export function createConsoleDecoder(): { push: (chunk: Buffer) => string; flush: () => string; encoding: () => "utf-8" | "gbk" | null } {
  let decoder: TextDecoder | null = null;
  const pick = (chunk: Buffer): TextDecoder => {
    // Valid UTF-8 — unless the last one or two bytes are the start of a character the
    // pipe cut in half, which must still read as UTF-8 and be completed by the next
    // chunk rather than be mistaken for another code page.
    for (let trim = 0; trim <= 3 && trim < chunk.length; trim += 1) {
      const slice = chunk.subarray(0, chunk.length - trim);
      if (!slice.length) break;
      try {
        new TextDecoder("utf-8", { fatal: true }).decode(slice);
        return new TextDecoder("utf-8");
      } catch { /* try a shorter slice */ }
    }
    try { return new TextDecoder("gbk"); } catch { return new TextDecoder("utf-8"); }
  };
  return {
    push(chunk: Buffer): string {
      if (!chunk || !chunk.length) return "";
      if (!decoder) {
        const ascii = chunk.every((byte) => byte < 0x80);
        // Plain ASCII reads the same either way; wait for a byte that says which it is.
        if (ascii) return chunk.toString("latin1");
        decoder = pick(chunk);
      }
      return decoder.decode(chunk, { stream: true });
    },
    flush(): string {
      if (!decoder) return "";
      const tail = decoder.decode();
      decoder = null;
      return tail;
    },
    encoding(): "utf-8" | "gbk" | null {
      if (!decoder) return null;
      return decoder.encoding === "gbk" ? "gbk" : "utf-8";
    },
  };
}

/** A Chinese Windows console is GBK unless something said otherwise. */
function likelyGbkConsole(): boolean {
  if (process.platform !== "win32") return false;
  try { return /^zh/i.test(Intl.DateTimeFormat().resolvedOptions().locale); } catch { return false; }
}

/* ------------------------------------------------------------------ shell.run */

/** What one answer carries. Enough for a stack trace, small enough to stay in the context. */
const OUTPUT_LIMIT = 64 * 1024;
/** What the log file may hold. Past this the log itself says how much it dropped. */
const CAPTURE_LIMIT = 4 * 1024 * 1024;

/** Kill the whole tree: a build that spawned children must not survive the timeout. */
export function killTree(pid: number): void {
  try {
    if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(pid), "/t", "/f"], { windowsHide: true, timeout: 10_000 });
    else process.kill(-pid, "SIGKILL");
  } catch { /* already gone */ }
}

registerTool({
  name: "shell.run",
  description: "Run one shell command inside the workspace. The call itself succeeds even when the command fails: read success (and exit_code) for the command's verdict. If it is still running at timeout_s (default 30, max 120) it is kept as a background job and the answer names job_id, so a long build is not killed and restarted; job.output reads it and job.kill stops it. Long output keeps its tail — where a build says what failed — and the complete log is written to a file whose path is returned; fs.read can open that path.",
  schema: {
    type: "object",
    properties: { command: { type: "string" }, cwd: { type: "string" }, timeout_s: { type: "number" } },
    required: ["command"],
  },
  danger: true,
  // Its own timeout is capped at 120 s and kills the tree; give it room to report.
  timeoutMs: 150_000,
  handler: (args) => new Promise((settle, reject) => {
    const command = String(args.command ?? "").trim();
    if (!command) fail("command_required");
    if (command.length > 4000) fail("command_too_long");
    const cwd = safePath(args.cwd ?? ".");
    if (!statSync(cwd).isDirectory()) fail("not_a_directory");
    const seconds = Math.min(Math.max(Number(args.timeout_s) || 30, 1), 120);
    const started = Date.now();
    const shellExe = process.platform === "win32" ? (process.env.ComSpec || "cmd.exe") : "/bin/sh";
    const shellArgs = process.platform === "win32" ? ["/d", "/s", "/c", '"' + command + '"'] : ["-c", command];
    // detached on POSIX only: killTree kills the group, and a group needs a leader.
    // On Windows detached opens a new console, so the flag is false there.
    const child = spawn(shellExe, shellArgs, { cwd, windowsHide: true, detached: process.platform !== "win32", windowsVerbatimArguments: process.platform === "win32", env: { ...process.env } });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    // Two counters per stream: what arrived (the honest size) and what was kept for the
    // log. Keeping everything and trimming afterwards lets one runaway command hold the
    // whole build log in memory, so the copy stops at CAPTURE_LIMIT and the log admits it.
    const seen = { stdout: 0, stderr: 0 };
    const kept = { stdout: 0, stderr: 0 };
    let timedOut = false;
    let promoted = "";
    const keep = (bucket: Buffer[], stream: "stdout" | "stderr") => (chunk: Buffer) => {
      seen[stream] += chunk.length;
      // After promotion the job page is the only place the rest of the output can go.
      if (promoted && shellJobs) { try { shellJobs.append(promoted, stream, decodeConsole(chunk)); } catch { /* registry gone */ } }
      if (kept[stream] >= CAPTURE_LIMIT) return;
      const room = CAPTURE_LIMIT - kept[stream];
      const part = chunk.length > room ? chunk.subarray(0, room) : chunk;
      bucket.push(part);
      kept[stream] += part.length;
    };
    child.stdout?.on("data", keep(out, "stdout"));
    child.stderr?.on("data", keep(err, "stderr"));
    const answer = (code: number | null) => {
      const fullOut = decodeConsole(Buffer.concat(out));
      const fullErr = decodeConsole(Buffer.concat(err));
      // A long answer keeps its tail, not its head: a failing build prints the reason
      // for the failure on the last lines, and the first 64 KB is the part that only
      // says what it was doing. The head is not lost — it is in the log below.
      const tail = (text: string) => (text.length > OUTPUT_LIMIT ? text.slice(text.length - OUTPUT_LIMIT) : text);
      const stdout = tail(fullOut);
      const stderr = tail(fullErr);
      const cut = stdout.length !== fullOut.length || stderr.length !== fullErr.length;
      const dropped = (seen.stdout - kept.stdout) + (seen.stderr - kept.stderr);
      // The log is written only when the answer was trimmed: a short command should not
      // leave a file behind for every call.
      const logPath = cut ? writeToolLog("shell", [
        "$ " + command,
        "cwd: " + relPath(cwd),
        "exit: " + String(code) + (timedOut ? " (timed out after " + seconds + "s)" : ""),
        "at: " + new Date().toISOString(),
        "",
        "--- stdout (" + seen.stdout + " bytes) ---",
        fullOut,
        "--- stderr (" + seen.stderr + " bytes) ---",
        fullErr,
        ...(dropped > 0 ? ["[log capped at " + CAPTURE_LIMIT + " bytes per stream; " + dropped + " bytes were not stored]"] : []),
      ].join("\n")) : "";
      return {
        // The tool call succeeded; the command may not have. Saying both is the
        // difference between "the shell answered" and "the build passed".
        success: !timedOut && !promoted && code === 0,
        exit_code: code,
        timed_out: timedOut,
        stdout,
        stderr,
        truncated: cut,
        stdout_bytes: seen.stdout,
        stderr_bytes: seen.stderr,
        ...(cut ? { trimmed: "tail" } : {}),
        // Always name the log when the answer was trimmed: when the write failed the
        // answer has to say the rest is gone, not leave the model to guess it is not.
        ...(cut ? { log_path: logPath, ...(logPath ? {} : { log_unavailable: true }) } : {}),
        ...(promoted
          ? {
              promoted: true,
              job_id: promoted,
              note: "The command was still running at " + seconds + "s, so it was kept as job " + promoted + " instead of being killed; job.output reads it and job.kill stops it.",
            }
          : {}),
        duration_ms: Date.now() - started,
        ...(!promoted && !timedOut && code !== 0 ? { note: "The command ran and exited " + String(code) + "; success is false." } : {}),
      };
    };
    let done = false;
    const finish = (code: number | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      settle(answer(code));
    };
    const timer = setTimeout(() => {
      timedOut = true;
      // No registry (a test harness, or a build without one): the old contract.
      if (!shellJobs) { killTree(child.pid ?? 0); return; }
      const job = shellJobs.create({ kind: "shell", title: "shell: " + command.slice(0, 80), command });
      promoted = job.id;
      shellJobs.append(job.id, "log", "promoted after " + seconds + "s; still running");
      shellJobs.append(job.id, "stdout", decodeConsole(Buffer.concat(out)));
      shellJobs.append(job.id, "stderr", decodeConsole(Buffer.concat(err)));
      shellJobs.attachKill(job.id, () => killTree(child.pid ?? 0));
      child.once("exit", (exitCode: number | null) => {
        try { shellJobs?.finish(job.id, exitCode === 0 ? "done" : "failed", exitCode); } catch { /* registry gone */ }
      });
      if (!done) { done = true; clearTimeout(timer); settle(answer(null)); }
    }, seconds * 1000);
    child.once("error", (error: Error) => { done = true; clearTimeout(timer); reject(error); });
    child.once("exit", (code: number | null) => finish(code));
  }),
});

/* ------------------------------------------------------------------ terminals */

type LiveTerm = { id: string; child: ReturnType<typeof spawn>; buffer: string; cursor: number; startedAt: number; decoder: ReturnType<typeof createConsoleDecoder> };

const TERMS = new Map<string, LiveTerm>();
const TERM_MAX = 4;
const TERM_BUFFER = 200_000;

function termOf(id: unknown): LiveTerm {
  const session = TERMS.get(String(id ?? ""));
  if (!session) fail("no_session");
  return session;
}

registerTool({
  name: "term.start",
  description: "Start a persistent shell session that survives across tool calls. At most four at a time.",
  schema: { type: "object", properties: { cwd: { type: "string" }, shell: { type: "string" } } },
  danger: true,
  handler: (args) => {
    if (TERMS.size >= TERM_MAX) fail("too_many_sessions");
    const cwd = safePath(args.cwd ?? ".");
    if (!statSync(cwd).isDirectory()) fail("not_a_directory");
    const shell = String(args.shell ?? "").trim() || (process.platform === "win32" ? "cmd.exe" : "/bin/sh");
    const child = spawn(shell, [], { cwd, windowsHide: true, detached: process.platform !== "win32", env: { ...process.env } });
    const id = Math.random().toString(36).slice(2, 10);
    const decoder = createConsoleDecoder();
    const session: LiveTerm = { id, child, buffer: "", cursor: 0, startedAt: Date.now(), decoder };
    // One decoder per session, so a character split across two chunks still reads as
    // one character when term.read returns it.
    const push = (chunk: Buffer) => {
      session.buffer = (session.buffer + decoder.push(chunk)).slice(-TERM_BUFFER);
      if (session.cursor > session.buffer.length) session.cursor = session.buffer.length;
    };
    child.stdout?.on("data", push);
    child.stderr?.on("data", push);
    child.once("exit", () => { TERMS.delete(id); });
    TERMS.set(id, session);
    return { id, cwd: relPath(cwd), shell };
  },
});

registerTool({
  name: "term.write",
  description: "Send text to a terminal session; a newline is appended unless enter is false.",
  schema: { type: "object", properties: { id: { type: "string" }, input: { type: "string" }, enter: { type: "boolean" } }, required: ["id", "input"] },
  danger: true,
  handler: (args) => {
    const session = termOf(args.id);
    const input = String(args.input ?? "");
    const line = args.enter === false ? input : input + "\r\n";
    // The console reads the code page it writes: a Chinese Windows console decodes
    // GBK, so UTF-8 bytes for Chinese would echo as garbage.
    const encoding = session.decoder.encoding() || (likelyGbkConsole() ? "gbk" : "utf-8");
    if (encoding === "gbk" && /[^\x00-\x7f]/.test(line)) {
      const encoded = encodeConsoleText(line);
      session.child.stdin?.write(encoded.bytes);
      return { ok: true, id: session.id, bytes: encoded.bytes.length, encoding, ...(encoded.unmapped.length ? { unmapped: encoded.unmapped.slice(0, 20) } : {}) };
    }
    session.child.stdin?.write(line);
    return { ok: true, id: session.id, bytes: line.length, encoding };
  },
});

registerTool({
  name: "term.read",
  description: "Read what a terminal session printed since the last read.",
  schema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
  danger: false,
  handler: (args) => {
    const session = termOf(args.id);
    const text = session.buffer.slice(session.cursor);
    session.cursor = session.buffer.length;
    return { id: session.id, text: text.slice(0, cutAtCharBoundary(text, OUTPUT_LIMIT)), truncated: text.length > OUTPUT_LIMIT };
  },
});

registerTool({
  name: "term.list",
  description: "List the live terminal sessions.",
  schema: { type: "object", properties: {} },
  danger: false,
  handler: () => [...TERMS.values()].map((session) => ({ id: session.id, startedAt: session.startedAt, buffered: session.buffer.length })),
});

registerTool({
  name: "term.stop",
  description: "Close a terminal session and kill its shell.",
  schema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
  danger: true,
  handler: (args) => {
    const session = termOf(args.id);
    TERMS.delete(session.id);
    killTree(session.child.pid ?? 0);
    return { ok: true, id: session.id };
  },
});

/* ------------------------------------------------------------------ web.fetch */

/** What one answer carries inline. */
const FETCH_LIMIT = 256 * 1024;
/** What a single download may hold before the rest is dropped. */
const FETCH_MAX = 2 * 1024 * 1024;

/** IPv4 in the ranges that must never be reached from a tool. */
function ipv4IsPrivate(address: string): boolean {
  const parts = address.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b, c] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  if (a >= 224) return true;
  return false;
}

/** Expand an IPv6 address into its eight 16-bit groups. */
function groupsOf(address: string): number[] | null {
  let bare = address.split("%")[0];
  // An embedded IPv4 tail (::ffff:93.184.216.34) is written in decimal, so it is
  // folded into the two hex groups it stands for before parsing.
  const dotted = bare.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (dotted) {
    const octets = dotted[2].split(".").map(Number);
    if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
    bare = dotted[1] + (((octets[0] << 8) | octets[1]).toString(16)) + ":" + (((octets[2] << 8) | octets[3]).toString(16));
  }
  if (!bare.includes(":")) return null;
  const halves = bare.split("::");
  if (halves.length > 2) return null;
  const parse = (part: string) => (part ? part.split(":").filter((p) => p.length) : []);
  const head = parse(halves[0]);
  const tail = halves.length === 2 ? parse(halves[1]) : [];
  const missing = 8 - head.length - tail.length;
  if (missing < 0) return null;
  const rows = [...head, ...Array(halves.length === 2 ? missing : 0).fill("0"), ...tail];
  if (rows.length !== 8) return null;
  const out: number[] = [];
  for (const row of rows) {
    const value = parseInt(row, 16);
    if (!Number.isFinite(value) || value < 0 || value > 0xffff) return null;
    out.push(value);
  }
  return out;
}

/**
 * True for addresses that must never be reached from a tool.
 *
 * An IPv4-mapped address such as ::ffff:127.0.0.1 is still loopback: the earlier
 * version only looked at a few IPv6 prefixes and let it through, which is how a
 * tool call could reach a local service. Mapped and NAT64 forms are unwrapped and
 * judged as the IPv4 address they actually are.
 */
export function isPrivateAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return ipv4IsPrivate(address);
  if (family !== 6) return true;
  const groups = groupsOf(address);
  if (!groups) return true;
  const allZero = groups.slice(0, 7).every((g) => g === 0);
  if (allZero && groups[7] <= 1) return true;
  if ((groups[0] & 0xfe00) === 0xfc00) return true;
  if ((groups[0] & 0xffc0) === 0xfe80) return true;
  if ((groups[0] & 0xff00) === 0xff00) return true;
  // ::ffff:a.b.c.d and ::ffff:0:a.b.c.d, the IPv4-mapped forms.
  const mapped = groups[0] === 0 && groups[1] === 0 && groups[2] === 0 && groups[3] === 0 && groups[4] === 0 && groups[5] === 0xffff;
  if (mapped) return ipv4IsPrivate([(groups[6] >> 8) & 0xff, groups[6] & 0xff, (groups[7] >> 8) & 0xff, groups[7] & 0xff].join("."));
  // 64:ff9b::/96, the NAT64 prefix, carries an IPv4 address too.
  if (groups[0] === 0x64 && groups[1] === 0xff9b && groups[2] === 0 && groups[3] === 0 && groups[4] === 0 && groups[5] === 0) {
    return ipv4IsPrivate([(groups[6] >> 8) & 0xff, groups[6] & 0xff, (groups[7] >> 8) & 0xff, groups[7] & 0xff].join("."));
  }
  return false;
}

/** One request, connected to an address that was already checked. */
function requestPinned(url: URL, address: string): Promise<{ status: number; location: string; body: Buffer; capped: boolean; contentType: string }> {
  const secure = url.protocol === "https:";
  const port = url.port ? Number(url.port) : (secure ? 443 : 80);
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  const family = isIP(address) === 6 ? 6 : 4;
  // Static imports: a tool that needs require() cannot run under the ESM test
  // runner, which is where its behaviour is checked.
  const openRequest = (secure ? httpsRequest : httpRequest) as typeof httpRequest;
  // The options are typed where they are built: the overloads of request() otherwise
  // report an unrelated property when one of them does not fit.
  // servername is a TLS option: http ignores it, https needs it for SNI.
  const options: RequestOptions & { servername?: string } = {
    // The connection goes to the checked address, never through a second lookup,
    // so a hostile DNS answer cannot turn a public name into a private target.
    host: address,
    family,
    port,
    path: url.pathname + url.search,
    method: "GET",
    servername: secure ? hostname : undefined,
    headers: { Host: url.host, "User-Agent": "Hymnix-Tool/1.0", Accept: "*/*" },
    timeout: 8000,
  };
  return new Promise((settle, reject) => {
    const request = openRequest(options, (response: IncomingMessage) => {
      const chunks: Buffer[] = [];
      let size = 0;
      let capped = false;
      response.on("data", (chunk: Buffer | string) => {
        const bytes = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk;
        if (size >= FETCH_MAX) { capped = true; return; }
        size += bytes.length;
        chunks.push(bytes);
      });
      // A body cut at the cap is a fact about the download, not about the answer: the
      // caller has to know whether what it holds is the whole page.
      response.on("end", () => settle({ status: Number(response.statusCode || 0), location: String(response.headers.location || ""), body: Buffer.concat(chunks), capped, contentType: String(response.headers["content-type"] || "") }));
    });
    request.on("timeout", () => { request.destroy(new Error("timeout")); });
    request.on("error", reject);
    request.end();
  });
}

/** Resolve, refuse private destinations, then connect to the address that was checked. */
async function checkedRequest(url: URL, trusted = false): Promise<{ status: number; location: string; body: Buffer; capped: boolean; contentType: string }> {
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  // The private-destination rule is what keeps a model from reading the machine it runs
  // on. HX_HTTP_ALLOW is an operator's explicit list of hosts, so a host named there is
  // trusted on purpose (a dev server, a fixture): the address is still the one that was
  // resolved and pinned, never a second lookup, and everything unnamed stays refused.
  if (isIP(hostname)) {
    if (!trusted && isPrivateAddress(hostname)) fail("private_destination");
    return await requestPinned(url, hostname);
  }
  let rows: Array<{ address: string }>;
  try { rows = await lookup(hostname, { all: true }); } catch { fail("resolve_failed"); }
  if (!rows.length) fail("resolve_failed");
  for (const row of rows) if (!trusted && isPrivateAddress(row.address)) fail("private_destination");
  return await requestPinned(url, rows[0].address);
}

/**
 * The answer for one downloaded body: its beginning inline, the whole text on disk.
 *
 * A page larger than the inline budget used to come back cut with `truncated: false`,
 * because the flag compared the body against a limit the reader had already stopped at.
 * The complete text now lands in a tool log the way a long command's output does, so
 * "read the rest" is a real instruction instead of a dead end.
 */
export function buildFetchAnswer(input: { url: string; status: number; body: Buffer; capped: boolean; contentType?: string }): Record<string, unknown> {
  const decoded = decodeConsole(input.body);
  // A docs page is mostly markup: converting first means the inline budget is spent on
  // words a reader would see, not on a script bundle (and the same page usually ends up
  // small enough that nothing needs to spill at all).
  const html = looksLikeHtml(input.contentType || "", input.body);
  const converted = html ? htmlToText(decoded) : decoded;
  const title = html ? htmlTitle(decoded) : "";
  const meta = { ...(html ? { converted: "html" } : {}), ...(title ? { title } : {}) };
  const truncated = input.capped || converted.length > FETCH_LIMIT;
  // The inline head ends on a character boundary: a page of emoji must not hand back
  // half of one, the same rule the search preview and the file window follow.
  const text = truncated ? converted.slice(0, cutAtCharBoundary(converted, FETCH_LIMIT)) : converted;
  if (!truncated) return { status: input.status, url: input.url, text, truncated: false, bytes: input.body.length, ...meta };
  const logPath = writeToolLog("web", [
    "$ GET " + input.url,
    "status: " + input.status,
    "at: " + new Date().toISOString(),
    "bytes: " + input.body.length + " raw" + (input.capped ? " (download capped at " + FETCH_MAX + ")" : ""),
    ...(html ? ["converted: html -> text" + (title ? " (" + title + ")" : "")] : []),
    "",
    converted,
  ].join("\n"));
  return {
    status: input.status,
    url: input.url,
    text,
    truncated: true,
    bytes: input.body.length,
    ...meta,
    ...(input.capped ? { capped: true } : {}),
    ...(logPath ? { log_path: logPath } : { log_unavailable: true }),
    notice: "Only the first " + Math.round(FETCH_LIMIT / 1024) + " KB are inline; the complete text is in log_path, and fs.read can page it with start/lines.",
  };
}

registerTool({
  name: "web.fetch",
  description: "Fetch one http(s) URL and return its text (max 256 KB inline). A page served as HTML is converted to readable text (headings, links, lists) instead of raw markup. Private and loopback destinations are refused. A larger page keeps its beginning inline and its complete text in the returned log_path.",
  schema: { type: "object", properties: { url: { type: "string" } }, required: ["url"] },
  danger: false,
  handler: async (args) => {
    let current = String(args.url ?? "");
    const allow = String(process.env.HX_HTTP_ALLOW || "").split(",").map((row) => row.trim().toLowerCase()).filter(Boolean);
    for (let hop = 0; hop < 11; hop += 1) {
      let parsed: URL;
      try { parsed = new URL(current); } catch { fail("invalid_url"); }
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") fail("invalid_url");
      const trusted = allow.length > 0 && allow.includes(parsed.hostname.toLowerCase());
      if (allow.length && !trusted) fail("host_not_allowed");
      const response = await checkedRequest(parsed, trusted);
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        if (!response.location) fail("redirect_invalid");
        if (hop >= 10) fail("too_many_redirects");
        current = new URL(response.location, parsed).toString();
        continue;
      }
      return buildFetchAnswer({ url: parsed.toString(), status: response.status, body: response.body, capped: response.capped, contentType: response.contentType });
    }
    fail("too_many_redirects");
  },
});

export const toolDirectories = () => ({ root: toolRoot(), exists: existsSync(toolRoot()) });
