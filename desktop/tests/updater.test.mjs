import { test } from "node:test";
import assert from "node:assert/strict";
import { UpdateMachine, nextCheckDelay } from "../src/shared/update-machine.ts";

/**
 * The update flow is a state machine because the failures are what hurt: a download
 * that never reports, an install that does nothing, a portable build that offers a
 * button it cannot honour. Each transition is asserted rather than smoke-tested.
 */
const quiet = () => undefined;

test("a portable build says so instead of offering an update", () => {
  const machine = new UpdateMachine("1.5.6", false, quiet);
  assert.equal(machine.get().phase, "disabled");
  assert.equal(machine.checkStarted().phase, "disabled");
});

test("check, find, download, install", () => {
  const seen = [];
  const machine = new UpdateMachine("1.5.5", true, (state) => seen.push(state.phase));
  assert.equal(machine.checkStarted().phase, "checking");
  assert.equal(machine.checkFound("1.5.6").phase, "available");
  assert.equal(machine.get().version, "1.5.6");
  assert.equal(machine.downloadStarted().phase, "downloading");
  assert.equal(machine.progress(42).percent, 42);
  assert.equal(machine.downloaded("1.5.6").phase, "ready");
  assert.equal(machine.installing().phase, "installing");
  assert.deepEqual(seen, ["checking", "available", "downloading", "downloading", "ready", "installing"]);
});

test("a check that finds nothing returns to idle and says so", () => {
  const machine = new UpdateMachine("1.5.6", true, quiet);
  machine.checkStarted();
  const state = machine.checkFinished();
  assert.equal(state.phase, "idle");
  assert.equal(state.upToDate, true);
});

test("failures name the operation, so the message can too", () => {
  const machine = new UpdateMachine("1.5.5", true, quiet);
  machine.checkStarted();
  assert.equal(machine.checkFailed("offline").failedOperation, "check");
  machine.checkFound("1.5.6");
  machine.downloadStarted();
  assert.equal(machine.downloadFailed("reset").failedOperation, "download");
  assert.equal(machine.get().phase, "error");
});

test("a download cannot start from idle", () => {
  const machine = new UpdateMachine("1.5.5", true, quiet);
  assert.equal(machine.downloadStarted().phase, "idle");
});

test("progress is ignored outside a download and clamped to 0-100", () => {
  const machine = new UpdateMachine("1.5.5", true, quiet);
  assert.equal(machine.progress(50).percent, undefined);
  machine.checkFound("1.5.6");
  machine.downloadStarted();
  assert.equal(machine.progress(-5).percent, 0);
  assert.equal(machine.progress(150).percent, 100);
});

test("the check interval has jitter and backs off after failure", () => {
  const base = nextCheckDelay(false, () => 0.5);
  assert.ok(base >= 8 * 60 * 1000 && base <= 12 * 60 * 1000, String(base));
  const failed = nextCheckDelay(true, () => 0.5);
  assert.ok(failed > base);
  assert.ok(failed <= 60 * 60 * 1000);
});
