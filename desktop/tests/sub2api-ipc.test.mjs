import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";
import { createSub2apiClient, DEFAULT_BASE_URL, normalizeBaseUrl } from "../src/main/sub2api.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const mainText = readFileSync(join(root, "src/main/main.ts"), "utf8");
const preloadText = readFileSync(join(root, "src/preload/preload.ts"), "utf8");
const protocolText = readFileSync(join(root, "src/shared/protocol.ts"), "utf8");
const BLOCK_START = "// ---------- sub2api IPC ----------";
const BLOCK_END = "// ---------- end sub2api IPC ----------";

function reply(status, body) {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return { ok: status >= 200 && status < 300, status, text: async () => text };
}
function envelope(data) { return { code: 0, message: "ok", data }; }

function extractBlock() {
  const start = mainText.indexOf(BLOCK_START);
  const end = mainText.indexOf(BLOCK_END);
  assert.ok(start >= 0 && end > start, "main.ts must delimit the sub2api IPC block");
  return mainText.slice(start, end + BLOCK_END.length);
}

function createFetch(overrides = {}) {
  const calls = [];
  const fetch = async (url, init) => {
    const parsed = new URL(url);
    const key = init.method + " " + parsed.pathname;
    const record = { method: init.method, pathname: parsed.pathname, search: parsed.search, headers: init.headers, body: init.body ? JSON.parse(init.body) : undefined };
    calls.push(record);
    if (Object.prototype.hasOwnProperty.call(overrides, key)) return await overrides[key](record);
    if (key === "POST /api/v1/auth/login") return reply(200, envelope({ access_token: "access-token-secret-123", refresh_token: "refresh-token-secret-456", expires_in: 3600, user: { email: "alice@example.com", id: 7 } }));
    if (key === "GET /api/v1/groups/available") return reply(200, envelope([{ id: 3, name: "default", platform: "openai", status: "active" }]));
    if (key === "GET /api/v1/user/profile") return reply(200, envelope({ email: "alice@example.com", balance: 12.5, allowed_groups: [3] }));
    if (key === "GET /api/v1/keys") return reply(200, envelope({ items: [] }));
    if (key === "POST /api/v1/keys") return reply(200, envelope({ id: 42, key: "sk-live-secret-1234567890", group_id: 3 }));
    if (key === "GET /v1/models") return reply(200, { object: "list", data: [{ id: "gpt-6.1-sol" }, { id: "deepseek-v4.1-flash" }] });
    if (key === "POST /api/v1/redeem") return reply(200, envelope({ id: 1, amount: 10 }));
    throw new Error("unexpected request " + key);
  };
  return { fetch, calls };
}

function createHarness(options = {}) {
  const server = createFetch(options.fetchOverrides || {});
  const handlers = new Map();
  const adminCalls = [];
  let settings = { sub2apiBaseUrl: DEFAULT_BASE_URL, ...(options.settings || {}) };
  let providers = (options.providers || []).map((row) => ({ ...row }));
  let active = providers[0]?.id || "";
  let currentModel = "";
  const adminJson = async (path, init) => {
    const method = init?.method || "GET";
    const body = init?.body ? JSON.parse(init.body) : undefined;
    adminCalls.push({ path, method, body });
    if (options.adminThrow) throw options.adminThrow;
    assert.equal(path, "admin/providers");
    if (method === "GET") return { ok: true, providers, active, current_model: currentModel, chat_source: "local" };
    if (body?.action === "save") {
      const provider = body.provider;
      const id = provider.id || "p-new";
      const row = { ...provider, id, has_key: true, api_key_masked: "sk-pro…****", agent_id: "", max_tokens: 0, max_effort: false };
      const index = providers.findIndex((item) => item.id === id);
      if (index >= 0) providers[index] = row; else providers.push(row);
      active = active || id;
      currentModel = currentModel || provider.models[0];
      return { ok: true, providers, active, current_model: currentModel, chat_source: "cloud" };
    }
    if (body?.action === "select") {
      const row = providers.find((item) => item.id === body.id);
      assert.ok(row, "select target exists");
      active = body.id;
      currentModel = body.model || row.models[0];
      return { ok: true, providers, active, current_model: currentModel, chat_source: "cloud" };
    }
    throw new Error("unexpected admin action " + body?.action);
  };
  const script = stripTypeScriptTypes(extractBlock(), { mode: "strip" });
  const context = vm.createContext({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    assertSender: () => {},
    readSettings: () => ({ ...settings }),
    writeSettings: (patch) => { settings = { ...settings, ...patch }; return { ...settings }; },
    adminJson,
    createSub2apiClient: (clientOptions = {}) => createSub2apiClient({ ...clientOptions, fetch: server.fetch, retryDelayMs: 0 }),
    normalizeBaseUrl,
    SUB2API_DEFAULT_BASE_URL: DEFAULT_BASE_URL,
  });
  new vm.Script(script + "\nregisterSub2apiIpc();", { filename: "main-sub2api-block.js" }).runInContext(context);
  const invoke = async (channel, ...args) => {
    const handler = handlers.get(channel);
    assert.ok(handler, "missing IPC handler: " + channel);
    const value = await handler({ sender: { getURL: () => "app://hymnix/index.html" } }, ...args);
    // IPC structured-clones results into the caller's realm; mirror that here.
    return value === undefined ? value : JSON.parse(JSON.stringify(value));
  };
  return { handlers, invoke, adminCalls, fetchCalls: server.calls, settings: () => settings };
}

