/**
 * The reasoning slider, ported from dsh-codex-effort-slider 1.1.9 (MIT, Microqian2th).
 *
 * The geometry, the colour ramp, the energy threshold and the starfield are theirs;
 * this file only re-expresses them as pure functions so the renderer stays readable
 * and the maths can be tested without a DOM.
 *
 *   0 … 1/3   blue            the first level and the low half of the second
 *   1/3 … 2/3 blue → violet   the energy layer starts here
 *   2/3 … 1   violet → deep   the top of the range
 */

export const TRACK_HEIGHT = 28;
export const KNOB_SIZE = TRACK_HEIGHT;
export const KNOB_RADIUS = KNOB_SIZE / 2;

/** The plugin keeps the fill blue up to the second stop, then fades in violet. */
export const ENERGY_START = 1 / 3;
export const ENERGY_END = 2 / 3;

const COLOR_BLUE = [77, 147, 248] as const;
const COLOR_VIOLET = [147, 51, 234] as const;
const COLOR_DEEP = [76, 29, 149] as const;
/** Text needs a bright end: deep violet is unreadable on both themes. */
const COLOR_TEXT_VIOLET = [139, 92, 246] as const;

export const GOLDEN_RATIO = 0.6180339887498949;
export const STAR_COUNT = 22;
export const STARFIELD_DURATION_MEAN = 1.5;
export const STARFIELD_DURATION_SPREAD = 0.08;
export const STARFIELD_MIN = 0.5;

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

function rgbOf(color: readonly number[]): string {
  return "rgb(" + color[0] + ", " + color[1] + ", " + color[2] + ")";
}

function mixColor(from: readonly number[], to: readonly number[], t: number): number[] {
  return [0, 1, 2].map((index) => Math.round(from[index] + (to[index] - from[index]) * t));
}

/** The colour the fill reaches at this position. */
export function fillColorFor(pct: number): string {
  const t = clamp01(pct);
  if (t <= ENERGY_START) return rgbOf(COLOR_BLUE);
  if (t <= ENERGY_END) return rgbOf(mixColor(COLOR_BLUE, COLOR_VIOLET, (t - ENERGY_START) / (ENERGY_END - ENERGY_START)));
  return rgbOf(mixColor(COLOR_VIOLET, COLOR_DEEP, (t - ENERGY_END) / (1 - ENERGY_END)));
}

/** The fill always starts blue and ends at the current colour. */
export function fillBackgroundFor(pct: number): string {
  return "linear-gradient(90deg, " + rgbOf(COLOR_BLUE) + ", " + fillColorFor(pct) + ")";
}

/** Colour for the level's label. An unknown or off position gets "" — the page's own grey. */
export function valueColorFor(pct: number, known = true): string {
  if (!known) return "";
  const t = clamp01(pct);
  if (t <= ENERGY_START) return rgbOf(COLOR_BLUE);
  return rgbOf(mixColor(COLOR_BLUE, COLOR_TEXT_VIOLET, (t - ENERGY_START) / (1 - ENERGY_START)));
}

/** How lit the energy layer is: nothing until the violet starts, full at the top. */
export function energyFor(pct: number): number {
  return clamp01((clamp01(pct) - ENERGY_START) / (1 - ENERGY_START));
}

/** Particles move faster the further right the thumb is. */
export function speedFor(pct: number): number {
  return Math.min(2, Math.max(0.55, 3 * clamp01(pct) - 1));
}

export function particleCountFor(pct: number): number {
  return Math.round(energyFor(pct) * STAR_COUNT);
}

/** Deterministic pseudo-random so a re-render never shuffles the stars. */
export function starHash01(index: number, salt: number): number {
  const value = ((index + 1) * salt * 2654435761) % 4294967296;
  return ((value >>> 8) % 1000) / 1000;
}

export type Star = { index: number; top: number; phase: number; brightness: number };

const STAR_SLOTS = 24;
const MIN_HEIGHT_SLOTS = 3;

/** The same low-discrepancy layout the plugin builds, kept deterministic. */
export function buildStars(): Star[] {
  const phase: number[] = [];
  for (let index = 0; index < STAR_COUNT; index += 1) phase.push(((index + 1) * GOLDEN_RATIO) % 1);
  const order = phase.map((_, index) => index).sort((a, b) => phase[a] - phase[b]);

  let slots: number[] | null = null;
  for (let salt = 71; salt < 4000 && slots === null; salt += 1) {
    const ranked = phase.map((_, index) => index).sort((a, b) => {
      const ha = starHash01(a, salt);
      const hb = starHash01(b, salt);
      return ha === hb ? a - b : ha - hb;
    });
    const candidate = new Array<number>(STAR_COUNT);
    ranked.forEach((starIndex, rank) => { candidate[starIndex] = rank; });
    let ok = true;
    for (let k = 1; k < order.length && ok; k += 1) {
      const a = order[k - 1];
      const b = order[k];
      if (Math.abs(candidate[a] - candidate[b]) < MIN_HEIGHT_SLOTS) ok = false;
    }
    if (ok) slots = candidate;
  }
  if (!slots) slots = phase.map((_, index) => index);

  return phase.map((value, index) => ({
    index,
    top: (slots![index] / STAR_SLOTS) * 100,
    phase: value,
    brightness: STARFIELD_MIN + (1 - STARFIELD_MIN) * starHash01(index, 977),
  }));
}

/** Duration and negative delay for one star at the current position. */
export function starTiming(star: Star, pct: number): { duration: number; delay: number } {
  const speed = speedFor(pct);
  const jitter = 1 + (starHash01(star.index, 613) - 0.5) * 2 * STARFIELD_DURATION_SPREAD;
  const duration = (STARFIELD_DURATION_MEAN / speed) * jitter;
  return { duration: Math.max(0.2, duration), delay: -star.phase * duration };
}

/**
 * The knob's centre stays one radius in from each end, plus a hair of slack: sitting
 * exactly on the edge made it look like it was spilling out of the track on some
 * zoom levels and window widths.
 */
export const KNOB_INSET = KNOB_RADIUS + 1;

export function knobLeft(pct: number): string {
  const t = clamp01(pct);
  return "calc(" + KNOB_INSET + "px + (100% - " + KNOB_INSET * 2 + "px) * " + t.toFixed(4) + ")";
}
