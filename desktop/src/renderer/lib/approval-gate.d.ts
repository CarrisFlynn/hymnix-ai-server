/** Type declarations for approval-gate.js. Keep in sync with the exports. */
export declare function needsApproval(name: string, defs: Array<{ name?: string; danger?: boolean }> | null | undefined, dangerSet: { has: (name: string) => boolean }): boolean;
