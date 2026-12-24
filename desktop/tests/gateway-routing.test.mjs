import test from "node:test";
import assert from "node:assert/strict";
import { assertSafeSecretUrl, isLoopbackHostname, isLoopbackUrl, resolveTurnTarget } from "../src/main/providers.ts";

const context = (overrides = {}) => {
  const calls = { key: 0 };
  return {
    calls,
    ctx: {
      ownGatewayBase: "http://127.0.0.1:11435",
      ollamaBaseUrl: "http://127.0.0.1:11434",
      getLocalApiKey: () => { calls.key += 1; return "local-gateway-secret"; },
      ...overrides,
    },
  };
};

test("local turns go straight to Ollama and never need the gateway key", () => {
  const { ctx, calls } = context();
  const target = resolveTurnTarget({ target: "local", baseUrl: "http://127.0.0.1:11435", apiKey: "", model: "qwen3:8b", kind: "openai" }, ctx);
  assert.equal(target.route, "ollama");
  assert.equal(target.kind, "ollama");
  assert.equal(target.baseUrl, "http://127.0.0.1:11434");
  assert.equal(target.apiKey, "");
  assert.equal(calls.key, 0, "local mode must not read the local gateway key");
});

test("keyless OpenAI-compatible providers use the provider adapter, not our gateway", () => {
  for (const baseUrl of ["http://127.0.0.1:8000/v1", "https://api.example.com/v1", "https://api.example.com"]) {
    const { ctx, calls } = context();
    const target = resolveTurnTarget({ target: "cloud", baseUrl, apiKey: "", model: "m", kind: "openai" }, ctx);
    assert.equal(target.route, "provider", baseUrl);
    assert.equal(target.apiKey, "", baseUrl);
    assert.equal(target.baseUrl, baseUrl);
    assert.equal(calls.key, 0, "a keyless cloud target must never borrow localApiKey");
  }
});

test("a cloud provider pointed at our own gateway origin does not receive the local key", () => {
  const { ctx, calls } = context();
  const target = resolveTurnTarget({ target: "cloud", baseUrl: "http://127.0.0.1:11435", apiKey: "", model: "m", kind: "openai" }, ctx);
  assert.equal(target.route, "provider");
  assert.equal(target.apiKey, "");
  assert.equal(calls.key, 0);
});

test("remote turns use the remote gateway with the guest token", () => {
  const { ctx, calls } = context();
  const target = resolveTurnTarget({ target: "remote", baseUrl: "https://friend.example.com", apiKey: "guest-token", model: "m", kind: "openai" }, ctx);
  assert.equal(target.route, "gateway");
  assert.equal(target.target, "remote");
  assert.equal(target.baseUrl, "https://friend.example.com");
  assert.equal(target.apiKey, "guest-token");
  assert.equal(target.ownGateway, false);
  assert.equal(calls.key, 0, "remote must never receive the local gateway key");
});

test("the legacy own-gateway address still maps to local Ollama", () => {
  const { ctx, calls } = context();
  const target = resolveTurnTarget({ baseUrl: "http://127.0.0.1:11435", apiKey: "", model: "qwen3:8b", kind: "openai" }, ctx);
  assert.equal(target.route, "ollama");
  assert.equal(target.apiKey, "");
  assert.equal(calls.key, 0);
});

test("legacy inference without target never borrows the local key for another origin", () => {
  const { ctx, calls } = context();
  const keyless = resolveTurnTarget({ baseUrl: "http://127.0.0.1:8000/v1", apiKey: "", model: "m", kind: "openai" }, ctx);
  assert.equal(keyless.route, "provider");
  assert.equal(keyless.apiKey, "");
  const keyed = resolveTurnTarget({ baseUrl: "https://api.example.com/v1", apiKey: "sk-user", model: "m", kind: "openai" }, ctx);
  assert.equal(keyed.route, "provider");
  assert.equal(keyed.apiKey, "sk-user");
  const ownKeyed = resolveTurnTarget({ baseUrl: "http://127.0.0.1:11435", apiKey: "typed-key", model: "m", kind: "openai" }, ctx);
  assert.equal(ownKeyed.route, "provider");
  assert.equal(ownKeyed.apiKey, "typed-key");
  assert.equal(calls.key, 0);
});

test("an explicit gateway target is limited to our own gateway and only there reads the key", () => {
  const { ctx, calls } = context();
  assert.throws(() => resolveTurnTarget({ target: "gateway", baseUrl: "http://127.0.0.1:9999", apiKey: "", model: "m" }, ctx), /gateway_target_not_own/);
  assert.equal(calls.key, 0);
  const own = resolveTurnTarget({ target: "gateway", baseUrl: "http://127.0.0.1:11435", apiKey: "", model: "m" }, ctx);
  assert.equal(own.route, "gateway");
  assert.equal(own.apiKey, "local-gateway-secret");
  assert.equal(calls.key, 1);
  const supplied = resolveTurnTarget({ target: "gateway", baseUrl: "http://127.0.0.1:11435", apiKey: "gw", model: "m" }, ctx);
  assert.equal(supplied.apiKey, "gw");
  assert.equal(calls.key, 1, "a supplied gateway key is used as-is");
});

test("an unknown target is rejected instead of silently guessed", () => {
  const { ctx } = context();
  assert.throws(() => resolveTurnTarget({ target: "internet", baseUrl: "https://api.example.com", model: "m" }, ctx), /invalid_turn_target/);
});

test("loopback detection uses the parsed hostname", () => {
  for (const host of ["127.0.0.1", "127.8.9.10", "localhost", "localhost.", "[::1]", "::1", "::ffff:127.0.0.1"]) assert.equal(isLoopbackHostname(host), true, host);
  for (const host of ["0.0.0.0", "api.example.com", "192.168.1.20", "localhost.evil.com", "128.0.0.1"]) assert.equal(isLoopbackHostname(host), false, host);
  assert.equal(isLoopbackUrl("http://[::1]:11435/health"), true);
  assert.equal(isLoopbackUrl("https://api.example.com"), false);
  assert.equal(isLoopbackUrl("not a url"), false);
});

test("a non-loopback plain-http URL is rejected when any secret is attached", () => {
  assert.throws(() => assertSafeSecretUrl("http://friend.example.com/connect", ["password"]), /plain http/);
  assert.throws(() => assertSafeSecretUrl("http://friend.example.com/connect", ["guest-token"]), /plain http/);
  assert.throws(() => assertSafeSecretUrl("http://user:pass@friend.example.com/connect", []), /plain http/);
  assert.throws(() => assertSafeSecretUrl("ftp://friend.example.com", ["x"]), /http/);
  assert.doesNotThrow(() => assertSafeSecretUrl("http://friend.example.com/connect", []));
  assert.doesNotThrow(() => assertSafeSecretUrl("http://friend.example.com/connect", [""]));
  assert.doesNotThrow(() => assertSafeSecretUrl("https://friend.example.com/connect", ["password"]));
  assert.doesNotThrow(() => assertSafeSecretUrl("http://127.0.0.1:11435/connect", ["password"]));
  assert.doesNotThrow(() => assertSafeSecretUrl("http://[::1]:11435/connect", ["token"]));
});
