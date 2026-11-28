/** Type declarations for automation-run.js. Keep in sync with the exports. */
export type AutomationRunStatus = "sent" | "blocked" | "failed";
export type AutomationRunDecision = { report: AutomationRunStatus; detail: string };
export type AutomationRunRow = { at: number; status: AutomationRunStatus; detail: string };

export declare const AUTOMATION_WAIT_MS: number;
export declare function automationRunDecision(input: { hasModel?: boolean; model?: unknown; waitedMs?: number; waitMs?: number; error?: unknown } | null | undefined): AutomationRunDecision | null;
export declare function automationRunLabel(status: unknown): string;
export declare function recentRuns(runs: readonly unknown[] | null | undefined, limit?: number): AutomationRunRow[];
