import { test } from "node:test";
import assert from "node:assert/strict";
import { compactConversation } from "../src/renderer/lib/compaction.js";

function recentFiller(count = 6) {
  const rows = [];
  for (let index = 0; index < count; index += 1) {
    rows.push({ role: index % 2 ? "assistant" : "user", content: "近期" + index + "：" + "填".repeat(220) });
  }
  return rows;
}

function fold(messages, options = {}) {
  const result = compactConversation(messages, { budget: 100, keepRecent: 6, ...options });
  assert.ok(result.folded > 0, "fixture must fold");
  return result.messages[0];
}

test("summary keeps each segment's last conclusion and tool title/detail evidence", () => {
  const card = fold([
    { role: "user", content: "请求甲：修复登录刷新。" },
    {
      role: "assistant",
      content: "先读取认证文件。",
      evidence: [{ kind: "tool", title: "fs.read", detail: "src/auth.ts" }],
    },
    {
      role: "assistant",
      content: "结论一：登录刷新已修复，认证测试通过。",
      toolActivity: [{ title: "shell.run", detail: "node --test auth.test.mjs" }],
    },
    { role: "user", content: "请求乙：补充回归测试。" },
    {
      role: "assistant",
      content: "结论二：已新增 refresh 过期用例。",
      activity: [
        { kind: "plan", title: "只应跳过", detail: "非工具活动" },
        { kind: "tool", title: "fs.edit", detail: "tests/auth.test.mjs", status: "ok" },
      ],
    },
    ...recentFiller(),
  ]);

  assert.match(card.content, /请求甲/);
  assert.match(card.content, /请求乙/);
  assert.match(card.content, /结论一：登录刷新已修复，认证测试通过。/);
  assert.match(card.content, /结论二：已新增 refresh 过期用例。/);
  assert.ok(!card.content.includes("先读取认证文件。"), "only the last assistant conclusion of a segment is kept");
  assert.ok(card.content.includes("fs.read") && card.content.includes("src/auth.ts"));
  assert.ok(card.content.includes("shell.run") && card.content.includes("node --test auth.test.mjs"));
  assert.ok(card.content.includes("fs.edit") && card.content.includes("tests/auth.test.mjs"));
  assert.ok(!card.content.includes("只应跳过") && !card.content.includes("非工具活动"), "plan evidence is not tool activity");
  assert.ok(Array.isArray(card.foldedConclusions) && card.foldedConclusions.includes("结论一：登录刷新已修复，认证测试通过。"));
  assert.ok(Array.isArray(card.foldedEvidence) && card.foldedEvidence.some((row) => row.title === "fs.read"));
});

test("options.evidence contributes filtered tool activity and preserves selected alias", () => {
  const card = fold([
    { role: "user", content: "运行全部测试。" },
    { role: "assistant", content: "结论：测试命令已执行。" },
    ...recentFiller(),
  ], {
    evidence: [
      { kind: "tool", title: "shell.run", detail: "npm test", status: "ok" },
      { kind: "plan", title: "计划步骤", detail: "不需要进摘要" },
      { kind: "approval", title: "审批记录", detail: "不需要进摘要" },
      { kind: "tool", title: "test.run", detail: "integration", status: "error" },
    ],
  });
  assert.ok(card.content.includes("shell.run") && card.content.includes("npm test"));
  assert.ok(card.content.includes("test.run") && card.content.includes("integration"));
  assert.ok(card.content.includes("[error]"));
  assert.ok(!card.content.includes("计划步骤") && !card.content.includes("审批记录"));
});

test("long conclusions and tool evidence are truncated and capped without overflowing the card", () => {
  const evidence = Array.from({ length: 20 }, (_, index) => ({
    kind: "tool",
    title: "tool-" + index + "-" + "题".repeat(120),
    detail: "detail-" + index + "-" + "细".repeat(400),
  }));
  const card = fold([
    { role: "user", content: "很长的任务请求" },
    { role: "assistant", content: "长结论开头" + "甲".repeat(3000), evidence },
    ...recentFiller(),
  ]);

  assert.ok(card.content.length <= 2200, "card length: " + card.content.length);
  assert.ok(card.content.includes("长结论开头"));
  assert.ok(card.content.includes("…"));
  assert.ok(!card.content.includes("甲".repeat(500)), "the long conclusion is cut instead of copied whole");
  assert.ok(card.content.includes("tool-0-"));
  assert.ok(card.content.includes("tool-19-"));
  assert.ok(!card.content.includes("tool-10-"), "middle tool calls are omitted when capped");
  assert.ok(card.content.includes("14 more tool activities omitted"));
  const toolLines = card.content.split("\n").filter((line) => line.startsWith("- tool-"));
  assert.ok(toolLines.length <= 6, "tool evidence lines: " + toolLines.length);
  for (const row of card.foldedEvidence) {
    assert.ok(row.title.length <= 48, "title length: " + row.title.length);
    assert.ok(row.detail.length <= 100, "detail length: " + row.detail.length);
  }
});

