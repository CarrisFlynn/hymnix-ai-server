/** Type declarations for session-export.js. Keep in sync with the exports. */
export type ExportMessage = { role?: string; content?: string; at?: string; folded?: boolean; foldedCount?: number; error?: string };
export type ExportSession = { name?: string; model?: string; createdAt?: string; updatedAt?: string; messages?: ExportMessage[] };
export type ExportLabels = { user?: string; assistant?: string; folded?: string; exported?: string; model?: string; messages?: string; created?: string; updated?: string; error?: string; activity?: string };
export type ExportActivity = { title?: string; detail?: string; status?: string; durationMs?: number | null };
export declare function sessionToMarkdown(session: ExportSession | null | undefined, options?: { now?: Date | number; labels?: ExportLabels; activity?: ExportActivity[] }): string;
export declare function sessionToHtml(session: ExportSession | null | undefined, options?: { now?: Date | number; labels?: ExportLabels; activity?: ExportActivity[] }): string;
export declare function sessionToJson(session: ExportSession | null | undefined, options?: { now?: Date | number; activity?: ExportActivity[] }): string;
