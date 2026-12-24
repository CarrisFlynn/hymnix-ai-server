import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sessionToHtml, sessionToJson } from "../src/renderer/lib/session-export.js";
import { safeHtmlExportName, writeSessionHtmlExport, safeJsonExportName, writeSessionJsonExport } from "../src/main/session-export.ts";

test("sessionToHtml escapes content, renders code fences and keeps structure", () => {
  const html = sessionToHtml({
    name: "<b>Chat</b> & Co",
    model: "deepseek-chat",
    createdAt: "2026-12-23T09:00:00Z",
    updatedAt: "2026-12-23T09:05:00Z",
    messages: [
      { role: "user", content: "hello <script>alert(1)</script>", at: "2026-12-23T09:00:00Z" },
      { role: "assistant", content: "```js\nconst x = 1 < 2;\n```\nMore <b>text</b> **bold** `inline` [link](https://example.com/a?b=1&c=2)", error: "boom <now>" },
      { folded: true, foldedCount: 2, content: "folded summary" },
    ],
  }, { now: new Date("2026-12-23T09:30:00Z"), labels: { user: "你", assistant: "Orbit", folded: "已折叠" }, activity: [{ title: "shell.run", detail: "echo <hi>", status: "failed", durationMs: 120 }] });
  assert.ok(html.startsWith("<!doctype html>"));
  assert.ok(html.includes("<title>&lt;b&gt;Chat&lt;/b&gt; &amp; Co</title>"));
  assert.ok(!html.includes("<script>alert(1)</script>"));
  assert.ok(html.includes("hello &lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.ok(html.includes("<pre><code>const x = 1 &lt; 2;"));
  assert.ok(html.includes("More &lt;b&gt;text&lt;/b&gt;"));
  assert.ok(html.includes("<strong>bold</strong>"));
  assert.ok(html.includes("<code>inline</code>"));
  assert.ok(html.includes('<a href="https://example.com/a?b=1&amp;c=2" rel="noopener noreferrer" target="_blank">link</a>'));
  assert.ok(html.includes('class="msg user"'));
  assert.ok(html.includes('class="msg assistant"'));
  assert.ok(html.includes('class="msg folded"'));
  assert.ok(html.includes("已折叠 (2)"));
  assert.ok(html.includes("Error: boom &lt;now&gt;"));
  assert.ok(html.includes("shell.run") && html.includes("120 ms") && html.includes("[failed]"));
});

test("writeSessionHtmlExport writes a safe .html file and rejects empty/oversized documents", () => {
  const dir = mkdtempSync(join(tmpdir(), "hx-html-export-"));
  try {
    const safe = safeHtmlExportName("../a<b>.html", new Date("2026-12-23T00:00:00Z"));
    assert.ok(safe.endsWith("-2026-12-23.html"));
    assert.ok(!safe.includes("/") && !safe.includes("<") && !safe.includes(".."));
    const result = writeSessionHtmlExport(dir, "chat<name>", "<!doctype html><p>ok</p>", new Date("2026-12-23T00:00:00Z"));
    assert.equal(result.ok, true);
    assert.ok(result.path.endsWith("2026-12-23.html"));
    assert.ok(result.path.includes("chat-name"));
    assert.ok(!result.path.includes("<"));
    assert.equal(readFileSync(result.path, "utf8"), "<!doctype html><p>ok</p>");
    assert.deepEqual(writeSessionHtmlExport(dir, "x", "   "), { ok: false, error: "empty_document" });
    assert.equal(writeSessionHtmlExport(dir, "x", "x".repeat(8 * 1024 * 1024 + 1)).error, "too_large");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("sessionToHtml renders heading and blockquote blocks and keeps escaping", () => {
  const content = [
    "## 标题 <script>alert(1)</script> **重点**",
    "### 小标题 <img src=x onerror=alert(1)> `code`",
    "> 第一行 <b>raw</b>",
    "> 第二行 [链接](https://example.com/?a=1&b=2)",
    "",
    "> 另一段引用",
    "",
    "## <svg onload=alert(1)>",
    "```html",
    "<h3>not a heading</h3>",
    "> not a quote",
    "```",
  ].join("\n");
  const html = sessionToHtml({ name: "Blocks", messages: [{ role: "assistant", content }] }, { now: new Date("2026-12-23T09:30:00Z") });

  assert.ok(html.includes("<h3>标题 &lt;script&gt;alert(1)&lt;/script&gt; <strong>重点</strong></h3>"));
  assert.ok(html.includes("<h4>小标题 &lt;img src=x onerror=alert(1)&gt; <code>code</code></h4>"));
  assert.ok(html.includes("<blockquote>第一行 &lt;b&gt;raw&lt;/b&gt;<br>第二行 <a href=\"https://example.com/?a=1&amp;b=2\" rel=\"noopener noreferrer\" target=\"_blank\">链接</a></blockquote>"));
  assert.ok(html.includes("<blockquote>另一段引用</blockquote>"));
  assert.equal((html.match(/<blockquote>/g) || []).length, 2);
  assert.ok(html.includes("<h3>&lt;svg onload=alert(1)&gt;</h3>"));
  assert.ok(html.includes("<pre><code>&lt;h3&gt;not a heading&lt;/h3&gt;\n&gt; not a quote\n</code></pre>"));
  assert.ok(!html.includes("<script>alert(1)</script>"));
  assert.ok(!html.includes("<img src=x onerror=alert(1)>"));
  assert.ok(!html.includes("<svg onload=alert(1)>"));
  assert.ok(!html.includes("<h3>not a heading</h3>"));
});

test("sessionToHtml renders bullet and ordered lists with escaping and keeps fences literal", () => {
  const html = sessionToHtml({ name: "Lists", messages: [{ role: "assistant", content: "- **one** <img src=x onerror=alert(1)>\n- `two`\n1. first\n2. [link](https://example.com/x)\n```md\n- not a list\n1. nor this\n```", at: "2026-12-23T09:00:00Z" }] }, { now: new Date("2026-12-23T09:30:00Z") });
  assert.ok(html.includes("<ul><li><strong>one</strong> &lt;img src=x onerror=alert(1)&gt;</li><li><code>two</code></li></ul>"));
  assert.ok(html.includes("<ol><li>first</li><li><a href=\"https://example.com/x\" rel=\"noopener noreferrer\" target=\"_blank\">link</a></li></ol>"));
  assert.ok(html.includes("<pre><code>- not a list\n1. nor this"));
  assert.ok(!html.includes("<img src=x"));
});

test("sessionToHtml renders italic, strikethrough and horizontal rules and keeps fences literal", () => {
  const html = sessionToHtml({ name: "Inline", messages: [{ role: "assistant", content: "*italic* and ~~strike~~ plus <b>raw</b> **bold**\n---\n```md\n*not italic* and ~~not del~~\n---\n```", at: "2026-12-23T09:00:00Z" }] }, { now: new Date("2026-12-23T09:30:00Z") });
  assert.ok(html.includes("<em>italic</em>"));
  assert.ok(html.includes("<del>strike</del>"));
  assert.ok(html.includes("&lt;b&gt;raw&lt;/b&gt; <strong>bold</strong>"));
  assert.ok(html.includes("<hr>"));
  assert.ok(html.includes("<pre><code>*not italic* and ~~not del~~\n---"));
  assert.ok(!html.includes("<b>raw</b>"));
});

test("sessionToHtml renders task list checkboxes with escaping and keeps fences literal", () => {
  const html = sessionToHtml({ name: "Tasks", messages: [{ role: "assistant", content: "- [ ] open **bold**\n- [x] done & <raw>\n- plain\n\n```md\n- [ ] literal\n```", at: "2026-12-23T09:00:00Z" }] }, { now: new Date("2026-12-23T09:30:00Z") });
  assert.ok(html.includes('<li class="task"><input type="checkbox" disabled> open <strong>bold</strong></li>'));
  assert.ok(html.includes('<li class="task"><input type="checkbox" disabled checked> done &amp; &lt;raw&gt;</li>'));
  assert.ok(html.includes("<li>plain</li>"));
  assert.ok(html.includes("<pre><code>- [ ] literal\n</code></pre>"));
});

test("sessionToJson serializes a versioned conversation with folded metadata and activity", () => {
  const json = sessionToJson({
    name: "JSON Chat",
    model: "deepseek-chat",
    createdAt: "2026-12-23T09:00:00Z",
    updatedAt: "2026-12-23T09:10:00Z",
    messages: [
      { role: "user", content: "hello", at: "2026-12-23T09:00:01Z" },
      { role: "assistant", content: "summary", at: "2026-12-23T09:02:00Z", folded: true, foldedCount: 4.9, error: "partial" },
      null,
    ],
  }, { now: new Date("2026-12-23T09:30:00Z"), activity: [{ title: "Run tests", detail: "pnpm check", status: "ok", durationMs: 12.9 }, { title: "Search" }] });
  const parsed = JSON.parse(json);
  assert.equal(parsed.format, "hymnix-session");
  assert.equal(parsed.version, 1);
  assert.equal(parsed.exportedAt, "2026-12-23T09:30:00.000Z");
  assert.equal(parsed.name, "JSON Chat");
  assert.equal(parsed.model, "deepseek-chat");
  assert.equal(parsed.createdAt, "2026-12-23T09:00:00Z");
  assert.equal(parsed.updatedAt, "2026-12-23T09:10:00Z");
  assert.deepEqual(parsed.messages[0], { role: "user", content: "hello", at: "2026-12-23T09:00:01Z" });
  assert.equal(parsed.messages[1].folded, true);
  assert.equal(parsed.messages[1].foldedCount, 4);
  assert.equal(parsed.messages[1].error, "partial");
  assert.deepEqual(parsed.messages[2], { role: "", content: "" });
  assert.deepEqual(parsed.activity[0], { title: "Run tests", status: "ok", detail: "pnpm check", durationMs: 12 });
  assert.deepEqual(parsed.activity[1], { title: "Search", status: "" });
  assert.deepEqual(JSON.parse(sessionToJson(null)).messages, []);
});

test("writeSessionJsonExport writes a safe .json file and rejects invalid, empty or oversized documents", () => {
  const dir = mkdtempSync(join(tmpdir(), "hymnix-json-export-"));
  try {
    assert.equal(safeJsonExportName("chat<name>/x.json", new Date("2026-12-23T00:00:00Z")), "chat-name--x-2026-12-23.json");
    assert.ok(!safeJsonExportName("../x", new Date("2026-12-23T00:00:00Z")).includes("/"));
    const result = writeSessionJsonExport(dir, "chat name", JSON.stringify({ ok: true }), new Date("2026-12-23T00:00:00Z"));
    assert.equal(result.ok, true);
    assert.match(result.path, /chat name-2026-12-23\.json$/);
    assert.deepEqual(JSON.parse(readFileSync(result.path, "utf8")), { ok: true });
    assert.equal(writeSessionJsonExport(dir, "x", "not json").error, "invalid_json");
    assert.deepEqual(writeSessionJsonExport(dir, "x", "   "), { ok: false, error: "empty_document" });
    assert.equal(writeSessionJsonExport(dir, "x", JSON.stringify({ big: "x".repeat(8 * 1024 * 1024) })).error, "too_large");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
