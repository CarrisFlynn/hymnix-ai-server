## Hymnix Orbit 1.5.3

A pass over the places where a tool told the model something that was not true.

### Tools

- **A long command keeps its tail, and its whole log.** `shell.run` returned the first 64 KB of output and dropped the rest; it now returns the last 64 KB per stream, reports the real byte counts, and writes the complete output to disk so a build log is not lost at the point it becomes interesting.
- **`fs.read` can read deep into a large file.** A ranged read sliced only the first 200 KB, so line 50,000 of a 2 MB file was unreachable. Ranged reads now walk the file window by window.
- **`web.fetch` no longer calls a truncated page complete.** The 256 KB cap is 2 MB, the result says whether it hit the cap, and the full body is written to disk for the reader that needs it.
- **`web.fetch` hands over text, not markup.** HTML is converted to readable text with the title kept, so the model stops spending its window on tags.
- **`repo.search` can narrow the search.** An `include` glob (`*.ts`, `src/**`) filters the files searched and a `path` limits the subtree, and a capped file list says how many were left out instead of pretending it saw everything.

### Context

- **The model gets a clock every turn.** It used to guess today's date; the prompt now carries the local time and zone.
- **`/compact` folds immediately**, instead of waiting for the budget to be exceeded.
- **A workspace's own instructions reach the prompt.** `AGENTS.md` (and the equivalents) are read from the working directory, bounded and clearly labelled as project rules.

### Guardrails

- **Repeated calls are pointed out.** When the same tool call runs three, five and eight times in a turn, the model is told once per threshold instead of being left to loop.
- **Truncated listings say what they cost.** A directory listing that hits its cap reports how many entries were dropped.

### Verification

- Every item above ships with a behaviour probe registered with the gate; the gate is green on this tree (typecheck, 390 JavaScript tests, 22 Python tests, design tokens, 279/279 contrast, tool advertising, browser probes, page renders).