test("state is lazy, carries baseUrl, and set-base-url persists the normalized URL", async () => {
  const harness = createHarness({ settings: { sub2apiBaseUrl: "https://configured.example.com/" } });
  assert.deepEqual(await harness.invoke("sub2api:state"), {
    baseUrl: "https://configured.example.com", loggedIn: false, email: null, hasApiKey: false,
    keyMasked: "", keyId: null, keyGroupId: null, modelsCount: 0,
  });
  const state = await harness.invoke("sub2api:set-base-url", { url: "https://sub.svpai.net/v1/" });
  assert.equal(state.baseUrl, "https://sub.svpai.net");
  assert.equal(harness.settings().sub2apiBaseUrl, "https://sub.svpai.net");
  await assert.rejects(() => harness.invoke("sub2api:set-base-url", {}), /invalid_request/);
});

test("login runs login, key creation and model sync without leaking raw secrets", async () => {
  const harness = createHarness();
  const password = "password-secret-987";
  const result = await harness.invoke("sub2api:login", { email: "alice@example.com", password });
  assert.equal(result.ok, true);
  assert.equal(result.step, "done");
  assert.equal(result.error, null);
  assert.equal(result.state.loggedIn, true);
  assert.equal(result.state.hasApiKey, true);
  assert.equal(result.state.modelsCount, 2);
  assert.deepEqual(result.models.map((model) => model.id), ["deepseek-v4.1-flash", "gpt-6.1-sol"]);
  const visible = JSON.stringify(result);
  for (const secret of ["access-token-secret-123", "refresh-token-secret-456", "sk-live-secret-1234567890", password]) assert.ok(!visible.includes(secret), "IPC result leaked " + secret);
  assert.ok(!/\"(?:access_token|refresh_token|apiKey|api_key)\"/.test(visible));
  assert.equal(result.state.keyMasked.includes("sk-live-secret"), false);
});

test("login failure returns the client error at the login step", async () => {
  const harness = createHarness({ fetchOverrides: { "POST /api/v1/auth/login": () => reply(400, { message: "Field validation failed: Password" }) } });
  const password = "password-secret-987";
  const result = await harness.invoke("sub2api:login", { email: "alice@example.com", password });
  assert.equal(result.ok, false);
  assert.equal(result.step, "login");
  assert.equal(result.error.category, "auth");
  assert.equal(result.error.code, "invalid_password");
  assert.equal(result.state.loggedIn, false);
  assert.deepEqual(result.models, []);
  assert.ok(!JSON.stringify(result).includes(password));
  assert.equal(harness.fetchCalls.filter((call) => call.pathname === "/api/v1/keys").length, 0);
});

test("key, models, balance, redeem and logout are exposed safely", async () => {
  const harness = createHarness({ fetchOverrides: {
    "GET /api/v1/user/profile": () => reply(200, envelope({ email: "alice@example.com", balance: 22.5, allowed_groups: [3], token: "profile-secret-token", api_key: "profile-secret-key" })),
    "POST /api/v1/redeem": () => reply(200, envelope({ id: 1, amount: 10, token: "redeem-secret-token", api_key: "redeem-secret-key" })),
  } });
  assert.equal((await harness.invoke("sub2api:key")).ok, false);
  await harness.invoke("sub2api:login", { email: "alice@example.com", password: "password-secret-987" });
  const key = await harness.invoke("sub2api:key", { force: false });
  assert.equal(key.ok, true);
  assert.equal(key.error, null);
  assert.equal(key.state.hasApiKey, true);
  const models = await harness.invoke("sub2api:models");
  assert.equal(models.ok, true);
  assert.equal(models.data.count, 2);
  assert.equal(JSON.stringify(models).includes("sk-live-secret-1234567890"), false);
  const balance = await harness.invoke("sub2api:balance");
  assert.deepEqual(balance.data, { balance: 22.5, currency: "CNY", email: "alice@example.com" });
  const redeemed = await harness.invoke("sub2api:redeem", { code: "GOOD-CODE" });
  assert.equal(redeemed.ok, true);
  assert.equal(redeemed.data.redeemed, true);
  assert.equal(redeemed.data.balance, 22.5);
  assert.equal(redeemed.data.result.amount, 10);
  assert.equal(redeemed.data.result.token, undefined);
  assert.equal(redeemed.data.result.api_key, undefined);
  assert.equal(redeemed.data.profile.email, "alice@example.com");
  assert.equal(redeemed.data.profile.token, undefined);
  assert.equal(redeemed.data.profile.api_key, undefined);
  const visible = JSON.stringify(redeemed);
  for (const secret of ["profile-secret-token", "profile-secret-key", "redeem-secret-token", "redeem-secret-key"]) assert.ok(!visible.includes(secret));
  const out = await harness.invoke("sub2api:logout");
  assert.equal(out.loggedIn, false);
  assert.equal(out.hasApiKey, false);
  assert.equal(out.keyMasked, "");
});

test("apply saves and selects an existing Sub2API provider without leaking provider keys or doubling /v1", async () => {
  const harness = createHarness({
    settings: { sub2apiBaseUrl: "https://sub.svpai.net/v1/" },
    providers: [{ id: "existing-sub", label: "Sub2API", kind: "openai", base_url: "https://old.example/v1", models: ["old"], has_key: true, api_key_masked: "old…mask", agent_id: "", max_tokens: 0, max_effort: false, api_key: "sk-provider-secret-000" }],
  });
  await harness.invoke("sub2api:login", { email: "alice@example.com", password: "password-secret-987" });
  const modelCalls = harness.fetchCalls.filter((call) => call.pathname === "/v1/models").length;
  const result = await harness.invoke("sub2api:apply");
  assert.equal(result.ok, true);
  assert.equal(result.error, null);
  assert.equal(result.active, "existing-sub");
  assert.equal(result.model, "deepseek-v4.1-flash");
  assert.equal(result.providers.length, 1);
  assert.equal(Object.prototype.hasOwnProperty.call(result.providers[0], "api_key"), false);
  assert.equal(result.providers[0].base_url, "https://sub.svpai.net/v1");
  assert.equal(harness.fetchCalls.filter((call) => call.pathname === "/v1/models").length, modelCalls, "apply must reuse the cached model catalog");
  const save = harness.adminCalls.find((call) => call.method === "POST" && call.body?.action === "save");
  assert.equal(save.body.provider.id, "existing-sub");
  assert.equal(save.body.provider.label, "Sub2API");
  assert.equal(save.body.provider.kind, "openai");
  assert.equal(save.body.provider.base_url, "https://sub.svpai.net/v1");
  assert.equal(save.body.provider.api_key, "sk-live-secret-1234567890");
  assert.deepEqual(save.body.provider.models, ["deepseek-v4.1-flash", "gpt-6.1-sol"]);
  const select = harness.adminCalls.find((call) => call.method === "POST" && call.body?.action === "select");
  assert.deepEqual(select.body, { action: "select", id: "existing-sub", model: "deepseek-v4.1-flash" });
  const visible = JSON.stringify(result);
  for (const secret of ["sk-live-secret-1234567890", "sk-provider-secret-000"]) assert.ok(!visible.includes(secret));
});

test("apply requires login and key, syncs missing models, and matches by base_url", async () => {
  const anonymous = createHarness();
  const denied = await anonymous.invoke("sub2api:apply");
  assert.equal(denied.ok, false);
  assert.equal(denied.error.code, "not_logged_in");
  assert.equal(anonymous.adminCalls.length, 0);

  const noKey = createHarness({ fetchOverrides: { "POST /api/v1/keys": () => reply(500, { message: "key service down" }) } });
  const loginFailure = await noKey.invoke("sub2api:login", { email: "alice@example.com", password: "password-secret-987" });
  assert.equal(loginFailure.ok, false);
  assert.equal(loginFailure.step, "key");
  assert.equal(loginFailure.state.loggedIn, true);
  assert.equal(loginFailure.state.hasApiKey, false);
  const keyDenied = await noKey.invoke("sub2api:apply");
  assert.equal(keyDenied.error.code, "no_api_key");
  assert.equal(noKey.adminCalls.length, 0);

  let failModels = true;
  const harness = createHarness({
    settings: { sub2apiBaseUrl: "https://sync.example/" },
    providers: [{ id: "base-match", label: "Custom label", kind: "openai", base_url: "https://sync.example/v1", models: ["stale"], has_key: true, api_key_masked: "old…mask", agent_id: "", max_tokens: 0, max_effort: false, api_key: "sk-provider-secret-000" }],
    fetchOverrides: {
      "GET /v1/models": () => failModels ? reply(500, { message: "temporary failure" }) : reply(200, { object: "list", data: [{ id: "deepseek-v4.1-flash" }, { id: "gpt-6.1-sol" }] }),
    },
  });
  const first = await harness.invoke("sub2api:login", { email: "alice@example.com", password: "password-secret-987" });
  assert.equal(first.ok, false);
  assert.equal(first.step, "models");
  assert.equal(first.state.modelsCount, 0);
  failModels = false;
  const before = harness.fetchCalls.filter((call) => call.pathname === "/v1/models").length;
  const result = await harness.invoke("sub2api:apply");
  assert.equal(result.ok, true);
  assert.ok(harness.fetchCalls.filter((call) => call.pathname === "/v1/models").length > before, "apply must sync an empty model cache");
  assert.equal(result.active, "base-match");
  const save = harness.adminCalls.find((call) => call.method === "POST" && call.body?.action === "save");
  assert.equal(save.body.provider.id, "base-match");
  assert.equal(save.body.provider.base_url, "https://sync.example/v1");
});

test("apply reports gateway unavailable errors clearly and redacts keys", async () => {
  const harness = createHarness({ adminThrow: new Error(JSON.stringify({ code: "gateway_not_ready", message: "Gateway is not ready" })) });
  await harness.invoke("sub2api:login", { email: "alice@example.com", password: "password-secret-987" });
  const result = await harness.invoke("sub2api:apply");
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "gateway_not_ready");
  assert.equal(result.error.category, "upstream");
  assert.match(result.error.message, /本地网关.*尚未就绪/);
  assert.ok(!JSON.stringify(result).includes("sk-live-secret-1234567890"));
});

