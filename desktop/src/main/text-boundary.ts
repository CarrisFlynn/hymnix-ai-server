/**
 * Cutting text without damaging it.
 *
 * Every answer this app returns is text a model will read and quote. slice(0, cap)
 * counts UTF-16 units, so a cut can land between the two halves of an emoji (a lone
 * surrogate, which survives into JSON and logs as a replacement box) or right after
 * the base of a combining mark (which then renders on the next character). Both look
 * like corrupt data rather than a preview.
 *
 * DSH caps previews by bytes while preserving UTF-8 boundaries; this is the same
 * promise one level up, at the character.
 */

/** Combining marks, zero-width joiners and variation selectors belong to what precedes them. */
export const COMBINING = /[\u0300-\u036f\u1ab0-\u1aff\u20d0-\u20ff\ufe00-\ufe0f\u200d]/;

/** How many units to keep when a text has to be cut at \`cap\` units. */
export function cutAtCharBoundary(text: string, cap: number): number {
  if (text.length <= cap) return text.length;
  let cut = Math.max(cap, 0);
  const edge = text.charCodeAt(cut - 1);
  if (edge >= 0xd800 && edge <= 0xdbff) cut -= 1;
  while (cut > 0 && COMBINING.test(String.fromCharCode(text.charCodeAt(cut - 1)))) cut -= 1;
  // Rounding down can reach zero (a cap of one inside an emoji): nothing is better
  // than half a character, and the caller's cap is a budget, not a promise.
  return Math.max(cut, 0);
}
