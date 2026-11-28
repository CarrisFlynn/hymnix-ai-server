import { test } from "node:test";
import assert from "node:assert/strict";
import { applyTodos, attachEvidence, createPlan, markStep, planStats } from "../src/renderer/lib/plan.js";
import { PLAN_STORE_KEY, PLAN_STORE_LIMIT, clearPlans, forgetPlan, loadPlan, sanitizePlan, savePlan } from "../src/renderer/lib/plan-store.js";

// The real store is localStorage inside the renderer; this fake has the same three
// methods, so the round trip under test is the one the app performs after a restart.
function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: (key) => { map.delete(key); },
  };
}

function seed(sessionId, todos, now = 1_700_000_000_000) {
  return applyTodos(createPlan(sessionId, now), todos, now);
}

test("a plan survives the trip through storage", () => {
  const storage = fakeStorage();
  const plan = seed("s1", [
    { content: "read the handoff", status: "completed" },
    { content: "wire the store", status: "in_progress" },
    { content: "run pnpm check", status: "pending" },
  ]);
  const saved = savePlan(storage, "s1", plan);
  assert.ok(saved, "a plan with readable steps is stored");

  const back = loadPlan(storage, "s1");
  assert.ok(back, "the plan comes back");
  assert.deepEqual(back.steps.map((step) => step.intent), ["read the handoff", "wire the store", "run pnpm check"]);
  assert.deepEqual(back.steps.map((step) => step.status), ["done", "queued", "queued"]);
  assert.equal(back.steps[0].finishedAt, plan.steps[0].finishedAt, "a finished step keeps its timestamp");
  assert.equal(back.taskId, "s1");
});

test("a step stored mid-run is not shown as still running", () => {
  const storage = fakeStorage();
  const plan = seed("s2", [{ content: "compress the context", status: "in_progress" }]);
  assert.equal(plan.steps[0].status, "running");
  savePlan(storage, "s2", plan);
  const back = loadPlan(storage, "s2");
  assert.equal(back.steps[0].status, "queued", "the turn that owned it is gone");
  assert.equal(back.steps[0].finishedAt, null);
});

test("evidence ids are dropped, so a restored row cannot promise a missing record", () => {
  const storage = fakeStorage();
  let plan = seed("s3", [{ content: "run the probe", status: "in_progress" }]);
  plan = attachEvidence(plan, plan.steps[0].id, "ev-1");
  assert.equal(plan.steps[0].evidenceIds.length, 1);
  savePlan(storage, "s3", plan);
  const raw = JSON.parse(storage.map.get(PLAN_STORE_KEY));
  assert.deepEqual(raw.s3.steps[0].evidenceIds, [], "not even written to disk");
  assert.deepEqual(loadPlan(storage, "s3").steps[0].evidenceIds, []);
});

test("unreadable storage is empty, never a crash on boot", () => {
  const broken = fakeStorage({ [PLAN_STORE_KEY]: "{not json" });
  assert.equal(loadPlan(broken, "s1"), null);
  const wrongType = fakeStorage({ [PLAN_STORE_KEY]: JSON.stringify(["s1"]) });
  assert.equal(loadPlan(wrongType, "s1"), null);
  const throwing = { getItem() { throw new Error("SecurityError"); }, setItem() { throw new Error("SecurityError"); }, removeItem() { throw new Error("SecurityError"); } };
  assert.equal(loadPlan(throwing, "s1"), null);
  assert.doesNotThrow(() => savePlan(throwing, "s1", seed("s1", [{ content: "x", status: "pending" }])));
});

test("a full disk keeps the plan in memory instead of throwing", () => {
  const full = { getItem: () => null, setItem() { throw new Error("QuotaExceededError"); }, removeItem() {} };
  const plan = seed("s4", [{ content: "write when there is room", status: "pending" }]);
  const saved = savePlan(full, "s4", plan);
  assert.ok(saved, "the caller still gets a plan to show");
  assert.equal(loadPlan(full, "s4"), null, "nothing was persisted, and that is reported by absence");
});

test("the store keeps the newest conversations and prunes the oldest", () => {
  const storage = fakeStorage();
  for (let index = 0; index < PLAN_STORE_LIMIT + 5; index += 1) {
    savePlan(storage, "s" + index, seed("s" + index, [{ content: "step " + index, status: "pending" }], 1_700_000_000_000 + index));
  }
  const store = JSON.parse(storage.map.get(PLAN_STORE_KEY));
  assert.equal(Object.keys(store).length, PLAN_STORE_LIMIT);
  assert.equal(loadPlan(storage, "s0"), null, "the oldest plan is gone");
  assert.ok(loadPlan(storage, "s" + (PLAN_STORE_LIMIT + 4)), "the newest plan is kept");
});

test("forget removes one conversation and leaves the rest", () => {
  const storage = fakeStorage();
  savePlan(storage, "keep", seed("keep", [{ content: "keep me", status: "pending" }]));
  savePlan(storage, "drop", seed("drop", [{ content: "drop me", status: "pending" }]));
  assert.equal(forgetPlan(storage, "drop"), true);
  assert.equal(forgetPlan(storage, "drop"), false, "gone twice is not an error");
  assert.equal(loadPlan(storage, "drop"), null);
  assert.ok(loadPlan(storage, "keep"));
  assert.equal(clearPlans(storage), true);
  assert.equal(loadPlan(storage, "keep"), null);
});

test("a plan with nothing readable removes its entry instead of leaving a shell", () => {
  const storage = fakeStorage();
  savePlan(storage, "s5", seed("s5", [{ content: "real step", status: "pending" }]));
  assert.equal(savePlan(storage, "s5", { id: "plan-x", taskId: "s5", steps: [], updatedAt: 1 }), null);
  assert.equal(loadPlan(storage, "s5"), null);
  const garbage = sanitizePlan({ steps: [{ status: "done" }, null, 42, { content: "   " }] }, "s6");
  assert.equal(garbage, null, "steps without readable text are dropped");
});

test("step identity, order and manual marks survive a restart", () => {
  const storage = fakeStorage();
  let plan = seed("s7", [
    { content: "one", status: "pending" },
    { content: "two", status: "pending" },
  ]);
  plan = markStep(plan, plan.steps[0].id, "done");
  savePlan(storage, "s7", plan);
  const back = loadPlan(storage, "s7");
  assert.deepEqual(back.steps.map((step) => step.id), plan.steps.map((step) => step.id));
  assert.deepEqual(back.steps.map((step) => step.status), ["done", "queued"]);
  assert.equal(planStats(back).done, 1);
});

test("two conversations do not overwrite each other's plan", () => {
  const storage = fakeStorage();
  savePlan(storage, "a", seed("a", [{ content: "plan a", status: "pending" }]));
  savePlan(storage, "b", seed("b", [{ content: "plan b", status: "pending" }]));
  assert.equal(loadPlan(storage, "a").steps[0].intent, "plan a");
  assert.equal(loadPlan(storage, "b").steps[0].intent, "plan b");
  assert.equal(loadPlan(storage, ""), null, "no conversation, no plan");
});
