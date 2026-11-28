/**
 * What a conversation costs, at a price the user declares.
 *
 * The app has no billing relationship with a provider, so it cannot know a price.
 * Inventing one would be worse than showing nothing: the setting is empty by
 * default, and until a person types their own price no cost appears anywhere. The
 * arithmetic is tokens (estimated, already labelled "~") times that price.
 */
export const COST_KEY = "hymnix.cost.v1";

/** Read the declared price per million tokens; 0 means "not set". */
export function readPricePerMillion(storage) {
  try {
    const raw = storage.getItem(COST_KEY);
    if (!raw) return 0;
    const parsed = JSON.parse(raw);
    const value = Number(parsed && parsed.perMillion);
    return Number.isFinite(value) && value > 0 && value <= 10_000 ? value : 0;
  } catch {
    return 0;
  }
}

/** Store a price; anything unusable clears it instead of keeping a wrong number. */
export function writePricePerMillion(storage, value) {
  const number = Number(value);
  const clean = Number.isFinite(number) && number > 0 && number <= 10_000 ? Math.round(number * 10000) / 10000 : 0;
  try {
    if (!clean) storage.removeItem(COST_KEY);
    else storage.setItem(COST_KEY, JSON.stringify({ perMillion: clean }));
    return clean;
  } catch {
    return 0;
  }
}

/** Cost in the currency the price was given in (USD by convention), or 0. */
export function costOf(tokens, perMillion) {
  const count = Math.max(0, Number(tokens) || 0);
  const price = Math.max(0, Number(perMillion) || 0);
  if (!count || !price) return 0;
  return (count / 1_000_000) * price;
}

/** Small numbers need more decimals than large ones; 0 means "not priced". */
export function formatCost(value) {
  const amount = Math.max(0, Number(value) || 0);
  if (!amount) return "";
  if (amount < 0.01) return "$" + amount.toFixed(4);
  if (amount < 1) return "$" + amount.toFixed(3);
  return "$" + amount.toFixed(2);
}
