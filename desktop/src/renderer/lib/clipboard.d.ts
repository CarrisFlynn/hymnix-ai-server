export interface CopyTextClipboard { writeText?: (text: string) => Promise<void>; }
export interface CopyTextDocument { body?: { appendChild(node: unknown): void } | null; createElement?: (tag: string) => { value?: string; style?: Record<string, string>; setAttribute?: (name: string, value: string) => void; select?: () => void; remove?: () => void }; execCommand?: (command: string) => boolean; }
export interface CopyTextOptions { clipboard?: CopyTextClipboard | null; document?: CopyTextDocument | null; }
export function copyText(text: string, options?: CopyTextOptions): Promise<boolean>;
