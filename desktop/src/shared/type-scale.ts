/** Type sizes are user preferences; these are the accepted ranges and defaults. */
export const FONT_SIZE_RANGES = {
  content: { min: 10, max: 22, fallback: 14 },
  code: { min: 10, max: 16, fallback: 11 },
  terminal: { min: 10, max: 20, fallback: 13 },
} as const;

export type FontRole = keyof typeof FONT_SIZE_RANGES;

/** Round to whole pixels inside the role's range; a junk value becomes the default. */
export function clampFontSize(role: FontRole, value: unknown): number {
  const { min, max, fallback } = FONT_SIZE_RANGES[role];
  // Number(null) and Number("") are 0, which would silently mean "10px" instead of
  // "not set"; a missing value keeps the default.
  if (value === null || value === undefined || value === "") return fallback;
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.round(number)));
}
