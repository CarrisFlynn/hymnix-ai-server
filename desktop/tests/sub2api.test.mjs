import test from "node:test";
import assert from "node:assert/strict";
import {
  BUILTIN_MODEL,
  DEFAULT_BASE_URL,
  chooseGroup,
  createSub2apiClient,
  normalizeBaseUrl,
  normalizeModels,
  pickKey,
  usernameFromEmail,
} from "../src/main/sub2api.ts";

function reply(status, body) {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return { ok: status >= 200 && status < 300, status, text: async () => text };
}
function envelope(data, code = 0, message = "ok") {
  return { code, message, data };
}
function scripted(handler) {
  const calls = [];
  const fetch = async (url, init) => {
    const parsed = new URL(url);
    const body = init.body ? JSON.parse(init.body) : undefined;
    const req = { url, pathname: parsed.pathname, search: parsed.search, method: init.method, headers: init.headers, body, signal: init.signal };
    calls.push(req);
    const result = await handler(req, calls.length);
    if (result === undefined) throw new Error("unexpected request " + init.method + " " + parsed.pathname + parsed.search);
    return result;
  };
  return { fetch, calls };
}

test("login success keeps tokens in memory and never exposes them in results or state", async () => {
  const { fetch, calls } = scripted((req) => {
    if (req.method === "POST" && req.pathname === "/api/v1/auth/login") {
      return reply(200, envelope({ access_token: "access-token-123", refresh_token: "refresh-token-456", expires_in: 3600, user: { email: "alice@example.com", id: 7 } }));
    }
  });
  const client = createSub2apiClient({ fetch });
  assert.equal(DEFAULT_BASE_URL, "https://sub.svpai.net");
  assert.equal(client.getState().baseUrl, "https://sub.svpai.net");
  const res = await client.loginOrRegister(" alice@example.com ", "hunter2-secret");
  assert.equal(res.ok, true);
  assert.equal(res.error, null);
  assert.equal(res.attempts, 1);
  assert.equal(res.data.mode, "login");
  assert.equal(res.data.email, "alice@example.com");
  assert.deepEqual(calls[0].body, { email: "alice@example.com", password: "hunter2-secret" });
  assert.equal(calls[0].url, "https://sub.svpai.net/api/v1/auth/login");
  assert.equal(calls[0].headers.Authorization, undefined);
  const visible = JSON.stringify(res) + JSON.stringify(client.getState());
  assert.equal(visible.includes("access-token-123"), false);
  assert.equal(visible.includes("refresh-token-456"), false);
  assert.equal(visible.includes("hunter2-secret"), false);
  assert.equal(client.getState().loggedIn, true);
  assert.equal(client.getState().email, "alice@example.com");
});

test("credential rejection falls through to registration when the account is missing", async () => {
  const { fetch, calls } = scripted((req) => {
    if (req.pathname === "/api/v1/auth/login") return reply(401, { code: "INVALID_CREDENTIALS", message: "invalid email or password" });
    if (req.pathname === "/api/v1/auth/register") {
      return reply(200, envelope({ access_token: "new-token-abc", refresh_token: "new-refresh-def", expires_in: 1800, user: { email: "new@example.com" } }));
    }
  });
  const client = createSub2apiClient({ fetch });
  const res = await client.loginOrRegister("new@example.com", "secret-pass", { promoCode: "WELCOME" });
  assert.equal(res.ok, true);
  assert.equal(res.data.mode, "register");
  assert.equal(res.attempts, 2);
  assert.deepEqual(calls.map((c) => c.pathname), ["/api/v1/auth/login", "/api/v1/auth/register"]);
  assert.deepEqual(calls[1].body, { email: "new@example.com", password: "secret-pass", promo_code: "WELCOME" });
  assert.equal(client.getState().loggedIn, true);
  assert.equal(JSON.stringify(res).includes("new-token-abc"), false);
});

test("registration retries with a derived username when the site requires one", async () => {
  let registerCalls = 0;
  const { fetch, calls } = scripted((req) => {
    if (req.pathname === "/api/v1/auth/login") return reply(401, { message: "invalid credentials" });
    if (req.pathname === "/api/v1/auth/register") {
      registerCalls += 1;
      if (registerCalls === 1) return reply(400, { message: "Invalid request: Key: 'RegisterRequest.Username' Error:Field validation for 'Username' failed on the 'required' tag" });
      return reply(200, envelope({ access_token: "tok-from-register", expires_in: 3600 }));
    }
  });
  const client = createSub2apiClient({ fetch });
  const res = await client.loginOrRegister("bob.smith@example.com", "secret-pass");
  assert.equal(res.ok, true);
  assert.equal(res.data.mode, "register");
  assert.equal(res.attempts, 3);
  assert.equal(calls[2].body.username, "bob.smith");
  assert.equal(usernameFromEmail("bob.smith@example.com"), "bob.smith");
});

