/**
 * Git worktrees, so an experiment can run beside the checkout instead of on it.
 *
 * Everything here shells out to git with an argument vector (never a shell
 * string), refuses anything that is not inside the repository, and reports the
 * real git message when a command fails rather than a generic error.
 */
import { execFile } from "node:child_process";
import { realpathSync } from "node:fs";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fail, registerTool, toolRoot } from "./agent-tools.ts";
import { cutAtCharBoundary } from "./text-boundary.ts";

export type WorktreeRow = { path: string; branch: string; head: string; bare: boolean; current: boolean };

const NAME = /^[a-z0-9][a-z0-9-]{1,40}$/;

function git(cwd: string, args: string[], timeoutMs = 20_000): Promise<{ ok: boolean; out: string; err: string }> {
  return new Promise((settle) => {
    execFile("git", args, { cwd, timeout: timeoutMs, windowsHide: true, maxBuffer: 1024 * 1024 }, (error, stdout, stderr) => {
      settle({ ok: !error, out: String(stdout || ""), err: String(stderr || (error ? error.message : "")) });
    });
  });
}

/** True when the folder is the top of a git work tree. */
export async function isRepo(root: string): Promise<boolean> {
  if (!root || !existsSync(root)) return false;
  const result = await git(root, ["rev-parse", "--is-inside-work-tree"]);
  return result.ok && result.out.trim() === "true";
}

