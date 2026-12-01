import { test } from "node:test";
import assert from "node:assert/strict";
import { fitImageSize, IMAGE_MAX_EDGE, IMAGE_MAX_PIXELS } from "../src/main/image-fit.ts";

/**
 * The arithmetic behind read_image's downscale.
 *
 * DSH's read_image normalizes a picture before the next request so the model need not
 * create a thumbnail; Orbit used to send the file as it sat on disk, which for a 4K
 * screenshot is 3840x2160 — billed by pixels and refused by some routes. These cases
 * pin the limits, the single uniform factor, and that nothing smaller is ever enlarged.
 */

test("a picture inside both limits is left alone", () => {
  const fit = fitImageSize({ width: 1024, height: 1024 });
  assert.deepEqual(fit, { width: 1024, height: 1024, scaled: false, scale: 1 });
});

test("a 4K screenshot is scaled until both limits hold", () => {
  const fit = fitImageSize({ width: 3840, height: 2160 });
  assert.equal(fit.scaled, true);
  assert.ok(fit.width <= IMAGE_MAX_EDGE, "the long edge never exceeds the limit: " + fit.width);
  assert.ok(fit.width * fit.height <= IMAGE_MAX_PIXELS, "the pixel budget binds first for a 4K frame: " + fit.width + "x" + fit.height);
  assert.ok(Math.abs(fit.width / fit.height - 3840 / 2160) < 0.002, "proportions survive");
});

test("portrait keeps its proportions", () => {
  const fit = fitImageSize({ width: 2160, height: 3840 });
  assert.ok(fit.height <= IMAGE_MAX_EDGE, String(fit.height));
  assert.ok(fit.width * fit.height <= IMAGE_MAX_PIXELS, String(fit.width * fit.height));
  const ratio = fit.width / fit.height;
  const source = 2160 / 3840;
  assert.ok(Math.abs(ratio - source) < 0.002, ratio + " vs " + source);
});

test("a picture that is short but wide is bounded by pixels, not by the edge", () => {
  const fit = fitImageSize({ width: 4000, height: 400 });
  assert.equal(fit.scaled, true);
  assert.ok(fit.width * fit.height <= IMAGE_MAX_PIXELS, String(fit.width * fit.height));
  assert.ok(fit.width <= IMAGE_MAX_EDGE);
});

test("a picture under the edge but over the pixels is still scaled", () => {
  // 1500x1200 = 1.8 MP: inside 1568 on the long edge, outside 1.15 MP.
  const fit = fitImageSize({ width: 1500, height: 1200 });
  assert.equal(fit.scaled, true);
  assert.ok(fit.width * fit.height <= IMAGE_MAX_PIXELS);
  assert.ok(fit.width <= 1500 && fit.height <= 1200);
});

test("a tiny picture is never enlarged", () => {
  const fit = fitImageSize({ width: 32, height: 16 });
  assert.equal(fit.scaled, false);
  assert.deepEqual({ width: fit.width, height: fit.height }, { width: 32, height: 16 });
});

test("one pixel survives every limit", () => {
  const fit = fitImageSize({ width: 1, height: 1 });
  assert.equal(fit.scaled, false);
  const extreme = fitImageSize({ width: 1, height: 100000 });
  assert.ok(extreme.width >= 1 && extreme.height >= 1, JSON.stringify(extreme));
  assert.equal(extreme.height, IMAGE_MAX_EDGE);
});

test("broken sizes still answer a usable picture", () => {
  assert.deepEqual(fitImageSize({ width: 0, height: 0 }), { width: 1, height: 1, scaled: false, scale: 1 });
  const weird = fitImageSize({ width: Number.NaN, height: -4 });
  assert.equal(weird.width >= 1 && weird.height >= 1, true, JSON.stringify(weird));
});
