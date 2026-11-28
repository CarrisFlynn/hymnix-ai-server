/** Type declarations for session-resume.js. Keep in sync with the exports. */
export type ResumeStorage = { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void };
export type ResumeMessage = { role?: string; content?: string; error?: string; stopped?: boolean; [key: string]: unknown };

export declare const LAST_SESSION_KEY: string;
export declare function rememberSession(storage: ResumeStorage | null | undefined, id: unknown): boolean;
export declare function lastSessionId(storage: ResumeStorage | null | undefined, sessions: readonly unknown[] | null | undefined): string | null;
export declare function recoverInterrupted<T extends ResumeMessage>(messages: readonly T[] | null | undefined): { messages: T[]; recovered: boolean };
