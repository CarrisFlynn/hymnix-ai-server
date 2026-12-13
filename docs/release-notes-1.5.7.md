## Hymnix Orbit 1.5.7

One typographic system, and pages that are built the same way.

### Typography

- **Every text size carries its line height.** The scale now runs 11/14, 12/18, 13/20, 14/22, 16/24, 20/28 and 24/32 — the pairs DSH uses — instead of one inherited line height for everything.
- **Page titles are titles.** 20px at weight 500 across all ten pages, where they used to be 15px at 600 and read as bold labels.
- **Body copy and the composer** sit at 14px on a 24px line, matching DSH's markdown baseline; the sidebar uses 14/20 with 12/18 timestamps.

### Consistency

- **The changelog page joins the shared shell.** It was the last page with its own 26px heading, its own border and its own header block; it now uses the same page header as every other page, with the release count as a hint in the page actions.
- **Filter switches are one size.** Jobs and Automation filters were 11px in a 27px box while the navigation tabs beside them were 14px in 32px. Both are now 12px in a 28px row.
- **A switch in a setting row stays a control.** The language selector stretched two 370px buttons across the card; each option is now 76px.

### Fixes

- **Monitor no longer calls the connection type a version.** 服务详情 read the gateway kind ("direct") into 版本; the version now comes from the gateway's status payload and the connection kind has its own row.
- **A new session is not called "New chat" in a Chinese window.** The placeholder name and the check that replaces it now know both languages.
- **The update card follows the updater again.** Checking called GitHub directly from a handler unrelated to the state machine, so the card could say "up to date" while the updater knew otherwise; every push from the main process also landed in a no-op, so progress and failures never arrived.
- **The update card speaks plainly:** 已是最新版本 with the current version, 新版本可用, 正在下载 x%, 版本 x 已就绪, and a failure that names the step. Settings carries a small dot while an update waits.
- **Automation rows match the task list they belong to:** status only when not active, the frequency, and the next run with a relative hint. Run now, Pause and Resume live in the task, and opening the page re-reads the catalog so tasks created by the agent appear.
- **Changelog tags are readable:** the short tags are Chinese now (自动检查, 筛选, 编辑器) instead of identifiers like "auto check".

### Verification

- All ten pages report a 52px header with no overflow at 1280 wide, and every page heading computes 20px/28px/500. The gate passes: 655 JavaScript tests, 38 Python tests, 63 tools, 56 fast probes, 7 behaviour probes.
