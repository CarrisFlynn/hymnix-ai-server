import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureToolOutputDir } from "../src/main/agent-tools.ts";
import { buildFetchAnswer } from "../src/main/agent-shell.ts";

// A fetched page larger than the inline budget used to arrive cut with truncated: false,
// because the flag compared the body against the same limit the reader had stopped at.
// The rest of the page was simply gone. It now comes back in a tool log that fs.read can
// open, the way a long command's output does.

const logs = join(tmpdir(), "hymnix-fetch-logs-" + process.pid);
configureToolOutputDir(logs);

const page = (bytes) => Buffer.from("START-OF-PAGE\n" + "x".repeat(bytes) + "\nEND-OF-PAGE\n", "utf8");

test("a small body is inline and leaves no file", () => {
  const answer = buildFetchAnswer({ url: "https://example.com/a", status: 200, body: Buffer.from("hello"), capped: false });
  assert.equal(answer.text, "hello");
  assert.equal(answer.truncated, false);
  assert.equal(answer.bytes, 5);
  assert.equal(answer.log_path, undefined);
});

test("a big page keeps its beginning inline and its whole text on disk", async () => {
  const body = page(600 * 1024);
  const answer = buildFetchAnswer({ url: "https://example.com/big", status: 200, body, capped: false });
  assert.equal(answer.truncated, true);
  assert.equal(answer.bytes, body.length);
  assert.ok(String(answer.text).length <= 256 * 1024, "the inline part stays inside the budget");
  assert.ok(String(answer.text).startsWith("START-OF-PAGE"));
  assert.match(String(answer.notice), /first 256 KB are inline/);
  assert.ok(answer.log_path && existsSync(answer.log_path), "the log the answer points at exists");
  const log = readFileSync(answer.log_path, "utf8");
  assert.ok(log.includes("$ GET https://example.com/big"));
  assert.ok(log.includes("bytes: " + body.length));
  assert.ok(log.includes("END-OF-PAGE"), "the log keeps the part the answer dropped");
  // The log opens the way any other big file does: the header first, then the body.
  const read = await callLocalTool("fs.read", { path: answer.log_path, start: 1, lines: 8 });
  assert.equal(read.ok, true);
  assert.ok(String(read.result.text).includes("$ GET https://example.com/big"));
  const bodyStart = await callLocalTool("fs.read", { path: answer.log_path, start: 6, lines: 1 });
  assert.equal(bodyStart.ok, true);
  assert.ok(String(bodyStart.result.text).includes("START-OF-PAGE"), String(bodyStart.result.text).slice(0, 60));
});

test("a download that hit the hard cap says so in both places", () => {
  const answer = buildFetchAnswer({ url: "https://example.com/huge", status: 200, body: page(1024), capped: true });
  assert.equal(answer.truncated, true);
  assert.equal(answer.capped, true);
  const log = readFileSync(answer.log_path, "utf8");
  assert.match(log, /download capped at 2097152/);
});
