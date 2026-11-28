/** Type declarations for usage.js. Keep in sync with the exports. */
export type SessionUsage = { prompts: number; replies: number; tokens: number };
export type UsageTotals = { count: number; prompts: number; replies: number; tokens: number };
export declare function sessionUsage(messages: readonly unknown[] | null | undefined): SessionUsage;
export declare function usageTotals(sessions: readonly unknown[] | null | undefined): UsageTotals;
export declare function formatTokenCount(value: unknown): string;
