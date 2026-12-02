import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, listToolDefs } from "../src/main/agent-tools.ts";
import { closeMcpConnections, connectMcp, mcpToolName, parseMcpConfig } from "../src/main/mcp.ts";

/**
 * MCP over stdio: config file in, tools out.
 *
 * DSH and Codex both reach external tool servers this way; Orbit had only its built-in
 * tools. The fixture server speaks initialize / tools/list / tools/call, so these
 * tests exercise the real spawn, the real JSON-RPC framing and the real registration.
 */

const fixture = join(process.cwd(), "tests", "fixtures", "mcp-echo-server.mjs");

function configFile(servers) {
  const dir = mkdtempSync(join(tmpdir(), "hx-mcp-"));
  const file = join(dir, "mcp.json");
  writeFileSync(file, JSON.stringify({ mcpServers: servers }), "utf8");
  return file;
}

test("the config file is read in the shape Claude Desktop and Codex use", () => {
  const parsed = parseMcpConfig(JSON.stringify({
    mcpServers: {
      files: { command: "node", args: ["server.mjs", "--root", "."], env: { TOKEN: "x" } },
      broken: { args: [] },
      alsoBroken: "nope",
    },
  }));
  assert.deepEqual(parsed.servers, [{ id: "files", command: "node", args: ["server.mjs", "--root", "."], env: { TOKEN: "x" } }]);
  assert.equal(parsed.errors.length, 2);
});

test("a servers table and invalid JSON are handled without throwing", () => {
  assert.deepEqual(parseMcpConfig('{"servers":{"a":{"command":"node"}}}').servers, [{ id: "a", command: "node", args: [] }]);
  const bad = parseMcpConfig("{ not json");
  assert.equal(bad.servers.length, 0);
  assert.match(bad.errors[0], /not valid JSON/);
});

test("a tool name says which server it came from and stays schema-legal", () => {
  assert.equal(mcpToolName("Files", "read_file"), "mcp__files__read_file");
  assert.equal(mcpToolName("my server", "a.b/c"), "mcp__my-server__a-b-c");
  assert.ok(mcpToolName("s", "x".repeat(200)).length <= 64);
});

test("a real server's tools are registered and can be called", async () => {
  const file = configFile({ echo: { command: process.execPath, args: [fixture] } });
  try {
    const connected = await connectMcp(file);
    assert.deepEqual(connected.errors, []);
    assert.equal(connected.servers, 1);
    assert.equal(connected.tools, 5);
    const names = listToolDefs().map((tool) => tool.name);
    assert.ok(names.includes("mcp__echo__echo"), names.join(","));
    assert.ok(names.includes("mcp__echo__fail"));

    const echoed = await callLocalTool("mcp__echo__echo", { text: "hello" });
    assert.equal(echoed.ok, true, echoed.error);
    assert.deepEqual(echoed.result, { ok: true, text: "hello" });

    const failed = await callLocalTool("mcp__echo__fail", {});
    assert.equal(failed.ok, true, "the call itself succeeded");
    assert.deepEqual(failed.result, { ok: false, error: "boom" }, "and the server's error is reported, not thrown");

    // A server is free to answer with a megabyte; the answer keeps the head and the
    // whole text goes to a log the model can page, like web.fetch and shell.run.
    const big = await callLocalTool("mcp__echo__big", {});
    assert.equal(big.ok, true, big.error);
    assert.equal(big.result.truncated, true);
    assert.equal(big.result.chars, 100 * 1024);
    assert.ok(big.result.text.length < 40 * 1024, "the inline text is bounded: " + big.result.text.length);
    assert.match(String(big.result.text), /truncated: the result was 102400 characters/);
    assert.ok(big.result.log_path, "the rest is stored");
    const spilled = await callLocalTool("fs.read", { path: big.result.log_path });
    assert.equal(spilled.ok, true, spilled.error);
    assert.match(spilled.result.text, /chars: 102400/);
    assert.ok(spilled.result.text.includes("A".repeat(1000)), "the log holds the real text");
  } finally {
    closeMcpConnections();
  }
});

test("a server that cannot start is reported and the others still connect", async () => {
  const file = configFile({
    ghost: { command: join(tmpdir(), "definitely-not-a-real-binary-xyz") },
    echo: { command: process.execPath, args: [fixture] },
  });
  try {
    const connected = await connectMcp(file);
    assert.equal(connected.servers, 1);
    assert.equal(connected.tools, 5);
    assert.equal(connected.errors.length, 1);
    assert.match(connected.errors[0], /ghost/);
  } finally {
    closeMcpConnections();
  }
});

test("after close, a call fails cleanly instead of hanging", async () => {
  const file = configFile({ echo: { command: process.execPath, args: [fixture] } });
  const connected = await connectMcp(file);
  assert.equal(connected.tools, 5);
  closeMcpConnections();
  const after = await callLocalTool("mcp__echo__echo", { text: "x" });
  assert.equal(after.ok, false);
  assert.match(String(after.error), /not running|exited|closed/);
});

test("a missing config file is simply no servers", async () => {
  const connected = await connectMcp(join(tmpdir(), "hx-mcp-does-not-exist.json"));
  assert.deepEqual(connected, { servers: 0, tools: 0, errors: [] });
});
