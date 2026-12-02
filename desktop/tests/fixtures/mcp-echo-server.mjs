#!/usr/bin/env node
/**
 * A tiny MCP server over stdio, for tests and the audit probe.
 *
 * Speaks just enough of the protocol to be a real peer: initialize, tools/list and
 * tools/call, with one tool that echoes its argument and one that reports a failure.
 */
import { createInterface } from "node:readline";

const send = (message) => process.stdout.write(JSON.stringify(message) + "\n");

const TOOLS = [
  {
    name: "echo",
    description: "Echo the text argument back.",
    inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
  },
  {
    name: "fail",
    description: "Always report an error.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "big",
    description: "Return more text than one answer should carry.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "die",
    description: "Answer, then exit, so a caller can see a server that stopped.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "hang",
    description: "Answer, then stop replying to anything, so a caller can see a wedged server.",
    inputSchema: { type: "object", properties: {} },
  },
];

/** Set by the hang tool: the process stays alive and stops answering. */
let wedged = false;

createInterface({ input: process.stdin }).on("line", (line) => {
  let message;
  try { message = JSON.parse(line); } catch { return; }
  if (!message || typeof message.method !== "string") return;
  // A wedged server: the pipe is open, the process runs, nothing is answered.
  if (wedged) return;

  if (message.method === "initialize") {
    send({ jsonrpc: "2.0", id: message.id, result: { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "echo-fixture", version: "0.0.1" } } });
    return;
  }
  if (message.method === "notifications/initialized") return;
  if (message.method === "tools/list") {
    send({ jsonrpc: "2.0", id: message.id, result: { tools: TOOLS } });
    return;
  }
  if (message.method === "tools/call") {
    const name = message.params && message.params.name;
    const args = (message.params && message.params.arguments) || {};
    if (name === "echo") {
      send({ jsonrpc: "2.0", id: message.id, result: { content: [{ type: "text", text: String(args.text ?? "") }] } });
      return;
    }
    if (name === "fail") {
      send({ jsonrpc: "2.0", id: message.id, result: { content: [{ type: "text", text: "boom" }], isError: true } });
      return;
    }
    if (name === "big") {
      send({ jsonrpc: "2.0", id: message.id, result: { content: [{ type: "text", text: "A".repeat(100 * 1024) }] } });
      return;
    }
    if (name === "hang") {
      send({ jsonrpc: "2.0", id: message.id, result: { content: [{ type: "text", text: "hanging" }] } });
      wedged = true;
      return;
    }
    if (name === "die") {
      send({ jsonrpc: "2.0", id: message.id, result: { content: [{ type: "text", text: "dying" }] } });
      setTimeout(() => process.exit(0), 150);
      return;
    }
    send({ jsonrpc: "2.0", id: message.id, error: { code: -32601, message: "no such tool: " + String(name) } });
    return;
  }
  send({ jsonrpc: "2.0", id: message.id, error: { code: -32601, message: "no such method: " + message.method } });
});
