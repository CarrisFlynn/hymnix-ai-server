## Hymnix Orbit 1.5.5

A security release: three boundaries the red-team reports walked through are closed, and the gateway can finally revoke a share.

### Approval

- **Renderer-native tools ask first.** `worktree.create`, `worktree.remove` and `job.kill` used to return from the dispatcher before the general approval gate, so a poisoned page could create or delete a git worktree, or stop a background job, with nobody asked. They are approved at the entrance now, before any branch runs.
- **Approval cards redact secrets.** Password, token, key and cookie arguments are masked before the card is shown or archived.

### Files

- **An absolute path no longer skips the workspace rule.** `read_image` and the deliverable check accepted any absolute path; they now go through the same containment `fs.read` uses — workspace, tool-log folder, or a folder you granted.

### Sharing

- **A share can be revoked.** Changing the password, turning sharing off, or sending `revoke_tokens` rotates the gateway key, so a guest who already holds it stops working; the new key is returned once to the host's own panel.
- **A refused key stays refused.** While sharing is off, a key presented from any peer other than this machine is rejected, not just new `/connect` calls.
- **A reverse proxy is not this machine.** Any forwarded header on a loopback request means the request came through a proxy, so tools stay refused whether or not the proxy is trusted; only the quota bucket may read the identity, and only while the app's own tunnel runs.
- **One identity rule for the bucket.** The quota and ban bucket and the tool gate now read the forwarded identity through the same helper, so they cannot disagree about who is calling.

### Verification

- Two new test files cover both broken boundaries: an outside image is `out_of_scope`, and the worktree guard is reachable from the main process. Counts live in `docs/facts.json`.
