/** Type declarations for compaction.js. Keep in sync with the exports. */
export type CompactMessage = { role: "user" | "assistant"; content: string; at?: string; folded?: boolean; foldedCount?: number; [key: string]: unknown };
export type CompactInfo = { requests: string[]; assistants: number; keptRecent: number; previous: string; heading: string; requestsLabel: string; dropped: string };
export type CompactOptions = { keepRecent?: number; budget?: number; now?: number; heading?: string; requestsLabel?: string; dropped?: string; format?: (info: CompactInfo) => string };

export declare const CONTEXT_BUDGET_TOKENS: number;
export declare const CONTEXT_KEEP_RECENT: number;
export declare function conversationTokens(messages: readonly unknown[] | null | undefined): number;
export declare function shouldCompact(messages: readonly unknown[] | null | undefined, options?: { keepRecent?: number; budget?: number }): boolean;
export declare function buildWire(messages: readonly unknown[] | null | undefined, systemPrompt?: string): Array<{ role: "system" | "user" | "assistant"; content: string }>;
export declare function forceCompact(messages: readonly CompactMessage[] | null | undefined, options?: CompactOptions): { messages: CompactMessage[]; folded: number; tokensBefore: number; tokensAfter: number };
export declare function compactConversation(messages: readonly CompactMessage[] | null | undefined, options?: CompactOptions): { messages: CompactMessage[]; folded: number; tokensBefore: number; tokensAfter: number };
