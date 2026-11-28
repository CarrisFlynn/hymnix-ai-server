/** Type declarations for pty-session.js. Keep in sync with the exports. */
export type PtySessionStorage = { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void };
export type StoredPtySession = { id: string; profile: string };
export type LivePtySession = { id: string; profile?: string; cwd?: string; startedAt?: number };

export declare const PTY_SESSION_KEY: string;
export declare const PTY_ID_PATTERN: RegExp;
export declare function readPtySession(storage: PtySessionStorage | null | undefined): StoredPtySession | null;
export declare function writePtySession(storage: PtySessionStorage | null | undefined, session: { id?: unknown; profile?: unknown } | null | undefined): boolean;
export declare function clearPtySession(storage: PtySessionStorage | null | undefined): boolean;
export declare function reattachable(liveSessions: readonly LivePtySession[] | null | undefined, stored: StoredPtySession | null | undefined): { id: string; profile: string } | null;
