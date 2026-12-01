/**
 * Folders the user has opened to this workspace, one approval at a time.
 *
 * A conversation is rooted in one folder. When the task lives somewhere else — a
 * second project, a generated release, a config directory — every path tool says
 * out_of_scope and the only advice was "open that folder as the workspace", which
 * throws the conversation away. Codex answers the same situation with a model
 * request the user approves: its request_permissions tool asks for file-system or
 * network access with a reason, and this project's own history has a session that
 * asked for write access to a second project folder and was granted it.
 *
 * This module is the granted side of that: the tool asks, the user approves, and
 * the path is remembered for this workspace. Nothing here decides anything — it
 * only records what a person said yes to, and answers whether a path is covered.
 *
 * Modes are one-way: a write grant also allows reading, a read grant never allows
 * writing. Paths are compared after symlink resolution on the caller's side, so a
 * link inside a granted folder cannot point out of it.
 */
import { isAbsolute, relative } from "node:path";

export type AccessMode = "read" | "write";
export type AccessGrant = { path: string; mode: AccessMode };

const grants: AccessGrant[] = [];

/** Is the candidate the same folder as the root, or inside it? */
function covers(root: string, candidate: string): boolean {
  const rel = relative(root, candidate);
  return !rel.startsWith("..") && !isAbsolute(rel);
}

/** Record one approved folder. A broader grant already in place is kept and returned. */
export function grantAccess(path: string, mode: AccessMode): AccessGrant {
  const covered = grants.find((grant) => covers(grant.path, path) && (grant.mode === "write" || grant.mode === mode));
  if (covered) return covered;
  const grant: AccessGrant = { path, mode };
  grants.push(grant);
  return grant;
}

/** The narrowest grant covering the target, if it is strong enough for the need. */
export function grantFor(target: string, need: AccessMode): AccessGrant | null {
  let best: AccessGrant | null = null;
  for (const grant of grants) {
    if (!covers(grant.path, target)) continue;
    if (need === "write" && grant.mode !== "write") continue;
    // The narrowest grant wins; at the same path a write grant is the stronger
    // answer, so a caller that asks about a folder reports what it can actually do.
    if (!best || grant.path.length > best.path.length || (grant.path.length === best.path.length && grant.mode === "write")) best = grant;
  }
  return best;
}

/** Everything granted to this workspace, oldest first. */
export function listGrants(): AccessGrant[] {
  return grants.map((grant) => ({ ...grant }));
}

/** A new workspace starts with no grants; the approval belonged to the old one. */
export function clearGrants(): void {
  grants.length = 0;
}