test("existing account with a wrong password reports wrong_password without creating another account", async () => {
  const { fetch, calls } = scripted((req) => {
    if (req.pathname === "/api/v1/auth/login") return reply(401, { code: "INVALID_CREDENTIALS", message: "invalid credentials" });
    if (req.pathname === "/api/v1/auth/register") return reply(409, { code: "EMAIL_EXISTS", message: "email already exists" });
  });
  const client = createSub2apiClient({ fetch });
  const res = await client.loginOrRegister("alice@example.com", "wrong-password");
  assert.equal(res.ok, false);
  assert.equal(res.error.category, "auth");
  assert.equal(res.error.code, "wrong_password");
  assert.match(res.error.message, /已注册|密码/);
  assert.equal(res.attempts, 2);
  assert.deepEqual(calls.map((c) => c.pathname), ["/api/v1/auth/login", "/api/v1/auth/register"]);
  assert.equal(client.getState().loggedIn, false);

  const strict = createSub2apiClient({ fetch });
  const denied = await strict.loginOrRegister("alice@example.com", "wrong-password", { allowRegister: false });
  assert.equal(denied.ok, false);
  assert.equal(denied.error.code, "wrong_password");
  assert.equal(denied.attempts, 1);
});

test("registration reporting an existing email maps to wrong_password, not 'account missing'", async () => {
  const { fetch } = scripted((req) => {
    if (req.pathname === "/api/v1/auth/login") return reply(400, { message: "email or password is incorrect" });
    if (req.pathname === "/api/v1/auth/register") return reply(400, { message: "user with this email already exists" });
  });
  const client = createSub2apiClient({ fetch });
  const res = await client.loginOrRegister("taken@example.com", "pw123456");
  assert.equal(res.ok, false);
  assert.equal(res.error.code, "wrong_password");
});

test("ensureApiKey selects a group, creates 'dsh', reuses it from memory, and rotates on force", async () => {
  let keys = [];
  let nextId = 42;
  const deleted = [];
  const { fetch, calls } = scripted((req) => {
    const route = req.method + " " + req.pathname;
    if (route === "POST /api/v1/auth/login") return reply(200, envelope({ access_token: "token-1", refresh_token: "refresh-1", expires_in: 3600 }));
    if (route === "GET /api/v1/groups/available") {
      return reply(200, envelope([
        { id: 7, name: "-用户-", platform: "openai", status: "active", is_exclusive: false },
        { id: 3, name: "disabled-group", platform: "openai", status: "disabled" },
      ]));
    }
    if (route === "GET /api/v1/user/profile") return reply(200, envelope({ email: "alice@example.com", balance: 0, allowed_groups: [7] }));
    if (route === "GET /api/v1/keys") {
      assert.equal(req.search, "?page=1&page_size=100");
      return reply(200, envelope({ items: keys, total: keys.length, page: 1, page_size: 100 }));
    }
    if (route === "POST /api/v1/keys") {
      const id = nextId;
      nextId += 1;
      const key = { id, key: "sk-secret-key-" + id, name: req.body.name, group_id: req.body.group_id ?? null, status: "active" };
      keys = [...keys, key];
      return reply(200, envelope(key));
    }
    if (req.method === "DELETE" && req.pathname.startsWith("/api/v1/keys/")) {
      const id = Number(req.pathname.split("/").pop());
      deleted.push(id);
      keys = keys.filter((entry) => entry.id !== id);
      return reply(200, envelope({}));
    }
  });
  const client = createSub2apiClient({ fetch });
  assert.equal((await client.loginOrRegister("alice@example.com", "pw123456")).ok, true);

  const first = await client.ensureApiKey();
  assert.equal(first.ok, true);
  assert.equal(first.error, null);
  assert.equal(first.data.reused, false);
  assert.equal(first.data.keyId, 42);
  assert.equal(first.data.groupId, 7);
  assert.equal(first.attempts, 4);
  assert.equal(client.getApiKey(), "sk-secret-key-42");
  assert.equal(JSON.stringify(first).includes("sk-secret-key-42"), false);
  assert.equal(first.data.keyMasked, "sk-sec…y-42");
  const createCall = calls.find((call) => call.method === "POST" && call.pathname === "/api/v1/keys");
  assert.deepEqual(createCall.body, { name: "dsh", group_id: 7 });
  assert.equal(createCall.headers.Authorization, "Bearer token-1");
  assert.equal(deleted.length, 0, "no delete before rotation");

  const second = await client.ensureApiKey();
  assert.equal(second.ok, true);
  assert.equal(second.data.reused, true);
  assert.equal(second.attempts, 0);

  const rotated = await client.ensureApiKey({ force: true });
  assert.equal(rotated.ok, true);
  assert.equal(rotated.data.reused, false);
  assert.equal(rotated.data.keyId, 43);
  assert.equal(rotated.data.deletedOld, true);
  assert.equal(client.getApiKey(), "sk-secret-key-43");
  assert.deepEqual(deleted, [42]);
  const createIndexes = calls.map((call, index) => (call.method === "POST" && call.pathname === "/api/v1/keys" ? index : -1)).filter((index) => index >= 0);
  const deleteIndex = calls.findIndex((call) => call.method === "DELETE" && call.pathname === "/api/v1/keys/42");
  assert.ok(createIndexes[1] < deleteIndex, "old key is deleted only after the replacement is created");
});

