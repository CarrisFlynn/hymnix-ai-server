/** Type declarations for diff.js. Keep in sync with the exports. */
export type DiffRow = { op: "-" | "+" | " "; text: string };
export type DiffResult = { lines: DiffRow[]; truncated: boolean; removed: number; added: number };
export type PreviewHunk = { path: string; all?: boolean } & DiffResult;
export type ApprovalPreview = { kind: "edit" | "patch"; hidden: number; hunks: PreviewHunk[] };

export declare function diffLines(before: unknown, after: unknown, options?: { max?: number; context?: number }): DiffResult;
export declare function approvalPreview(tool: unknown, args: unknown, options?: { max?: number; context?: number }): ApprovalPreview | null;
export declare function previewText(preview: ApprovalPreview | null | undefined, limit?: number): string;
