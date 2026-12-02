# Security Notes

## Keys

- `api_key`: required by every model request. Share only with people you trust.
- `admin_key`: unlocks `/admin/*` (monitor, logs, cleanup). **Never share.**
- Keys are generated on first run and stored in `gateway_config.json`.
- Rotate by editing the file and restarting the app.

## Network exposure

- The gateway binds to `127.0.0.1` only.
- The tunnel is the only public entry point and is created on demand.
- By default Cloudflare quick tunnels get a random hostname; use your own domain + a named tunnel for a stable address.

## Web fetch and the outbound allow-list

The model can fetch pages, so the desktop app restricts where those requests may go:

- **Public addresses only.** Every address the resolver returns is checked; loopback, private, link-local, multicast, reserved and IPv4-mapped IPv6 addresses are refused, including the cloud metadata address `169.254.169.254`. A name that resolves to several addresses is refused if any of them is not public.
- **Pinned resolution.** The request is bound to the numeric IP that was checked, so a DNS rebind between the check and the connection cannot land elsewhere. Redirects are re-resolved and re-checked one hop at a time.
- **`HX_HTTP_ALLOW`** adds host names to the allow-list, matched exactly (comma separated). Set it only when you need the model to reach an internal host.

The gateway and the desktop app deliberately differ here: the gateway refuses a private address even when the host is allow-listed, because it answers for other people's machines; the desktop app honours the allow-list, because it runs on your machine.

Requests made from the settings page (test a connection, list models) go straight from the desktop process and are not subject to the rule above — otherwise a local Ollama on `127.0.0.1:11434` could never be tested. Those requests are reachable only from the local window; no model-side tool exposes them.

## Revoking a share

A share password is also the credential a guest trades for the gateway key. Changing the password, turning sharing off, or sending `revoke_tokens` to `/admin/network` **rotates that key**, so guests who already hold it stop working — the response carries the new key once, for the host's own panel. While sharing is off, a key presented from any peer other than this machine is refused even if it was issued earlier.

## What an absolute path may reach

`read_image`, `fs.stat` and the deliverable check accept a workspace-relative path, or an absolute path that is inside the workspace, inside the tool-log folder, or inside a folder you granted through `access.request`. Any other absolute path answers `out_of_scope`. This is the same rule `fs.read` follows; it used to be looser for images, which meant a poisoned page could have the model open a private picture and send it to a cloud model.

## Which tools ask first

- Main-process tools declare `danger: true`; the renderer asks before calling them.
- Renderer-native tools that change this machine — `worktree.create`, `worktree.remove`, `job.kill` — are approved at the dispatcher entrance, before any branch runs.
- Approval cards redact password, token, key and cookie arguments.

### Who counts as "this machine"

- The tool gate accepts a request only when it arrives on the loopback socket **and carries no forwarded identity header at all**. A header means it came through a proxy — the app's own tunnel, or a reverse proxy in front — so it is not the person sitting here, whether or not that proxy is trusted.
- The quota and ban bucket is the only place that may read the value of those headers, and only while `trust_proxy_headers` is on (i.e. while the app's own tunnel is running).
- These were briefly "unified" into one predicate that asked only for a *trusted* identity, which let a reverse proxy read the workspace. The gate is deliberately the stricter of the two.

## Approval prompts

- Tools that change this machine ask first; read-only tools do not.
- An approval is single-use, bound to the tool and a digest of its arguments, and expires after 60 seconds.
- A question asked of you has a deadline; a timeout is never read as consent.
- The danger hints shown in a prompt are heuristic. The boundary is the tool's `danger` flag plus the prompt itself; a crafted command that slips past the hint gains nothing.

## Logs are sensitive

`logs/conversations-*.jsonl` contains full prompts and replies. That is by design (you are the host), but:

- don't commit `logs/`;
- clean them with the monitor's filtered cleanup (it archives before deleting);
- treat the machine as holding private data.

## Resource safety

- The model is unloaded after `idle_unload_seconds` (default 60s) to save VRAM and power.
- Same-IP requests are serialized to avoid VRAM thrash; a busy client gets HTTP 429 with `code: "busy"`.

## AGPL-3.0

If you run a modified version as a network service, you must offer the modified source to its users.