/** Parse `git worktree list --porcelain` into rows. */
export function parseWorktrees(text: string): WorktreeRow[] {
  const rows: WorktreeRow[] = [];
  let current: WorktreeRow | null = null;
  for (const line of String(text || "").split(/\r?\n/)) {
    if (line.startsWith("worktree ")) {
      if (current) rows.push(current);
      current = { path: line.slice(9).trim(), branch: "", head: "", bare: false, current: rows.length === 0 };
      continue;
    }
    if (!current) continue;
    if (line.startsWith("HEAD ")) current.head = line.slice(5).trim().slice(0, 12);
    else if (line.startsWith("branch ")) current.branch = line.slice(7).trim().replace(/^refs\/heads\//, "");
    else if (line.trim() === "bare") current.bare = true;
    else if (line.trim() === "detached") current.branch = "(detached)";
  }
  if (current) rows.push(current);
  return rows;
}

export async function listWorktrees(root: string): Promise<{ ok: boolean; worktrees?: WorktreeRow[]; error?: string }> {
  if (!(await isRepo(root))) return { ok: false, error: "not_a_repository" };
  const result = await git(root, ["worktree", "list", "--porcelain"]);
  if (!result.ok) return { ok: false, error: (result.err || "git_failed").slice(0, 300) };
  return { ok: true, worktrees: parseWorktrees(result.out) };
}

/**
 * Create a sibling worktree on a new branch. The name becomes both the branch
 * and the folder, and is validated before it reaches git.
 */
/**
 * A ref the model may pass to git. A leading dash is refused because git would
 * read it as an option (--force, --help, ...), which is the whole injection.
 */
export function isSafeRef(value: unknown): boolean {
  const text = String(value ?? "").trim();
  if (!text || text.length > 120) return false;
  if (text.startsWith("-")) return false;
  return /^[A-Za-z0-9._\/~^@{}:-]+$/.test(text);
}

export async function createWorktree(root: string, input: { name?: unknown; from?: unknown }): Promise<{ ok: boolean; path?: string; branch?: string; base?: string; error?: string }> {
  if (!(await isRepo(root))) return { ok: false, error: "not_a_repository" };
  const name = String(input.name || "").trim();
  if (!NAME.test(name)) return { ok: false, error: "invalid_name" };
  const from = String(input.from || "HEAD").trim() || "HEAD";
  // A leading dash would be read by git as an option (--force, --help, ...), so
  // the shape check rejects it; --end-of-options then makes that explicit.
  if (!isSafeRef(from)) return { ok: false, error: "invalid_ref" };
  const target = join(dirname(resolve(root)), name);
  if (existsSync(target)) return { ok: false, error: "path_exists" };
  const base = await git(root, ["rev-parse", "--short", "--end-of-options", from]);
  if (!base.ok) return { ok: false, error: "unknown_ref" };
  const created = await git(root, ["worktree", "add", target, "-b", name, "--end-of-options", from], 60_000);
  if (!created.ok) return { ok: false, error: (created.err || "git_failed").slice(0, 300) };
  return { ok: true, path: target, branch: name, base: base.out.trim() };
}

export async function removeWorktree(root: string, input: { path?: unknown }): Promise<{ ok: boolean; error?: string }> {
  if (!(await isRepo(root))) return { ok: false, error: "not_a_repository" };
  const target = String(input.path || "").trim();
  if (!target || target.length > 400) return { ok: false, error: "invalid_path" };
  const listed = await listWorktrees(root);
  if (!listed.ok) return { ok: false, error: listed.error };
  // git prints the path it recorded, which on a Windows runner can be the long form
  // of a directory whose short name (RUNNER~1) is what the caller passed in. Compare
  // the resolved real paths instead of the strings git echoed back.
  const real = (value: string): string => {
    const resolved = resolve(value);
    try { return realpathSync.native(resolved); } catch { return resolved; }
  };
  const wanted = real(target);
  const same = (a: string, b: string): boolean => (process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b);
  const known = (listed.worktrees || []).find((row) => same(real(row.path), wanted));
  if (!known) return { ok: false, error: "not_a_worktree" };
  if (known.current) return { ok: false, error: "refuses_main_checkout" };
  const removed = await git(root, ["worktree", "remove", known.path], 60_000);
  if (!removed.ok) return { ok: false, error: (removed.err || "git_failed").slice(0, 300) };
  return { ok: true };
}

/** One `git status --porcelain=v1 -b` answer, parsed. */
export type RepoStatus = {
  branch: string;
  detached: boolean;
  ahead: number;
  behind: number;
  clean: boolean;
  changed: Array<{ status: string; index: string; worktree: string; path: string }>;
  count: number;
  omitted: number;
};

const STATUS_LIMIT = 200;

/** Pure: the porcelain text in, the answer out. */
export function parseStatus(text: string, limit = STATUS_LIMIT): RepoStatus {
  const rows = String(text || "").split(/\r?\n/).filter((line) => line.length > 0);
  const head = rows.length && rows[0].startsWith("## ") ? rows[0].slice(3) : "";
  const rest = head ? rows.slice(1) : rows;
  // "main...origin/main [ahead 1, behind 2]", "HEAD (no branch)", "main" after init.
  const detached = /^HEAD \(no branch\)/.test(head) || /^[0-9a-f]{7,40}$/.test(head.trim());
  const namePart = head.replace(/\[[^\]]*\]/, "").trim();
  const branch = detached ? "" : (namePart.split("...")[0] || "").trim();
  const ahead = Number((head.match(/ahead (\d+)/) || [])[1] || 0);
  const behind = Number((head.match(/behind (\d+)/) || [])[1] || 0);
  const changed = rest.map((line) => {
    // Porcelain has two columns: index (staged) and work tree. Collapsing them lost the
    // difference between "ready to commit" and "not staged yet", so both are reported
    // next to the combined code the callers already read.
    const xy = line.slice(0, 2);
    const code = xy.trim() || xy;
    const path = line.slice(3).trim();
    return {
      status: code,
      index: xy[0] === " " || xy[0] === undefined ? "" : xy[0],
      worktree: xy[1] === " " || xy[1] === undefined ? "" : xy[1],
      path,
    };
  }).filter((row) => row.path);
  const kept = changed.slice(0, limit);
  return {
    branch,
    detached,
    ahead,
    behind,
    clean: changed.length === 0,
    changed: kept,
    count: changed.length,
    omitted: Math.max(0, changed.length - kept.length),
  };
}

/** Run git status in this repository and parse it. */
export async function repoStatus(root: string, limit = STATUS_LIMIT): Promise<{ ok: boolean; status?: RepoStatus; error?: string }> {
  if (!(await isRepo(root))) return { ok: false, error: "not_a_repository" };
  const result = await git(root, ["status", "--porcelain=v1", "-b", "--untracked-files=normal"], 10_000);
  if (!result.ok) return { ok: false, error: (result.err || "git_failed").slice(0, 300) };
  return { ok: true, status: parseStatus(result.out, limit) };
}

registerTool({
  name: "repo.status",
  description: "The current git branch, how far it is ahead or behind its upstream, and which files differ from HEAD. Read-only: it answers where the work is without the approval a shell command needs.",
  schema: { type: "object", properties: { limit: { type: "number", description: "How many changed paths to list, 1-2000, default 200" } } },
  danger: false,
  handler: async (args) => {
    const limit = Math.min(Math.max(Number(args.limit) || STATUS_LIMIT, 1), 2000);
    const result = await repoStatus(toolRoot(), limit);
    if (!result.ok) fail(result.error || "git_failed");
    const status = result.status as RepoStatus;
    // A list that stopped is not a clean tree: say how many paths were not shown.
    const notice = status.omitted > 0 ? status.omitted + " more changed path" + (status.omitted === 1 ? " was" : "s were") + " not listed; raise limit to see them." : "";
    return {
      branch: status.branch,
      detached: status.detached,
      ahead: status.ahead,
      behind: status.behind,
      clean: status.clean,
      count: status.count,
      changed: status.changed,
      omitted: status.omitted,
      ...(notice ? { notice } : {}),
    };
  },
});