test("main, preload and protocol expose only the safe Sub2API contract", () => {
  for (const channel of ["sub2api:state", "sub2api:set-base-url", "sub2api:login", "sub2api:key", "sub2api:models", "sub2api:balance", "sub2api:redeem", "sub2api:logout", "sub2api:apply"]) {
    assert.ok(mainText.includes("\"" + channel + "\""), "main missing IPC channel " + channel);
    assert.ok(preloadText.includes("\"" + channel + "\""), "preload missing IPC channel " + channel);
  }
  for (const method of ["state:", "setBaseUrl:", "login:", "ensureKey:", "syncModels:", "balance:", "redeem:", "logout:", "apply:"]) assert.ok(preloadText.includes(method), "preload missing " + method);
  assert.ok(mainText.includes("sub2apiBaseUrl: \"https://sub.svpai.net\""), "main default gateway URL missing");
  assert.ok(mainText.includes("registerSub2apiIpc();"), "sub2api IPC registration call missing");
  for (const name of ["Sub2apiApi", "Sub2apiClientState", "Sub2apiLoginResult", "Sub2apiKeyResult", "Sub2apiApplyResult", "Sub2apiSafeProvider"]) assert.ok(protocolText.includes("export type " + name), "protocol missing " + name);
  assert.ok(protocolText.includes("sub2apiBaseUrl?: string;"), "protocol AppSettings missing sub2apiBaseUrl");
  assert.ok(protocolText.includes("sub2api: Sub2apiApi;"), "DesktopApi missing sub2api");
  const safeProvider = protocolText.match(/export type Sub2apiSafeProvider = \{([\s\S]*?)\};/)?.[1] || "";
  assert.ok(safeProvider.length > 0);
  assert.ok(!/\bapi_key\s*:/.test(safeProvider), "Sub2apiSafeProvider must not declare a raw api_key field");
});
