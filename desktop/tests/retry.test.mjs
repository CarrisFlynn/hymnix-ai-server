import { test } from "node:test";
import assert from "node:assert/strict";
import { RETRY_BASE_MS, RETRY_MAX, retryAfterFromError, retryPlan, shouldRetryStream, wait } from "../src/renderer/lib/retry.js";

test("a rate-limited call is tried again, with a longer pause each time", () => {
  const first = retryPlan({ error: '{"code":"provider_http_429","message":"too many requests"}', attempt: 0 });
  assert.deepEqual(first, { retry: true, delayMs: RETRY_BASE_MS, reason: "transient" });
  const second = retryPlan({ error: "HTTP 429", attempt: 1 });
  assert.equal(second.retry, true);
  assert.equal(second.delayMs, RETRY_BASE_MS * 2);
  const third = retryPlan({ error: "HTTP 429", attempt: RETRY_MAX });
  assert.deepEqual(third, { retry: false, delayMs: 0, reason: "attempts_exhausted" });
});

test("server errors and dropped connections are transient", () => {
  for (const error of ["HTTP 500", "status: 503", "fetch failed", "socket hang up", "read ECONNRESET", "timed out"]) {
    assert.equal(retryPlan({ error, attempt: 0 }).retry, true, error + " should be retried");
  }
});

test("a rejected request is not repeated", () => {
  for (const error of ["HTTP 400", '{"code":"invalid_request"}', "HTTP 401", "HTTP 403", "HTTP 404"]) {
    const plan = retryPlan({ error, attempt: 0 });
    assert.equal(plan.retry, false, error + " should not be retried");
  }
  assert.equal(retryPlan({ error: "HTTP 400", attempt: 0 }).reason, "rejected");
});

test("an unrecognised failure is reported instead of retried blindly", () => {
  assert.deepEqual(retryPlan({ error: "the model returned an empty answer", attempt: 0 }), { retry: false, delayMs: 0, reason: "not_transient" });
  assert.deepEqual(retryPlan({ error: "", attempt: 0 }), { retry: false, delayMs: 0, reason: "no_error" });
  assert.deepEqual(retryPlan({}), { retry: false, delayMs: 0, reason: "no_error" });
});

test("the pause grows with the attempt, is capped, and can be tuned", () => {
  assert.equal(retryPlan({ error: "HTTP 500", attempt: 0, maxRetries: 5 }).delayMs, 400);
  assert.equal(retryPlan({ error: "HTTP 500", attempt: 1, maxRetries: 5 }).delayMs, 800);
  assert.equal(retryPlan({ error: "HTTP 500", attempt: 3, maxRetries: 5, capMs: 1000 }).delayMs, 1000);
  assert.equal(retryPlan({ error: "HTTP 500", attempt: 0, baseDelayMs: 50 }).delayMs, 50);
  assert.equal(retryPlan({ error: "HTTP 500", attempt: 0, maxRetries: 0 }).retry, false);
});

test("the wait actually waits, and a nonsense delay does not throw", async () => {
  const started = Date.now();
  await wait(30);
  assert.ok(Date.now() - started >= 25);
  await wait(-5);
  await wait("nonsense");
});

test("a stream that already painted something is never replayed", () => {
  assert.deepEqual(shouldRetryStream({ error: "HTTP 429", attempt: 0, produced: true }), { retry: false, delayMs: 0, reason: "already_streaming" });
  assert.equal(shouldRetryStream({ error: "HTTP 429", attempt: 0, produced: false }).retry, true, "nothing shown yet: worth another try");
  assert.equal(shouldRetryStream({ error: "HTTP 429", attempt: 5, produced: false }).reason, "attempts_exhausted");
  assert.equal(shouldRetryStream({ error: "HTTP 401", attempt: 0 }).retry, false);
});

test("the server's own wait is read from the error and used instead of a guess", () => {
  const error = JSON.stringify({ status: 429, message: "slow down", retryAfter: 2 });
  assert.equal(retryAfterFromError(error), 2000);
  assert.equal(retryAfterFromError(new Error(error)), 2000);
  assert.equal(retryAfterFromError("HTTP 429"), 0);
  assert.equal(retryAfterFromError('{"retryAfter":"soon"}'), 0);

  const plan = retryPlan({ error, attempt: 0 });
  assert.deepEqual(plan, { retry: true, delayMs: 2000, reason: "server_retry_after" });
  const explicit = retryPlan({ error: "HTTP 503", attempt: 0, retryAfterMs: 700 });
  assert.equal(explicit.delayMs, 700);
  assert.equal(explicit.reason, "server_retry_after");
  const capped = retryPlan({ error: '{"retryAfter":3600}', attempt: 0 });
  assert.equal(capped.delayMs, 4000 * 4, "an hour-long advice does not freeze the turn");
});
