/** Type declarations for diff-report.js. Keep in sync with the exports. */
export type DiffView = { clean?: boolean; files?: number; added?: number; removed?: number; patch?: string; truncated?: boolean; patch_chars?: number };
export declare function buildDiffReport(input: { working?: DiffView | null; staged?: DiffView | null; limit?: number }): string;
