import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, listToolDefs } from "../../src/main/agent-tools.ts";
import { closeMcpConnections, connectMcp } from "../../src/main/mcp.ts";

// MCP over stdio: a config file names a server, the server lists tools, and each one
// becomes a local tool named mcp__<server>__<tool>. DSH and Codex both reach external
// tool servers this way; this probe runs the whole path against a real child process.

const dir = mkdtempSync(join(tmpdir(), "hymnix-mcp-probe-"));
const config = join(dir, "mcp.json");
writeFileSync(config, JSON.stringify({
  mcpServers: { echo: { command: process.execPath, args: [join(process.cwd(), "tests", "fixtures", "mcp-echo-server.mjs")] } },
}), "utf8");

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

let connected = { servers: 0, tools: 0, errors: [] };
try {
  connected = await connectMcp(config);
  check("the server connected", connected.servers === 1, JSON.stringify(connected.errors));
  check("both tools were registered", connected.tools === 2, String(connected.tools));

  const names = listToolDefs().map((tool) => tool.name);
  check("the tools are named after the server", names.includes("mcp__echo__echo") && names.includes("mcp__echo__fail"), names.filter((name) => name.startsWith("mcp__")).join(","));

  const echoed = await callLocalTool("mcp__echo__echo", { text: "hello from the model" });
  check("a call round-trips", echoed.ok && echoed.result && echoed.result.text === "hello from the model", JSON.stringify(echoed));

  const failed = await callLocalTool("mcp__echo__fail", {});
  check("a server-side error is reported, not thrown", failed.ok && failed.result && failed.result.ok === false && failed.result.error === "boom", JSON.stringify(failed));
} finally {
  closeMcpConnections();
}

const after = await callLocalTool("mcp__echo__echo", { text: "x" });
check("after close the tool fails cleanly", after.ok === false && /not running|exited|closed/.test(String(after.error)), String(after.error));

rmSync(dir, { recursive: true, force: true });

console.log("MCPPROBE " + JSON.stringify({
  ok: problems.length === 0,
  problems,
  servers: connected.servers,
  tools: connected.tools,
  errors: connected.errors,
  after: String(after.error || "").slice(0, 60),
}));
process.exit(problems.length ? 1 : 0);
