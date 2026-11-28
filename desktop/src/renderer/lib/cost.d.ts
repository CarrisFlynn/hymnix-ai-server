/** Type declarations for cost.js. Keep in sync with the exports. */
export declare const COST_KEY: string;
export declare function readPricePerMillion(storage: { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void } | null | undefined): number;
export declare function writePricePerMillion(storage: { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void } | null | undefined, value: unknown): number;
export declare function costOf(tokens: unknown, perMillion: unknown): number;
export declare function formatCost(value: unknown): string;
