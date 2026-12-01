/**
 * Read before write, and refuse a write built on a stale view.
 *
 * A model that never opened a file can still overwrite it — the tool only knew the
 * path — and a model that read the file ten minutes ago can overwrite whatever the
 * user typed into it since. Both writes look identical from the outside: the whole
 * file is replaced with no evidence that its current bytes were ever seen.
 *
 * DSH's fs observation policy is the reference (dsh-fs-observation-policy: an
 * `FS_NOT_OBSERVED` write is refused, a file that changed since it was read fails
 * `FS_STALE_VERSION`, and both carry the instruction to read and retry). The same
 * distinction is kept here: the version of a file is its size plus its mtime, which
 * is what a read record can cheaply hold, and an edit that already matches its anchor
 * text is still refused when the file moved on — the anchor may survive a change that
 * makes the rest of the replacement wrong.
 *
 * Observations are per process, not per saved session: a reload starts with no
 * observations, so the first write after a restart has to read the file again.
 */
import { statSync } from "node:fs";
import { resolve } from "node:path";

type Version = { present: true; mtimeMs: number; size: number } | { present: false };

const seen = new Map<string, Version>();

function key(target: string): string {
  const full = resolve(target);
  return process.platform === "win32" ? full.toLowerCase() : full;
}

/** Forget every read. A new workspace (or a restart) has observed nothing yet. */
export function clearObservations(): void {
  seen.clear();
}

/** Record the version a read just returned. A missing file is recorded as absent. */
export function observeVersion(target: string, info?: { mtimeMs: number; size: number }): void {
  if (info) {
    seen.set(key(target), { present: true, mtimeMs: info.mtimeMs, size: info.size });
    return;
  }
  try {
    const stat = statSync(target);
    seen.set(key(target), { present: true, mtimeMs: stat.mtimeMs, size: stat.size });
  } catch {
    seen.set(key(target), { present: false });
  }
}

/** A read that found nothing still counts as knowledge: a later create is allowed. */
export function observeAbsent(target: string): void {
  seen.set(key(target), { present: false });
}

export type MutationVerdict = { ok: true } | { ok: false; code: string; hint?: string };

function compare(target: string, info: { mtimeMs: number; size: number }): MutationVerdict {
  const version = seen.get(key(target));
  if (!version) return { ok: false, code: "fs_not_observed" };
  if (!version.present) {
    return {
      ok: false,
      code: "fs_stale_version",
      hint: "That file was missing when you looked and exists now; read it before changing it.",
    };
  }
  if (version.mtimeMs !== info.mtimeMs || version.size !== info.size) return { ok: false, code: "fs_stale_version" };
  return { ok: true };
}

/**
 * Whole-file write. Creating a file needs no read; replacing one needs a read of the
 * current bytes and no change since. A file that appeared after a read that found it
 * missing is a concurrent creation, not a target.
 */
export function checkWrite(target: string, info: { mtimeMs: number; size: number } | null): MutationVerdict {
  if (!info) {
    // A file that was read and is now gone was deleted while the model worked.
    // Re-creating it silently would undo that deletion; reading the missing path
    // first records the absence and makes the create deliberate (DSH's guarded
    // create says the same: follow the remedy, then the write is allowed).
    const version = seen.get(key(target));
    if (version && version.present) {
      return {
        ok: false,
        code: "fs_stale_version",
        hint: "That file was there when you read it and has been deleted since; read it again before recreating it.",
      };
    }
    return { ok: true };
  }
  return compare(target, info);
}

/** Anchored edit / patch target: it has to exist and to be exactly what was read. */
export function checkEdit(target: string, info: { mtimeMs: number; size: number }): MutationVerdict {
  return compare(target, info);
}