test("chooseGroup and pickKey mirror the plugin's group and key preferences", () => {
  assert.equal(chooseGroup({ forced: 9, groups: [{ id: 1, platform: "openai" }] }), 9);
  assert.equal(chooseGroup({ groups: [{ id: 1, platform: "anthropic", is_exclusive: true }, { id: 2, platform: "openai" }] }), 2);
  assert.equal(chooseGroup({ groups: [{ id: 5 }], allowed: [5] }), 5);
  assert.equal(chooseGroup({ groups: [{ id: 6, name: "-用户-", platform: "anthropic" }], preferred: "-用户-" }), 6);
  assert.equal(chooseGroup({ groups: [], allowed: [] }), undefined);
  const items = [
    { id: 2, name: "dsh", key: "k2", group_id: null, status: "active" },
    { id: 1, name: "dsh", key: "k1", group_id: 7, status: "active" },
    { id: 3, name: "other", key: "k3", group_id: 7, status: "active" },
    { id: 4, name: "dsh", key: "k4", group_id: 7, status: "inactive" },
  ];
  assert.equal(pickKey(items, "dsh", { wantGroup: 7 }).id, 1);
  assert.equal(pickKey(items, "dsh", { managedId: 2 }).id, 2);
  assert.equal(pickKey(items, "missing"), undefined);
});

test("syncModels falls back to deepseek-flash on 403 INSUFFICIENT_BALANCE and real models replace it", async () => {
  let mode = "insufficient";
  const { fetch, calls } = scripted((req) => {
    if (req.method === "GET" && req.pathname === "/v1/models") {
      if (mode === "insufficient") return reply(403, { code: "INSUFFICIENT_BALANCE", message: "Insufficient account balance" });
      return reply(200, {
        object: "list",
        data: [
          { id: "gpt-6.1-sol", owned_by: "openai" },
          { id: "deepseek-v4.1-flash", owned_by: "deepseek", context_length: 1048576 },
          "deepseek-flash",
        ],
      });
    }
  });
  const client = createSub2apiClient({ fetch });
  const fallback = await client.syncModels({ apiKey: "sk-model-key" });
  assert.equal(fallback.ok, true);
  assert.equal(fallback.attempts, 1);
  assert.equal(fallback.data.builtinFallback, true);
  assert.equal(fallback.data.needsRecharge, true);
  assert.equal(fallback.data.cached, false);
  assert.deepEqual(fallback.data.models, [BUILTIN_MODEL]);
  assert.equal(fallback.data.models[0].id, "deepseek-flash");
  assert.equal(fallback.data.upstreamError.code, "INSUFFICIENT_BALANCE");
  assert.equal(fallback.data.upstreamError.status, 403);
  assert.equal(calls[0].headers.Authorization, "Bearer sk-model-key");
  assert.equal(calls[0].url, "https://sub.svpai.net/v1/models");
  assert.equal(JSON.stringify(fallback).includes("sk-model-key"), false);

  mode = "ok";
  const live = await client.syncModels({ apiKey: "sk-model-key" });
  assert.equal(live.ok, true);
  assert.equal(live.data.builtinFallback, false);
  assert.equal(live.data.needsRecharge, false);
  assert.equal(live.data.upstreamError, null);
  assert.deepEqual(live.data.models.map((model) => model.id), ["deepseek-flash", "deepseek-v4.1-flash", "gpt-6.1-sol"]);
  assert.ok(live.data.models.every((model) => model.builtin === false));
  assert.equal(live.data.models.find((model) => model.id === "deepseek-v4.1-flash").contextWindow, 1048576);
  assert.equal(client.getState().modelsCount, 3);

  // A later balance error keeps the last real catalogue instead of replacing it with the builtin.
  mode = "insufficient";
  const cached = await client.syncModels({ apiKey: "sk-model-key" });
  assert.equal(cached.ok, true);
  assert.equal(cached.data.builtinFallback, false);
  assert.equal(cached.data.cached, true);
  assert.equal(cached.data.needsRecharge, true);
  assert.equal(cached.data.models.length, 3);
});

