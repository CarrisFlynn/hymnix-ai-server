## Hymnix Orbit 1.5.4

The largest capability batch since the rewrite: the agent can reach MCP servers, search without a backtracking engine, read the repository without asking permission, and every answer it gets says what it actually did.

### MCP

- **MCP servers hand their tools to the model.** Servers from `mcp.json` are spawned over stdio JSON-RPC and their tools appear as `mcp__server__tool`.
- **Trust follows the tool definition.** A tool the main process marks dangerous asks first; `trusted: true` lets a server work without a prompt per call.
- **`/mcp` tells a dead server from a wedged one**, lists what is live, and says why a server stopped.
- **`mcp.json` reloads without restarting the app**, and a reloaded server is visible to the model immediately.
- **A tool answer is bounded**: 32 KB inline, the rest written to a log outside the workspace that can be paged.

### Search

- **Regular expressions run on a linear-time engine.** Thompson/Pike VM, O(n·m), no backtracking: a hostile `(a+)+$` over 60 K characters answers in 39 ms.
- **Unsupported constructs are refused, not approximated** — lookahead, backreferences, named groups and Unicode properties return `regex_unsupported`; an oversized repetition returns `regex_too_complex`.
- **A literal search can ignore case and match whole words**, and a truncated preview says it was truncated.
- **A search says which files it never read and which folders it never entered**, instead of implying the results are complete.

### Repository, without an approval

- **`repo.status`, `repo.diff`, `repo.log` and `repo.branches`** answer where the work is, what changed, recent history and the branch list — read-only, so no approval drawer.
- **`/git` and `/diff`** put the same answers in the conversation, including the staged column and the index.
- **`repo.diff` can answer for everything since the last commit**.

### Files, safely

- **Deleting or moving a link touches the link, not what it points at**, and a link whose target is gone can still be removed.
- **Deleting a file needs the same read-before rule as writing one.**
- **`fs.write` separates creating a file from replacing one**, and a file larger than one call can be written in chunks.
- **A tree names the folders it did not list**, shows what each entry is, and reads a linked folder as a folder.
- **A read returns real text or says it is not text**; previews, file windows and capped answers are cut between characters, never through one.

### Honest results

- **`shell.run` says whether the command succeeded**, not just that it answered.
- **`test.run` reports the suite verdict** instead of a second `ok`.
- **`todo_write` says what it merged and what it dropped.**
- **`session.search` says how many conversations it searched.**
- **A delegated agent says whether it is still working.**

### Runtime

- **A command or a test suite that outlives its timeout keeps running as a job**, and the job log can be paged rather than tailed.
- **At most eight read-only calls are in flight at once**; results keep the order the model asked for.
- **A turn is not cut off after six tool rounds** — the limit is 40.
- **A question has a deadline, and a timeout is not consent.**
- **Escape dismisses a question** instead of trapping the keyboard.
- **A full store says so** instead of losing the turn.

### Skills and images

- **The model is told which skills exist**, invokes one by name, and a skill installed while the app runs appears in the slash menu.
- **A picture is scaled before it reaches the model** — 1568 px long edge and 1.15 MP, never upscaled.

### Release engineering

- **The release numbers are measured.** `pnpm facts` runs the suites, the tool check and the page check and writes `docs/facts.json`; a CI job fails when the file is stale, so prose cannot drift again.
- **Every Python module counts**: discovery covers all 30 tests, including the gateway lifecycle that used to sit outside the gate.
- **The local gate takes about 1.8 minutes** (642 JavaScript tests, 30 Python, 63 tools, 56 fast probes, 6 behaviour probes, 10 pages).
