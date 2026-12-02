import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, listToolDefs } from "../src/main/agent-tools.ts";
import { closeMcpConnections, connectMcp, reloadMcp } from "../src/main/mcp.ts";

/**
 * mcp.json is live.
 *
 * Adding a server used to mean restarting the app — a poor answer for a file the user
 * just edited. A reload closes the running servers, drops the tools they registered and
 * connects again, so a removed server's names cannot be called by accident.
 */

const fixture = join(process.cwd(), "tests", "fixtures", "mcp-echo-server.mjs");

function configFile(servers) {
  const dir = mkdtempSync(join(tmpdir(), "hx-mcp-reload-"));
  const file = join(dir, "mcp.json");
  writeFileSync(file, JSON.stringify({ mcpServers: servers }), "utf8");
  return file;
}

const names = () => listToolDefs().map((tool) => tool.name).filter((name) => name.startsWith("mcp__")).sort();

test("a reload picks up a server added on disk", async () => {
  const file = configFile({ first: { command: process.execPath, args: [fixture] } });
  try {
    const before = await connectMcp(file);
    assert.equal(before.tools, 5);
    assert.deepEqual(names(), ["mcp__first__big", "mcp__first__die", "mcp__first__echo", "mcp__first__fail", "mcp__first__hang"]);

    writeFileSync(file, JSON.stringify({ mcpServers: {
      first: { command: process.execPath, args: [fixture] },
      second: { command: process.execPath, args: [fixture] },
    } }), "utf8");
    const after = await reloadMcp();
    assert.equal(after.servers, 2);
    assert.equal(after.tools, 10);
    assert.deepEqual(names(), ["mcp__first__big", "mcp__first__die", "mcp__first__echo", "mcp__first__fail", "mcp__first__hang", "mcp__second__big", "mcp__second__die", "mcp__second__echo", "mcp__second__fail", "mcp__second__hang"]);
  } finally {
    closeMcpConnections();
  }
});

test("removing a server removes its tools, and the old name is not callable", async () => {
  const file = configFile({ first: { command: process.execPath, args: [fixture] } });
  try {
    await connectMcp(file);
    writeFileSync(file, JSON.stringify({ mcpServers: {} }), "utf8");
    const after = await reloadMcp();
    assert.equal(after.tools, 0);
    assert.deepEqual(names(), []);
    const call = await callLocalTool("mcp__first__echo", { text: "x" });
    assert.equal(call.ok, false);
    assert.equal(call.error, "tool_not_found");
  } finally {
    closeMcpConnections();
  }
});

test("the model-facing mcp.reload returns the live counts", async () => {
  const file = configFile({ first: { command: process.execPath, args: [fixture] } });
  try {
    await connectMcp(file);
    const reloaded = await callLocalTool("mcp.reload", {});
    assert.equal(reloaded.ok, true, reloaded.error);
    assert.equal(reloaded.result.tools, 5);
    assert.deepEqual(reloaded.result.errors, []);
  } finally {
    closeMcpConnections();
  }
});

test("a broken config on reload reports the problem and leaves no MCP tools", async () => {
  const file = configFile({ first: { command: process.execPath, args: [fixture] } });
  try {
    await connectMcp(file);
    writeFileSync(file, "{ not json", "utf8");
    const after = await reloadMcp();
    assert.equal(after.tools, 0);
    assert.equal(after.errors.length, 1);
    assert.deepEqual(names(), []);
  } finally {
    closeMcpConnections();
  }
});