test("syncModels without any key reports no_api_key and makes no request", async () => {
  const { fetch, calls } = scripted(() => undefined);
  const client = createSub2apiClient({ fetch });
  const res = await client.syncModels();
  assert.equal(res.ok, false);
  assert.equal(res.error.category, "auth");
  assert.equal(res.error.code, "no_api_key");
  assert.equal(res.attempts, 0);
  assert.equal(calls.length, 0);
});

test("normalizeModels accepts OpenAI and envelope shapes and drops duplicates", () => {
  assert.deepEqual(normalizeModels({ data: [{ id: "b" }, { id: "a" }, "a"] }).map((m) => m.id), ["a", "b"]);
  assert.deepEqual(normalizeModels({ models: ["m"] }).map((m) => m.id), ["m"]);
  const nested = normalizeModels({ data: { data: [{ id: "vendor/model-1", owned_by: "v" }] } });
  assert.deepEqual(nested, [{ id: "vendor/model-1", name: "model-1", builtin: false, ownedBy: "v" }]);
  assert.deepEqual(normalizeModels(null), []);
  assert.deepEqual(normalizeModels({ object: "list", data: [] }), []);
});

test("getBalance reads the profile balance with the bearer token", async () => {
  const { fetch, calls } = scripted((req) => {
    if (req.pathname === "/api/v1/auth/login") return reply(200, envelope({ access_token: "tok-balance", expires_in: 3600 }));
    if (req.method === "GET" && req.pathname === "/api/v1/user/profile") {
      return reply(200, envelope({ email: "alice@example.com", balance: 12.5, allowed_groups: [7] }));
    }
  });
  const client = createSub2apiClient({ fetch });
  const anonymous = await client.getBalance();
  assert.equal(anonymous.ok, false);
  assert.equal(anonymous.error.code, "not_logged_in");
  assert.equal(anonymous.error.category, "auth");
  assert.equal(anonymous.attempts, 0);

  await client.loginOrRegister("alice@example.com", "pw123456");
  const res = await client.getBalance();
  assert.equal(res.ok, true);
  assert.equal(res.attempts, 1);
  assert.deepEqual(res.data, { balance: 12.5, currency: "CNY", email: "alice@example.com" });
  assert.equal(calls.at(-1).headers.Authorization, "Bearer tok-balance");
});

test("getBalance refreshes an expiring access token once before reading the profile", async () => {
  const { fetch, calls } = scripted((req) => {
    if (req.pathname === "/api/v1/auth/login") return reply(200, envelope({ access_token: "old-token", refresh_token: "refresh-1", expires_in: 30 }));
    if (req.pathname === "/api/v1/auth/refresh") return reply(200, envelope({ access_token: "fresh-token", refresh_token: "refresh-2", expires_in: 3600 }));
    if (req.pathname === "/api/v1/user/profile") return reply(200, envelope({ email: "alice@example.com", balance: 3 }));
  });
  const client = createSub2apiClient({ fetch });
  await client.loginOrRegister("alice@example.com", "pw123456");
  const res = await client.getBalance();
  assert.equal(res.ok, true);
  assert.equal(res.attempts, 2);
  assert.equal(res.data.balance, 3);
  assert.deepEqual(calls[1].body, { refresh_token: "refresh-1" });
  assert.equal(calls.at(-1).headers.Authorization, "Bearer fresh-token");
});

