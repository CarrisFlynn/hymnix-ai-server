/**
 * Does this tool call need the user's yes?
 *
 * The renderer used to answer from a hardcoded set of names, which cannot describe a
 * tool whose name is only known at runtime (an MCP server's tools are
 * mcp__<server>__<tool>) and cannot express a user's decision to trust one server and
 * not another. The main process already publishes each tool's danger flag — it comes
 * from the tool definition and, for MCP, from the server's "trusted" setting — so the
 * gate reads that first and falls back to the set only when no definition has arrived.
 *
 * Pure, so the rule can be tested without a window.
 */

/** The definition fields the gate needs; anything else on the object is ignored. */
export function needsApproval(name, defs, dangerSet) {
  const tool = String(name || "");
  if (!tool) return false;
  if (Array.isArray(defs)) {
    const def = defs.find((row) => row && row.name === tool);
    if (def && typeof def.danger === "boolean") return def.danger;
  }
  // A tool that arrived without a definition is a runtime name: an MCP tool is the
  // only kind that can do that, and it runs outside this app.
  if (tool.startsWith("mcp__")) return true;
  return Boolean(dangerSet && typeof dangerSet.has === "function" && dangerSet.has(tool));
}
