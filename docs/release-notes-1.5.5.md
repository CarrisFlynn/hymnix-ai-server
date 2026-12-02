## Hymnix Orbit 1.5.5

Four security fixes. Every one of them was found by attacking the running app, and every one now has a test that fails if it comes back.

### Critical

- **A prompted page could change your machine without asking.** `worktree.create`, `worktree.remove` and `job.kill` ran before the approval gate, so a model following instructions hidden in a web page or a repository file could create a git worktree and branch outside the workspace, delete one, or stop a background job — with nobody asked. They are approved at the dispatcher entrance now, before any branch runs, and the card says what will happen.
- **Any picture on the machine could be read and sent to the model.** `read_image` and the deliverable check accepted any absolute path and skipped the workspace rule entirely, so one injected instruction could open a private screenshot and attach it to the next request — to a cloud model, that means it left the machine. Absolute paths now follow the same rule `fs.read` does: workspace, tool-log folder, or a folder you granted. Anything else answers `out_of_scope`.

### Gateway sharing

- **A reverse proxy could read your workspace.** The tool gate decided "this is the person at the machine" by looking for two forwarded headers, so a proxy that only added `X-Real-IP`, `CF-Ray` or `CF-Visitor` slipped through and the read-only tools ran without approval. There is now one list of ten forwarded headers and one predicate behind both checks: a request on the loopback socket that carries **any** forwarded header came through a proxy, trusted or not, and is not the person sitting here.
- **Changing the share password did not lock anyone out.** The password a guest trades for the gateway key, and nothing rotated that key. Changing the password, turning sharing off, or sending `revoke_tokens` now rotates it and returns the new one once to the host's own panel; while sharing is off, a key from any peer but this machine is refused.

### Hardening

- **"Always allow" and "this session" now work.** The switches were read by the gateway approval path but not the local one, so the card kept appearing after you chose to stop being asked.
- **Approval cards redact secrets.** Password, token, key and cookie arguments are masked before display and archival.

### Verification

- Two test files and one running probe cover the closed boundaries: an outside image answers `out_of_scope`, `worktree.create` blocks on an approval card, every one of the ten forwarded headers is refused while a direct call is allowed, and a remote peer with a valid key is refused while sharing is off. Counts live in `docs/facts.json`.