test("getUsage reads the documented usage endpoint with the bearer token", async () => {
  const { fetch, calls } = scripted((req) => {
    if (req.pathname === "/api/v1/auth/login") return reply(200, envelope({ access_token: "tok-usage", expires_in: 3600 }));
    if (req.method === "GET" && req.pathname === "/api/v1/usage/dashboard/stats") return reply(200, envelope({ today: { requests: 3 } }));
  });
  const client = createSub2apiClient({ fetch });
  await client.loginOrRegister("alice@example.com", "pw123456");
  const res = await client.getUsage();
  assert.equal(res.ok, true);
  assert.equal(res.data.endpoint, "/api/v1/usage/dashboard/stats");
  assert.deepEqual(res.data.usage, { today: { requests: 3 } });
  assert.equal(calls.at(-1).headers.Authorization, "Bearer tok-usage");
});

test("redeemCode maps invalid codes to readable errors and refreshes balance on success", async () => {
  let redeemed = false;
  const { fetch, calls } = scripted((req) => {
    if (req.pathname === "/api/v1/auth/login") return reply(200, envelope({ access_token: "tok-redeem", expires_in: 3600 }));
    if (req.method === "POST" && req.pathname === "/api/v1/redeem") {
      if (!redeemed) return reply(404, { code: "REDEEM_NOT_FOUND", message: "redeem code not found" });
      return reply(200, envelope({ id: 1, amount: 10 }));
    }
    if (req.method === "GET" && req.pathname === "/api/v1/user/profile") return reply(200, envelope({ email: "alice@example.com", balance: 10 }));
  });
  const client = createSub2apiClient({ fetch });
  await client.loginOrRegister("alice@example.com", "pw123456");

  const empty = await client.redeemCode("   ");
  assert.equal(empty.ok, false);
  assert.equal(empty.error.code, "invalid_code");
  assert.equal(empty.attempts, 0);

  const bad = await client.redeemCode("BAD-CODE");
  assert.equal(bad.ok, false);
  assert.equal(bad.error.category, "upstream");
  assert.equal(bad.error.code, "invalid_code");
  assert.equal(bad.error.status, 404);
  assert.match(bad.error.message, /兑换码/);
  assert.equal(bad.attempts, 1);
  assert.deepEqual(calls.at(-1).body, { code: "BAD-CODE" });

  redeemed = true;
  const good = await client.redeemCode("GOOD-CODE");
  assert.equal(good.ok, true);
  assert.equal(good.data.redeemed, true);
  assert.equal(good.data.balance, 10);
  assert.equal(good.data.result.id, 1);
  assert.equal(good.attempts, 2);
});

test("http gateway addresses are refused with credentials unless the host is loopback", async () => {
  const { fetch, calls } = scripted((req) => {
    if (req.pathname === "/api/v1/auth/login") return reply(200, envelope({ access_token: "tok-loop", expires_in: 3600 }));
  });
  const insecure = createSub2apiClient({ baseUrl: "http://example.com", fetch });
  const refused = await insecure.loginOrRegister("a@b.c", "pw123456");
  assert.equal(refused.ok, false);
  assert.equal(refused.error.category, "config");
  assert.equal(refused.error.code, "insecure_transport");
  assert.equal(refused.attempts, 0);
  const refusedModels = await insecure.syncModels({ apiKey: "k" });
  assert.equal(refusedModels.ok, false);
  assert.equal(refusedModels.error.code, "insecure_transport");
  assert.equal(calls.length, 0);

  const invalid = await createSub2apiClient({ baseUrl: "not a url", fetch }).loginOrRegister("a@b.c", "pw123456");
  assert.equal(invalid.ok, false);
  assert.equal(invalid.error.code, "invalid_base_url");

  const loop = createSub2apiClient({ baseUrl: "http://127.0.0.1:8080/v1/", fetch });
  const allowed = await loop.loginOrRegister("a@b.c", "pw123456");
  assert.equal(allowed.ok, true);
  assert.equal(calls[0].url, "http://127.0.0.1:8080/api/v1/auth/login");
  assert.equal(normalizeBaseUrl("https://sub.svpai.net/v1/"), "https://sub.svpai.net");
  assert.equal(normalizeBaseUrl("http://localhost:9000/"), "http://localhost:9000");
});

