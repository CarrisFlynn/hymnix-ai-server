/** Type declarations for plan-store.js. Keep in sync with the exports. */
import type { PlanState } from "./plan.js";

/** The minimal storage surface the store needs; localStorage satisfies it. */
export type PlanStorage = { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void };

export declare const PLAN_STORE_KEY: string;
export declare const PLAN_STORE_LIMIT: number;
export declare const PLAN_STEP_LIMIT: number;
export declare const PLAN_STATUSES: string[];
export declare function sanitizePlan(raw: unknown, sessionId?: string): PlanState | null;
export declare function loadPlan(storage: PlanStorage | null | undefined, sessionId: string): PlanState | null;
export declare function savePlan(storage: PlanStorage | null | undefined, sessionId: string, plan: PlanState | null | undefined): PlanState | null;
export declare function forgetPlan(storage: PlanStorage | null | undefined, sessionId: string): boolean;
export declare function clearPlans(storage: PlanStorage | null | undefined): boolean;