/** "3 files changed, 12 insertions(+), 4 deletions(-)" -> numbers, or zeros when git says nothing. */
export function parseNumstat(text: string): { files: number; added: number; removed: number; binary: number } {
  const rows = String(text || "").split(/\r?\n/).filter((line) => line.trim().length > 0);
  let added = 0;
  let removed = 0;
  let binary = 0;
  for (const row of rows) {
    const [add, del] = row.split("\t");
    if (add === "-" || del === "-") { binary += 1; continue; }
    added += Number(add) || 0;
    removed += Number(del) || 0;
  }
  return { files: rows.length, added, removed, binary };
}

/** The working tree diff (or the staged one), capped and reported honestly. */
export async function repoDiff(root: string, input: { path?: string; staged?: boolean; base?: string; maxChars?: number } = {}) {
  if (!(await isRepo(root))) return { ok: false as const, error: "not_a_repository" };
  const target = String(input.path || "").trim();
  const scope = target ? ["--", target] : [];
  // Three views, one flag each: the working tree (default), the index (staged), and
  // everything since the last commit (base: "head"). Reviewing your own work usually
  // wants the third, because it does not care what was added to the index.
  const againstHead = String(input.base || "").toLowerCase() === "head";
  const which = againstHead ? ["HEAD"] : input.staged ? ["--cached"] : [];
  const numbers = await git(root, ["diff", "--numstat", "--no-color", ...which, ...scope], 20_000);
  if (!numbers.ok) return { ok: false as const, error: (numbers.err || "git_failed").slice(0, 300) };
  const stats = parseNumstat(numbers.out);
  if (!stats.files) return { ok: true as const, path: target || ".", staged: Boolean(input.staged), base: againstHead ? "head" : "worktree", files: 0, added: 0, removed: 0, binary: 0, patch: "", truncated: false, clean: true };
  const patch = await git(root, ["diff", "--no-color", "--unified=3", ...which, ...scope], 20_000);
  if (!patch.ok) return { ok: false as const, error: (patch.err || "git_failed").slice(0, 300) };
  const budget = Math.min(Math.max(Number(input.maxChars) || 40_000, 500), 200_000);
  const text = patch.out;
  // A cut patch ends on a character boundary and on a line, so a hunk is never
  // half a line that reads like the whole change.
  let body = text.length > budget ? text.slice(0, cutAtCharBoundary(text, budget)) : text;
  if (body.length < text.length) body = body.slice(0, body.lastIndexOf("\n") + 1 || body.length);
  const truncated = body.length < text.length;
  return {
    ok: true as const,
    path: target || ".",
    staged: Boolean(input.staged),
    base: againstHead ? "head" : "worktree",
    files: stats.files, added: stats.added, removed: stats.removed, binary: stats.binary,
    patch: body,
    truncated,
    clean: false,
    ...(truncated ? { patch_chars: text.length, notice: "The patch is " + text.length + " characters; the answer keeps the first " + body.length + ". Narrow path, or ask for one file at a time." } : {}),
  };
}

registerTool({
  name: "repo.diff",
  description: "The uncommitted changes in this repository: how many files, how many lines added and removed, and the unified diff itself (capped, with the real size reported). Read-only: reviewing your own work does not need a shell approval. Pass staged: true for what is about to be committed, and path to look at one file.",
  schema: {
    type: "object",
    properties: {
      path: { type: "string", description: "One file or folder inside the repository; omit for everything" },
      staged: { type: "boolean", description: "Diff the index against HEAD instead of the working tree" },
      base: { type: "string", description: "Set to \"head\" for everything changed since the last commit (index and working tree together)" },
      max_chars: { type: "number", description: "Patch budget, 500-200000, default 40000" },
    },
  },
  danger: false,
  handler: async (args) => {
    const result = await repoDiff(toolRoot(), { path: typeof args.path === "string" ? args.path : "", staged: args.staged === true, base: typeof args.base === "string" ? args.base : "", maxChars: Number(args.max_chars) || undefined });
    if (!result.ok) fail(result.error || "git_failed");
    return result;
  },
});

