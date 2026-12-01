import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decodeEntities, htmlTitle, htmlToText, looksLikeHtml } from "../src/main/html-text.ts";
import { configureToolOutputDir } from "../src/main/agent-tools.ts";
import { buildFetchAnswer } from "../src/main/agent-shell.ts";

// A fetched docs page is mostly markup: scripts, styles, navigation. Handing that to a
// model spends the answer on tags and buries the text worth reading. DSH's web_fetch
// renders HTML to markdown before returning it (dsh-tool-web); this is the same job done
// without a DOM, and it must not lose content it cannot parse.

const logs = join(tmpdir(), "hymnix-html-logs-" + process.pid);
configureToolOutputDir(logs);

const page = '<!doctype html><html><head><title>Guide &amp; Notes</title><style>.nav{color:red}</style></head>'
  + '<body><nav><a href="/home">Home</a></nav><h1>Getting started</h1>'
  + '<p>Install with <a href="https://example.com/docs">the docs</a> &lt;fast&gt; &nbsp;then run it.</p>'
  + '<ul><li>one</li><li>two</li></ul><script>console.log("not text")</script><!-- hidden --></body></html>';

test("markup becomes the text a reader would see", () => {
  const text = htmlToText(page);
  assert.ok(!text.includes("console.log"), "script bodies are not text");
  assert.ok(!text.includes(".nav"), "style bodies are not text");
  assert.ok(!text.includes("<!--"), "comments are dropped");
  assert.ok(text.includes("# Getting started"), "a heading keeps its level");
  assert.ok(text.includes("Home (/home)"), "a link keeps its target");
  assert.ok(text.includes("the docs (https://example.com/docs)"));
  assert.ok(text.includes("<fast>"), "escaped entities are decoded, not dropped");
  assert.ok(text.includes("then run it."), "nbsp collapses to one space");
  assert.ok(text.includes("- one") && text.includes("- two"), "list items become lines");
  assert.ok(!/<(p|ul|li|h1|body)\b/.test(text), "no block tags survive");
  assert.equal(htmlTitle(page), "Guide & Notes");
});

test("links without a usable target keep the text only", () => {
  const text = htmlToText('<p><a href="#top">top</a> and <a href="javascript:void(0)">no</a></p>');
  assert.equal(text, "top and no");
  assert.equal(decodeEntities("&amp; &#65; &#x42; &unknown;"), "& A B &unknown;", "unknown entities stay as written");
});

test("html is recognised by header, and by its own first bytes when there is none", () => {
  assert.equal(looksLikeHtml("text/html; charset=utf-8", Buffer.from("x")), true);
  assert.equal(looksLikeHtml("application/xhtml+xml", Buffer.from("x")), true);
  assert.equal(looksLikeHtml("text/plain", Buffer.from("<!doctype html>")), false, "a declared type wins");
  assert.equal(looksLikeHtml("", Buffer.from("  <!DOCTYPE html><html>")), true);
  assert.equal(looksLikeHtml("", Buffer.from("plain text")), false);
});

test("the fetch converts html before it spends the inline budget", () => {
  const body = Buffer.from(page, "utf8");
  const answer = buildFetchAnswer({ url: "https://example.com/guide", status: 200, body, capped: false, contentType: "text/html; charset=utf-8" });
  assert.equal(answer.converted, "html");
  assert.equal(answer.title, "Guide & Notes");
  assert.equal(answer.truncated, false, "a page this small needs no log");
  assert.equal(answer.bytes, body.length);
  assert.ok(String(answer.text).includes("# Getting started"));
  assert.ok(!String(answer.text).includes("<script"), "no markup survives into the answer");
});

test("a big page spills the converted text, not the markup", () => {
  const big = "<html><head><title>Big</title></head><body><p>" + "word ".repeat(80_000) + "</p></body></html>";
  const body = Buffer.from(big, "utf8");
  const answer = buildFetchAnswer({ url: "https://example.com/big", status: 200, body, capped: false, contentType: "text/html" });
  assert.equal(answer.truncated, true);
  assert.ok(String(answer.text).length <= 256 * 1024);
  assert.ok(answer.log_path && existsSync(answer.log_path));
  const log = readFileSync(answer.log_path, "utf8");
  assert.match(log, /converted: html -> text \(Big\)/);
  assert.ok(log.includes("word word"), "the log holds words, not tags");
  assert.ok(!log.includes("<p>"), "the log is not the raw page");
  rmSync(logs, { recursive: true, force: true });
});

test("a plain text page passes through untouched", () => {
  const body = Buffer.from("if (a < b) { return; }", "utf8");
  const answer = buildFetchAnswer({ url: "https://example.com/a.js", status: 200, body, capped: false, contentType: "text/plain" });
  assert.equal(answer.text, "if (a < b) { return; }");
  assert.equal(answer.converted, undefined);
});
