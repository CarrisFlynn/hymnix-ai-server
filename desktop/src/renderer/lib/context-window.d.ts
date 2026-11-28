/** Type declarations for context-window.js. Keep in sync with the exports. */
export declare const CONTEXT_BUDGET_TOKENS: number;
export declare const CONTEXT_BUDGET_MIN: number;
export declare const CONTEXT_BUDGET_MAX: number;
export declare const CONTEXT_BUDGET_SHARE: number;
export declare function contextBudgetFor(contextLength: unknown, options?: { min?: number; max?: number; share?: number }): number;
