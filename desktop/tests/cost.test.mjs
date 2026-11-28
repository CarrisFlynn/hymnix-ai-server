import { test } from "node:test";
import assert from "node:assert/strict";
import { COST_KEY, costOf, formatCost, readPricePerMillion, writePricePerMillion } from "../src/renderer/lib/cost.js";

function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: (key) => { map.delete(key); },
  };
}

test("a conversation costs tokens times the declared price, nothing more", () => {
  assert.equal(costOf(1_000_000, 3), 3);
  assert.equal(costOf(500_000, 3), 1.5);
  assert.equal(costOf(34_200, 0.5), 0.0171);
});

test("no price or no tokens means no cost, never NaN", () => {
  assert.equal(costOf(1000, 0), 0);
  assert.equal(costOf(0, 5), 0);
  assert.equal(costOf("nonsense", "nonsense"), 0);
  assert.equal(costOf(-5, 3), 0);
  assert.equal(formatCost(0), "");
  assert.equal(formatCost(null), "");
});

test("costs stay readable at both ends", () => {
  assert.equal(formatCost(0.00041), "$0.0004");
  assert.equal(formatCost(0.0171), "$0.017");
  assert.equal(formatCost(1.5), "$1.50");
  assert.equal(formatCost(12.345), "$12.35");
});

test("a price is stored, cleaned and cleared", () => {
  const storage = fakeStorage();
  assert.equal(readPricePerMillion(storage), 0, "nothing set means no cost shown");
  assert.equal(writePricePerMillion(storage, "3.5"), 3.5);
  assert.equal(readPricePerMillion(storage), 3.5);
  assert.ok(storage.map.get(COST_KEY).includes("3.5"));
  assert.equal(writePricePerMillion(storage, 0), 0);
  assert.equal(storage.map.has(COST_KEY), false, "clearing removes the key instead of storing zero");
  assert.equal(writePricePerMillion(storage, -2), 0);
  assert.equal(writePricePerMillion(storage, "abc"), 0);
  assert.equal(writePricePerMillion(storage, 99_999), 0, "an absurd price is refused");
});

test("unreadable storage never invents a price", () => {
  const broken = fakeStorage({ [COST_KEY]: "{not json" });
  assert.equal(readPricePerMillion(broken), 0);
  const throwing = { getItem() { throw new Error("denied"); }, setItem() { throw new Error("quota"); }, removeItem() { throw new Error("denied"); } };
  assert.equal(readPricePerMillion(throwing), 0);
  assert.equal(writePricePerMillion(throwing, 2), 0);
});
