/** Type declarations for retry.js. Keep in sync with the exports. */
export type RetryPlan = { retry: boolean; delayMs: number; reason: string };
export declare const RETRY_MAX: number;
export declare const RETRY_BASE_MS: number;
export declare const RETRY_CAP_MS: number;
export declare function retryAfterFromError(error: unknown): number;
export declare function retryPlan(input?: { error?: unknown; attempt?: number; maxRetries?: number; baseDelayMs?: number; capMs?: number; retryAfterMs?: number }): RetryPlan;
export declare function shouldRetryStream(input?: { error?: unknown; attempt?: number; produced?: boolean; maxRetries?: number }): RetryPlan;
export declare function wait(ms: unknown): Promise<void>;
