/** Type declarations for project-instructions.js. Keep in sync with the exports. */
export declare const INSTRUCTIONS_HEADING: string;
export type InstructionSetLike = { files?: Array<{ path?: string; text?: string }>; dropped?: string[]; truncated?: boolean };
export declare function buildInstructionsBlock(set: InstructionSetLike | null | undefined): string;
export declare function hasInstructionsBlock(text: string): boolean;
