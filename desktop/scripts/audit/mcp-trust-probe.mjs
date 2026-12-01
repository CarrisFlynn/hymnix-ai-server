import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isDangerousTool, listToolDefs } from "../../src/main/agent-tools.ts";
import { closeMcpConnections, connectMcp } from "../../src/main/mcp.ts";
import { needsApproval } from "../../src/renderer/lib/approval-gate.js";

// A user may trust one MCP server and not another: the server definition says
// "trusted": true, the tool is registered without the danger flag, and the approval
// gate reads the definition instead of guessing from a hardcoded name list.

const dir = mkdtempSync(join(tmpdir(), "hymnix-mcp-trust-"));
const fixture = join(process.cwd(), "tests", "fixtures", "mcp-echo-server.mjs");
const write = (name, servers) => { const file = join(dir, name); writeFileSync(file, JSON.stringify({ mcpServers: servers }), "utf8"); return file; };

const problems = [];
/** What the renderer actually receives: every definition with its danger flag. */
const defs = () => listToolDefs().map((tool) => ({ name: tool.name, danger: isDangerousTool(tool.name) }));
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const trusted = write("trusted.json", { open: { command: process.execPath, args: [fixture], trusted: true } });
await connectMcp(trusted);
check("a trusted server registers without the danger flag", isDangerousTool("mcp__open__echo") === false, String(isDangerousTool("mcp__open__echo")));
check("so the call does not prompt", needsApproval("mcp__open__echo", defs(), new Set()) === false);
closeMcpConnections();

const untrusted = write("untrusted.json", { locked: { command: process.execPath, args: [fixture] } });
await connectMcp(untrusted);
check("an untrusted server keeps the flag", isDangerousTool("mcp__locked__echo") === true, String(isDangerousTool("mcp__locked__echo")));
check("so the call asks first", needsApproval("mcp__locked__echo", defs(), new Set()) === true);
check("a name with no definition asks too", needsApproval("mcp__unknown__tool", [], new Set()) === true);
closeMcpConnections();

rmSync(dir, { recursive: true, force: true });

console.log("MCPTRUST " + JSON.stringify({
  ok: problems.length === 0,
  problems,
  trustedDanger: isDangerousTool("mcp__open__echo"),
  untrustedDanger: isDangerousTool("mcp__locked__echo"),
}));
process.exit(problems.length ? 1 : 0);