test("bounded many-segment summary keeps the original request cap and marks omissions", () => {
  const rows = [];
  for (let index = 0; index < 14; index += 1) {
    rows.push({ role: "user", content: "请求-" + index + "-" + "需".repeat(40) });
    rows.push({
      role: "assistant",
      content: "结论-" + index + "-" + "答".repeat(160),
      evidence: [{ kind: "tool", title: "tool-" + index, detail: "detail-" + index }],
    });
  }
  const card = fold(rows.concat(recentFiller()));

  assert.ok(card.content.length <= 2200, "card length: " + card.content.length);
  for (const index of [0, 3, 11, 12, 13]) {
    assert.ok(card.content.includes("请求-" + index + "-"), "visible request " + index);
  }
  for (const index of [5, 8]) {
    assert.ok(!card.content.includes("请求-" + index + "-"), "middle request " + index + " stays folded away");
  }
  assert.ok(card.content.includes("7 more requests were folded"));
  const requestLines = card.content.split("\n").filter((line) => /^\d+\. 请求-/.test(line));
  assert.equal(requestLines.length, 7, "first four plus last three requests remain listed");
  assert.ok(card.content.includes("14 earlier assistant replies were dropped"));
  assert.ok(card.content.includes("结论-0-"));
  assert.ok(card.content.includes("结论-13-"));
  assert.ok(!card.content.includes("结论-6-"));
  assert.ok(card.content.includes("more conclusions omitted"));
  assert.ok(card.content.includes("tool-0") && card.content.includes("tool-13"));
  assert.ok(!card.content.includes("tool-6"));
});

test("custom formatter receives new info and still gets conclusions/evidence appended when omitted", () => {
  let seen = null;
  const rows = [
    { role: "user", content: "自定义格式请求甲" },
    {
      role: "assistant",
      content: "自定义格式结论甲",
      evidence: [{ kind: "tool", title: "fs.read", detail: "src/app.js" }],
    },
    ...recentFiller(),
  ];
  const result = compactConversation(rows, {
    budget: 100,
    keepRecent: 6,
    format: (info) => {
      seen = info;
      return "CUSTOM|" + info.requests.join("|") + "|kept=" + info.keptRecent;
    },
  });
  const content = result.messages[0].content;
  assert.ok(content.startsWith("CUSTOM|"));
  assert.ok(content.includes("自定义格式请求甲"));
  assert.ok(content.includes("自定义格式结论甲"), "custom formatter output keeps its prefix and gains the conclusion");
  assert.ok(content.includes("fs.read") && content.includes("src/app.js"));
  assert.equal(seen.requests.length, 1);
  assert.equal(seen.assistants, 1);
  assert.equal(seen.keptRecent, 6);
  assert.deepEqual(seen.conclusions, ["自定义格式结论甲"]);
  assert.equal(seen.evidence.length, 1);
});

test("a second fold carries earlier conclusions and tool evidence forward", () => {
  const first = compactConversation([
    { role: "user", content: "旧请求" },
    { role: "assistant", content: "旧结论：建立基线。", evidence: [{ kind: "tool", title: "old.tool", detail: "old.detail" }] },
    ...recentFiller(),
  ], { budget: 100, keepRecent: 6 });
  assert.ok(first.folded > 0);
  const grown = first.messages.concat([
    { role: "user", content: "新请求" },
    { role: "assistant", content: "新结论：完成修复。", evidence: [{ kind: "tool", title: "new.tool", detail: "new.detail" }] },
    ...recentFiller(),
  ]);
  const second = compactConversation(grown, { budget: 100, keepRecent: 6 });
  assert.ok(second.folded > first.folded);
  const card = second.messages[0];
  assert.ok(card.content.includes("old.tool") && card.content.includes("old.detail"));
  assert.ok(card.content.includes("new.tool") && card.content.includes("new.detail"));
  assert.ok(card.content.includes("旧结论：建立基线。"));
  assert.ok(card.content.length <= 2200);
});