/** One commit row, as the model reads it. */
export type CommitRow = { hash: string; short: string; author: string; date: string; subject: string };

/** Pure: `git log` with %x1f separators in, rows out. */
export function parseCommits(text: string): CommitRow[] {
  return String(text || "").split(/\r?\n/).filter((line) => line.includes("\u001f")).map((line) => {
    const [hash, author, date, subject] = line.split("\u001f");
    return { hash: String(hash || ""), short: String(hash || "").slice(0, 7), author: String(author || ""), date: String(date || ""), subject: String(subject || "") };
  });
}

/** The most recent commits, optionally restricted to one path. */
export async function repoLog(root: string, input: { limit?: number; path?: string } = {}) {
  if (!(await isRepo(root))) return { ok: false as const, error: "not_a_repository" };
  const limit = Math.min(Math.max(Number(input.limit) || 20, 1), 100);
  const target = String(input.path || "").trim();
  const args = ["log", "--no-color", "--date=iso-strict", "--pretty=format:%H%x1f%an%x1f%ad%x1f%s", "-n", String(limit + 1), ...(target ? ["--", target] : [])];
  const result = await git(root, args, 20_000);
  if (!result.ok) return { ok: false as const, error: (result.err || "git_failed").slice(0, 300) };
  const rows = parseCommits(result.out);
  // One extra row is asked for only to know whether the list was cut.
  const more = rows.length > limit;
  const kept = rows.slice(0, limit);
  return {
    ok: true as const,
    path: target || ".",
    limit,
    commits: kept,
    more,
    ...(more ? { notice: "There are older commits than these " + kept.length + "; raise limit (max 100) or pass path to narrow." } : {}),
  };
}

registerTool({
  name: "repo.log",
  description: "The most recent commits: hash, author, date and subject, newest first, optionally restricted to one path. Read-only history, so understanding a change does not need a shell approval. It says when older commits exist beyond the limit.",
  schema: {
    type: "object",
    properties: {
      limit: { type: "number", description: "How many commits, 1-100, default 20" },
      path: { type: "string", description: "Only commits that touched this file or folder" },
    },
  },
  danger: false,
  handler: async (args) => {
    const result = await repoLog(toolRoot(), { limit: Number(args.limit) || undefined, path: typeof args.path === "string" ? args.path : "" });
    if (!result.ok) fail(result.error || "git_failed");
    return result;
  },
});

/** One local branch, as the model reads it. */
export type BranchRow = { name: string; short: string; date: string; upstream: string; subject: string; current: boolean };

/** Pure: `for-each-ref` with %1f separators in, branch rows out. */
export function parseBranches(text: string, current = ""): BranchRow[] {
  return String(text || "").split(/\r?\n/).filter((line) => line.includes("\u001f")).map((line) => {
    const [name, short, date, upstream, subject] = line.split("\u001f");
    const branch = String(name || "").trim();
    return { name: branch, short: String(short || ""), date: String(date || ""), upstream: String(upstream || ""), subject: String(subject || ""), current: Boolean(current) && branch === current };
  }).filter((row) => row.name);
}

/** Local branches, newest commit first, with the current one marked. */
export async function repoBranches(root: string) {
  if (!(await isRepo(root))) return { ok: false as const, error: "not_a_repository" };
  const head = await git(root, ["rev-parse", "--abbrev-ref", "HEAD"], 10_000);
  if (!head.ok) return { ok: false as const, error: (head.err || "git_failed").slice(0, 300) };
  const current = head.out.trim();
  // One record per branch: the fields are separated by a unit separator so a subject
  // with a tab or a pipe cannot split a row.
  const listed = await git(root, ["for-each-ref", "--sort=-committerdate", "--format=%(refname:short)%1f%(objectname:short)%1f%(committerdate:iso-strict)%1f%(upstream:short)%1f%(contents:subject)", "refs/heads"], 20_000);
  if (!listed.ok) return { ok: false as const, error: (listed.err || "git_failed").slice(0, 300) };
  const branches = parseBranches(listed.out, current);
  return { ok: true as const, current, detached: current === "HEAD", branches, count: branches.length };
}

registerTool({
  name: "repo.branches",
  description: "Local branches, newest commit first: name, short hash, date, upstream and subject, with the current branch marked. Read-only, so choosing a base for a worktree or checking what exists does not need a shell approval.",
  schema: { type: "object", properties: {} },
  danger: false,
  handler: async () => {
    const result = await repoBranches(toolRoot());
    if (!result.ok) fail(result.error || "git_failed");
    return result;
  },
});
