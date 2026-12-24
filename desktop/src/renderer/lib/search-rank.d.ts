/**
 * Type declarations for `search-rank.js`. The renderer runs with `allowJs: false`,
 * so the framework-free ranking helper needs a hand-written surface. Keep this
 * file in sync with the exports in `search-rank.js`; `tests/search-rank.test.mjs`
 * pins the runtime behaviour.
 */

/** A property name on the item, or a getter returning the text to search. */
export type RankSearchField<T> = keyof T | string | ((item: T) => unknown);

export interface RankSearchOptions<T = unknown> {
  /** Primary (title) field name or getter. Defaults to "label". */
  labelField?: RankSearchField<T>;
  /** Secondary (subtitle) field name or getter. Defaults to "detail"; pass null or false to disable it. */
  detailField?: RankSearchField<T> | null | false;
  /** Weight of subtitle scores relative to title scores. Defaults to 0.7. */
  detailWeight?: number;
  /** Maximum number of hits to return. Defaults to all matches. */
  limit?: number;
}

export interface RankSearchHit<T = unknown> {
  /** The original item, untouched. */
  item: T;
  /** Relative score; higher is better. Equal scores keep the input order. */
  score: number;
  /** 0-based position of the item in the input array. */
  index: number;
}

/**
 * Rank `items` for `query`: NFKC/lowercase/diacritic-insensitive, whitespace-tokenized
 * with AND semantics across terms, scored on the ladder exact > prefix > word start >
 * substring > subsequence, and stably sorted by score. An empty query returns every
 * item in its original order with score 0.
 */
export declare function rankSearch<T>(
  query: string,
  items: readonly T[],
  options?: RankSearchOptions<T>,
): RankSearchHit<T>[];
