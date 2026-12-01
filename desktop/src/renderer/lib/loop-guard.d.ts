/** Type declarations for loop-guard.js. Keep in sync with the exports. */
export declare const REPEAT_THRESHOLDS: number[];
export declare const REPEAT_EXCLUDE: string[];
export declare const ARGUMENTS_PREVIEW_CHARS: number;
export type RepeatVerdict = { repeats: number; reminder: string | null };
export declare function canonicalArguments(raw: unknown): string;
export declare function repeatReminder(input?: { tool?: string; repeats?: number; arguments?: string; previewChars?: number }): string;
export declare class RepeatGuard {
  constructor(options?: { thresholds?: number[]; exclude?: string[]; previewChars?: number });
  thresholds: number[];
  exclude: Set<string>;
  previewChars: number;
  observe(tool: string, rawArguments: unknown): RepeatVerdict;
  reset(): void;
}
