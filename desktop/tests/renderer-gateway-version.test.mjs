import { test } from "node:test";
import assert from "node:assert/strict";
import { gatewayCompatible } from "../src/renderer/lib/gateway-version.js";

test("renderer gatewayCompatible compares major.minor and accepts missing versions", () => {
  assert.equal(gatewayCompatible("1.7.9", "1.7.0"), true);
  assert.equal(gatewayCompatible("2.0.0", "1.7.0"), false);
  assert.equal(gatewayCompatible("1.6.9", "1.7.0"), false);
  assert.equal(gatewayCompatible("", "1.7.0"), true);
  assert.equal(gatewayCompatible(undefined, "1.7.0"), true);
  assert.equal(gatewayCompatible(17, "1.7.0"), true);
});
