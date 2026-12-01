/**
 * How big an image may be before it is sent to a model.
 *
 * read_image used to hand over the file exactly as it sat on disk: a 4K screenshot is
 * 3840x2160, which providers bill by pixels (Anthropic's ~1.15 megapixel tier and
 * 1568-pixel long edge are the numbers this uses) and which several routes refuse
 * outright. DSH's read_image normalizes a picture before the next request "so the model
 * need not create a thumbnail first"; this is the arithmetic behind the same idea,
 * kept pure so the numbers can be tested without a window.
 *
 * The rule is one uniform scale: the largest factor that satisfies both limits, never
 * enlarging. Shrinking by one factor keeps the picture's proportions, which matters
 * for a screenshot a model has to measure.
 */

export type PixelSize = { width: number; height: number };

export type FittedSize = {
  width: number;
  height: number;
  /** True when the source was larger than the limits. */
  scaled: boolean;
  /** The factor applied; 1 when nothing changed. */
  scale: number;
};

/** Longest edge sent to a model. */
export const IMAGE_MAX_EDGE = 1568;
/** Most pixels sent to a model (about 1.15 MP). */
export const IMAGE_MAX_PIXELS = 1_150_000;

/** The size to send, given what the file actually is. */
export function fitImageSize(size: PixelSize, maxEdge = IMAGE_MAX_EDGE, maxPixels = IMAGE_MAX_PIXELS): FittedSize {
  const width = Math.max(1, Math.floor(Number(size && size.width) || 0));
  const height = Math.max(1, Math.floor(Number(size && size.height) || 0));
  const edge = maxEdge > 0 ? maxEdge / Math.max(width, height) : 1;
  const pixels = maxPixels > 0 ? Math.sqrt(maxPixels / (width * height)) : 1;
  const scale = Math.min(1, edge, pixels);
  if (!(scale < 1)) return { width, height, scaled: false, scale: 1 };
  // Floor, then shave the longer edge until the pixel budget really holds: rounding
  // both sides up can cross it by a few pixels, and "about 1.15 MP" is not a budget.
  let target = { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) };
  while (maxPixels > 0 && target.width * target.height > maxPixels && (target.width > 1 || target.height > 1)) {
    if (target.width >= target.height && target.width > 1) target = { ...target, width: target.width - 1 };
    else target = { ...target, height: target.height - 1 };
  }
  return { width: target.width, height: target.height, scaled: true, scale };
}
