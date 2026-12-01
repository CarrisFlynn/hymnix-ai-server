/** Type declarations for tool-failure.js. Keep in sync with the exports. */
export type ToolFailurePayload = { ok: false; error: string; code?: string; hint?: string };
export declare function toolFailurePayload(error: unknown, fallback?: string): ToolFailurePayload;
