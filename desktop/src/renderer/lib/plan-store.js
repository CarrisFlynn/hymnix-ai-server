/**
 * Plan storage: the Plan tab outlives the window.
 *
 * A conversation's plan is written after every todo_write and every manual mark,
 * then read back when that conversation is opened again — including after the app
 * restarts. Storage is injected so the rules run under node:test without Electron.
 *
 * Two rules make a restored plan honest instead of a replay of a dead turn:
 *  - evidence links are dropped (evidence records are per-run and are not stored,
 *    so keeping the ids would render empty chips that promise a record nobody has);
 *  - a step stored as running is demoted to queued, because the process that ran it
 *    is gone; leaving it "running" would draw a live timer for work that is not
 *    happening.
 */

export const PLAN_STORE_KEY = "hymnix.plan.v1";
/** Conversations that keep their plan. Old ones are pruned, newest kept. */
export const PLAN_STORE_LIMIT = 40;
/** Same cap the live plan uses; one more step than this is a runaway model. */
export const PLAN_STEP_LIMIT = 30;
export const PLAN_STATUSES = ["queued", "running", "done", "failed", "skipped"];

const KNOWN_STATUS = new Set(PLAN_STATUSES);

function randomId(prefix, size) {
  return prefix + Math.random().toString(36).slice(2, 2 + size);
}

/** A stored timestamp, or the caller's fallback when it is missing or nonsense. */
function timestamp(value, fallback) {
  if (value === null || value === undefined || value === "") return fallback;
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return fallback;
  return Math.round(number);
}

function readStore(storage) {
  try {
    const raw = storage.getItem(PLAN_STORE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed;
  } catch {
    // Unreadable storage is an empty store, never a crash on boot.
    return {};
  }
}

function writeStore(storage, store) {
  try {
    storage.setItem(PLAN_STORE_KEY, JSON.stringify(store));
    return true;
  } catch {
    return false;
  }
}

/** One step, if it still says something a user can read. */
function sanitizeStep(raw) {
  if (!raw || typeof raw !== "object") return null;
  const intent = String(raw.intent ?? "").trim().slice(0, 240);
  if (!intent) return null;
  const declared = String(raw.status ?? "");
  const status = KNOWN_STATUS.has(declared) ? declared : "queued";
  const wasRunning = status === "running";
  return {
    id: typeof raw.id === "string" && raw.id ? raw.id : randomId("step-", 6),
    intent,
    status: wasRunning ? "queued" : status,
    startedAt: timestamp(raw.startedAt, 0),
    finishedAt: wasRunning ? null : timestamp(raw.finishedAt, null),
    evidenceIds: [],
  };
}

/**
 * A plan that can be shown, or null. Exported because a caller may want to check
 * a payload before storing it; savePlan/loadPlan use the same rules.
 */
export function sanitizePlan(raw, sessionId = "") {
  if (!raw || typeof raw !== "object") return null;
  const incoming = Array.isArray(raw.steps) ? raw.steps.slice(0, PLAN_STEP_LIMIT) : [];
  const steps = [];
  for (const item of incoming) {
    const step = sanitizeStep(item);
    if (step) steps.push(step);
  }
  if (!steps.length) return null;
  return {
    id: typeof raw.id === "string" && raw.id ? raw.id : randomId("plan-", 8),
    taskId: String(sessionId || ""),
    steps,
    updatedAt: timestamp(raw.updatedAt, Date.now()),
  };
}

/** The plan stored for this conversation, or null when there is none. */
export function loadPlan(storage, sessionId) {
  if (!storage || !sessionId) return null;
  const store = readStore(storage);
  return sanitizePlan(store[sessionId], sessionId);
}

/**
 * Store this conversation's plan. A plan with no readable steps removes the entry
 * instead of leaving an empty shell behind.
 */
export function savePlan(storage, sessionId, plan) {
  if (!storage || !sessionId) return null;
  const store = readStore(storage);
  const clean = sanitizePlan(plan, sessionId);
  if (!clean) {
    if (Object.prototype.hasOwnProperty.call(store, sessionId)) {
      delete store[sessionId];
      writeStore(storage, store);
    }
    return null;
  }
  store[sessionId] = clean;
  const keys = Object.keys(store);
  if (keys.length > PLAN_STORE_LIMIT) {
    keys.sort((left, right) => timestamp(store[left]?.updatedAt, 0) - timestamp(store[right]?.updatedAt, 0));
    for (const key of keys.slice(0, keys.length - PLAN_STORE_LIMIT)) delete store[key];
  }
  writeStore(storage, store);
  return clean;
}

/** Drop one conversation's plan (Clear plan, or the conversation was deleted). */
export function forgetPlan(storage, sessionId) {
  if (!storage || !sessionId) return false;
  const store = readStore(storage);
  if (!Object.prototype.hasOwnProperty.call(store, sessionId)) return false;
  delete store[sessionId];
  return writeStore(storage, store);
}

/** Drop every stored plan ("clear all conversations"). */
export function clearPlans(storage) {
  if (!storage) return false;
  try {
    storage.removeItem(PLAN_STORE_KEY);
    return true;
  } catch {
    return false;
  }
}
