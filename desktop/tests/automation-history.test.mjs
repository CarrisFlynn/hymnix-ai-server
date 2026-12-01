import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AutomationCenter } from "../src/main/automation.ts";
import { AUTOMATION_WAIT_MS, automationRunDecision, automationRunLabel, recentRuns } from "../src/renderer/lib/automation-run.js";

function store(clock = Date.now) {
  const dir = mkdtempSync(join(tmpdir(), "hx-auto-runs-"));
  const file = join(dir, "automation.json");
  return { file, hub: new AutomationCenter(file, () => true, () => {}, clock) };
}

function seeded(clock = Date.now) {
  const { file, hub } = store(clock);
  const created = hub.create({ title: "nightly", prompt: "review the diff", rule: { kind: "daily", time: "09:00" } });
  assert.equal(created.ok, true);
  return { file, hub, id: created.task.id };
}

test("a fire with a model is recorded as sent, with the model name", () => {
  const decision = automationRunDecision({ hasModel: true, model: "qwen3:8b", waitedMs: 50 });
  assert.deepEqual(decision, { report: "sent", detail: "qwen3:8b" });
});

test("a fire keeps waiting before the budget is spent", () => {
  assert.equal(automationRunDecision({ hasModel: false, waitedMs: 5_000 }), null);
  assert.equal(automationRunDecision({ hasModel: false, waitedMs: AUTOMATION_WAIT_MS - 1 }), null);
});

test("a fire with no model when the budget is spent is recorded as blocked", () => {
  assert.deepEqual(automationRunDecision({ hasModel: false, waitedMs: AUTOMATION_WAIT_MS }), { report: "blocked", detail: "" });
  assert.deepEqual(automationRunDecision({ hasModel: false, waitedMs: 99_999, waitMs: 1_000 }), { report: "blocked", detail: "" });
});

test("a send that threw is recorded as failed even when a model was present", () => {
  const decision = automationRunDecision({ hasModel: true, model: "qwen3:8b", error: new Error("socket hang up") });
  assert.equal(decision.report, "failed");
  assert.equal(decision.detail, "socket hang up");
});

test("labels and the compact list read newest first", () => {
  assert.equal(automationRunLabel("sent"), "Sent");
  assert.equal(automationRunLabel("blocked"), "No model");
  assert.equal(automationRunLabel("failed"), "Failed");
  assert.equal(automationRunLabel("nonsense"), "");
  const runs = [{ at: 1, status: "sent" }, { at: 2, status: "blocked" }, { at: 3, status: "sent" }];
  assert.deepEqual(recentRuns(runs, 2).map((run) => run.at), [3, 2]);
  assert.deepEqual(recentRuns(null), []);
});

test("a recorded execution is kept with its task and survives a reload", () => {
  let now = 1_700_000_000_000;
  const { file, hub, id } = seeded(() => now);
  const recorded = hub.recordRun(id, "sent", "qwen3:8b");
  assert.equal(recorded.ok, true);
  assert.equal(recorded.task.runs.length, 1);
  assert.deepEqual(recorded.task.runs[0], { at: 1_700_000_000_000, status: "sent", detail: "qwen3:8b" });

  now += 60_000;
  hub.recordRun(id, "blocked", "");
  const reloaded = new AutomationCenter(file, () => true, () => {}, () => now);
  reloaded.load();
  const back = reloaded.list()[0];
  assert.deepEqual(back.runs.map((run) => run.status), ["sent", "blocked"]);
  assert.equal(back.runs[1].at, 1_700_000_060_000);
  assert.equal(JSON.parse(readFileSync(file, "utf8"))[0].runs.length, 2, "written to disk, not just memory");
});

test("history is capped so one task cannot grow without end", () => {
  const { hub, id } = seeded();
  for (let index = 0; index < 20; index += 1) hub.recordRun(id, "sent", "model-" + index);
  const runs = hub.list()[0].runs;
  assert.equal(runs.length, 20, "twenty receipts fit inside the 200 cap");
  assert.equal(runs[19].detail, "model-19", "the newest execution is the one kept");
});

test("an unknown task or status is refused instead of writing a half row", () => {
  const { hub, id } = seeded();
  assert.deepEqual(hub.recordRun("nope", "sent", ""), { ok: false, error: "not_found" });
  assert.deepEqual(hub.recordRun(id, "maybe", ""), { ok: false, error: "invalid_status" });
  assert.equal(hub.list()[0].runs.length, 0);
});

test("rows that no longer parse are dropped on load, not guessed at", () => {
  const { file, hub, id } = seeded();
  hub.recordRun(id, "sent", "qwen3:8b");
  const rows = JSON.parse(readFileSync(file, "utf8"));
  rows[0].runs.push({ at: "yesterday", status: "sometimes" }, null, { at: 1_700_000_000_500, status: "failed", detail: "boom" });
  writeFileSync(file, JSON.stringify(rows), "utf8");
  const reloaded = new AutomationCenter(file, () => true, () => {}, () => 1_700_000_001_000);
  reloaded.load();
  assert.deepEqual(reloaded.list()[0].runs.map((run) => run.status), ["sent", "failed"]);
});
