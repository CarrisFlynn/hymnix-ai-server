import { test } from "node:test";
import assert from "node:assert/strict";
import { buildStars, energyFor, fillBackgroundFor, knobLeft, particleCountFor, speedFor, starTiming, valueColorFor } from "../src/renderer/effort-slider.ts";

test("energy only starts at the second stop, as the plugin does", () => {
  assert.equal(energyFor(0), 0);
  assert.equal(energyFor(1 / 3), 0);
  assert.ok(Math.abs(energyFor(2 / 3) - 0.5) < 1e-6, "half lit at the third stop");
  assert.ok(Math.abs(energyFor(1) - 1) < 1e-6);
});

test("the fill starts blue and ends at the current colour", () => {
  const low = fillBackgroundFor(0);
  const high = fillBackgroundFor(2 / 3);
  assert.match(low, /rgb\(77, 147, 248\), rgb\(77, 147, 248\)/);
  assert.match(high, /rgb\(77, 147, 248\), rgb\(147, 51, 234\)/);
  assert.notEqual(low, high);
});

test("the label is grey when there is nothing to say", () => {
  assert.equal(valueColorFor(0, false), "");
  assert.notEqual(valueColorFor(0), "");
});

test("particles appear only past the energy threshold and get faster to the right", () => {
  assert.equal(particleCountFor(1 / 3), 0);
  assert.ok(particleCountFor(2 / 3) > 0);
  assert.equal(particleCountFor(1), 22);
  assert.ok(speedFor(1) > speedFor(2 / 3));
  assert.ok(speedFor(0) >= 0.55);
});

test("the star layout is deterministic and spread over the height", () => {
  const a = buildStars();
  const b = buildStars();
  assert.deepEqual(a, b, "a re-render must not shuffle the stars");
  assert.equal(a.length, 22);
  assert.ok(new Set(a.map((star) => star.top)).size > 15, "stars must not stack on one line");
  const timing = starTiming(a[0], 1);
  assert.ok(timing.duration > 0.2);
  assert.ok(timing.delay <= 0, "a negative delay starts the star mid-flight");
});

test("the knob centre stays one radius inside each end", () => {
  assert.match(knobLeft(0), /^calc\(15px \+ \(100% - 30px\) \* 0\.0000\)$/);
  assert.match(knobLeft(1), /1\.0000/);
});
