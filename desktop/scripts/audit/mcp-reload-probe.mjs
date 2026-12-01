import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, listToolDefs } from "../../src/main/agent-tools.ts";
import { closeMcpConnections, connectMcp, reloadMcp } from "../../src/main/mcp.ts";

// Adding a server used to mean restarting the app. A reload closes what runs, drops the
// tools it registered and reads the file again; a server that is gone takes its tools
// with it, so a stale name cannot be called by accident.

const dir = mkdtempSync(join(tmpdir(), "hymnix-mcp-reload-probe-"));
const fixture = join(process.cwd(), "tests", "fixtures", "mcp-echo-server.mjs");
const file = join(dir, "mcp.json");
const write = (servers) => writeFileSync(file, JSON.stringify({ mcpServers: servers }), "utf8");
const names = () => listToolDefs().map((tool) => tool.name).filter((name) => name.startsWith("mcp__")).sort();

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

try {
  write({ first: { command: process.execPath, args: [fixture] } });
  const before = await connectMcp(file);
  check("the first server is live", before.tools === 3, JSON.stringify(before));

  write({ first: { command: process.execPath, args: [fixture] }, second: { command: process.execPath, args: [fixture] } });
  const grown = await reloadMcp();
  check("a reload picks up the new server", grown.servers === 2 && grown.tools === 6, JSON.stringify(grown));
  check("both servers' tools are registered", names().filter((name) => name.startsWith("mcp__second__")).length === 3, JSON.stringify(names()));

  write({});
  const emptied = await reloadMcp();
  check("removing every server removes every tool", emptied.tools === 0 && names().length === 0, JSON.stringify({ tools: emptied.tools, names: names() }));
  const stale = await callLocalTool("mcp__first__echo", { text: "x" });
  check("the old name is not callable", stale.ok === false && stale.error === "tool_not_found", String(stale.error));
} finally {
  closeMcpConnections();
  rmSync(dir, { recursive: true, force: true });
}

console.log("MCPRELOAD " + JSON.stringify({ ok: problems.length === 0, problems, names: names() }));
process.exit(problems.length ? 1 : 0);
