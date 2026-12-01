/** Type declarations for skill-catalog.js. Keep in sync with the exports. */
export declare const SKILL_CATALOG_TAG: string;
export declare const SKILL_CATALOG_MAX_ENTRIES: number;
export declare const SKILL_CATALOG_MAX_DESCRIPTION: number;
export declare const SKILL_CATALOG_MAX_CHARS: number;
export type SkillSummaryLike = { id?: string; name?: string; description?: string };
export declare function buildSkillCatalog(skills: SkillSummaryLike[] | null | undefined): string;
export declare function hasSkillCatalog(text: string): boolean;
