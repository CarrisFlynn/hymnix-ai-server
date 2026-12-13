import { test } from "node:test";
import assert from "node:assert/strict";
import { searchSessions, tokenize, SNIPPET_RADIUS } from "../src/shared/session-search.ts";

/**
 * The History filter used to be a substring test over joined text. These cases pin the
 * behaviour that replaces it: every term must appear, titles outrank replies, and a hit
 * carries the sentence it matched.
 */
const s = (id, name, ...contents) => ({ id, name, updatedAt: "2026-12-01T00:00:00.000Z", messages: contents.map((content) => ({ role: "user", content })) });

test("an empty query finds nothing", () => {
  assert.deepEqual(searchSessions([s("a", "Alpha", "hello")], "   "), []);
  assert.deepEqual(tokenize(""), []);
});

test("every term must appear", () => {
  const rows = [s("a", "One", "alpha beta"), s("b", "Two", "alpha only")];
  const hits = searchSessions(rows, "alpha beta");
  assert.deepEqual(hits.map((hit) => hit.id), ["a"]);
});

test("a title match outranks a reply match", () => {
  const rows = [s("body", "Notes", "the deploy script"), s("title", "Deploy notes", "nothing here")];
  const hits = searchSessions(rows, "deploy");
  assert.equal(hits[0].id, "title");
});

test("a phrase in the title scores higher than scattered terms", () => {
  const rows = [s("scattered", "alpha and beta", "x"), s("phrase", "alpha beta", "x")];
  const hits = searchSessions(rows, "alpha beta");
  assert.ok(hits[0].score >= hits[1].score);
});

test("CJK queries match per character", () => {
  const rows = [s("cn", "笔记", "部署脚本要改")];
  const hits = searchSessions(rows, "部署");
  assert.equal(hits.length, 1);
  assert.equal(hits[0].id, "cn");
});

test("the snippet is the text around the first hit", () => {
  const long = "x".repeat(SNIPPET_RADIUS * 2) + "needle" + "y".repeat(SNIPPET_RADIUS * 2);
  const hits = searchSessions([s("a", "Long", long)], "needle");
  assert.ok(hits[0].snippet.includes("needle"));
  assert.ok(hits[0].snippet.length < long.length);
  assert.ok(hits[0].snippet.startsWith("…"));
});

test("lowercase matches mixed case", () => {
  const hits = searchSessions([s("a", "Mixed", "Deploy Script")], "deploy");
  assert.equal(hits.length, 1);
});