test("a hung request fails with timeout and POST operations are not retried", async () => {
  const { fetch, calls } = scripted((req) => new Promise((_resolve, reject) => {
    req.signal.addEventListener("abort", () => reject(new Error("aborted by signal")), { once: true });
  }));
  const client = createSub2apiClient({ fetch, timeoutMs: 20, maxRetries: 2, retryDelayMs: 0 });
  const started = Date.now();
  const res = await client.loginOrRegister("a@b.c", "pw123456");
  assert.equal(res.ok, false);
  assert.equal(res.error.category, "network");
  assert.equal(res.error.code, "timeout");
  assert.equal(res.attempts, 1);
  assert.equal(calls.length, 1);
  assert.ok(Date.now() - started < 2000);
});

test("only safe GET requests are retried, within the configured bound", async () => {
  let modelCalls = 0;
  const { fetch } = scripted((req) => {
    if (req.method === "GET" && req.pathname === "/v1/models") {
      modelCalls += 1;
      if (modelCalls === 1) return reply(503, { message: "upstream starting" });
      return reply(200, { data: [{ id: "deepseek-flash" }] });
    }
    if (req.method === "POST" && req.pathname === "/api/v1/auth/login") return reply(503, { message: "maintenance" });
  });
  const client = createSub2apiClient({ fetch, maxRetries: 2, retryDelayMs: 0 });
  const models = await client.syncModels({ apiKey: "k" });
  assert.equal(models.ok, true);
  assert.equal(models.attempts, 2);
  assert.equal(models.data.count, 1);

  const login = await client.loginOrRegister("a@b.c", "pw123456");
  assert.equal(login.ok, false);
  assert.equal(login.error.category, "http");
  assert.equal(login.error.code, "http_503");
  assert.equal(login.attempts, 1);
});

test("server errors never echo the password or API key", async () => {
  const password = "very-secret-pw";
  const apiKey = "sk-live-secret-123456";
  const { fetch } = scripted((req) => {
    if (req.pathname === "/api/v1/auth/login") return reply(400, { code: "VALIDATION_FAILED", message: "rejected value " + password });
    if (req.pathname === "/v1/models") return reply(401, { message: "invalid api key " + apiKey });
  });
  const client = createSub2apiClient({ fetch });
  const login = await client.loginOrRegister("a@b.c", password);
  assert.equal(login.ok, false);
  assert.equal(JSON.stringify(login).includes(password), false);
  assert.ok(login.error.message.includes("***"));

  const models = await client.syncModels({ apiKey });
  assert.equal(models.ok, false);
  assert.equal(models.error.category, "auth");
  assert.equal(JSON.stringify(models).includes(apiKey), false);
});

test("logout clears in-memory credentials and setBaseUrl drops state from the old gateway", async () => {
  const { fetch } = scripted((req) => {
    if (req.pathname === "/api/v1/auth/login") return reply(200, envelope({ access_token: "tok-state", expires_in: 3600 }));
    if (req.pathname === "/api/v1/groups/available") return reply(200, envelope([{ id: 7, platform: "openai" }]));
    if (req.pathname === "/api/v1/user/profile") return reply(200, envelope({ balance: 1, allowed_groups: [7] }));
    if (req.pathname === "/api/v1/keys" && req.method === "GET") return reply(200, envelope({ items: [] }));
    if (req.pathname === "/api/v1/keys" && req.method === "POST") return reply(200, envelope({ id: 1, key: "sk-state-secret-123456", group_id: 7 }));
  });
  const client = createSub2apiClient({ fetch });
  await client.loginOrRegister("a@b.c", "pw123456");
  await client.ensureApiKey();
  assert.equal(client.getState().loggedIn, true);
  assert.equal(client.getState().hasApiKey, true);
  assert.equal(client.getApiKey(), "sk-state-secret-123456");
  client.logout();
  assert.equal(client.getState().loggedIn, false);
  assert.equal(client.getState().hasApiKey, false);
  assert.equal(client.getApiKey(), null);
  assert.equal(client.getState().keyMasked, "");

  await client.loginOrRegister("a@b.c", "pw123456");
  await client.ensureApiKey();
  client.setBaseUrl("https://other.example.com/");
  assert.equal(client.getState().loggedIn, false);
  assert.equal(client.getApiKey(), null);
  assert.equal(client.getState().baseUrl, "https://other.example.com");
});
