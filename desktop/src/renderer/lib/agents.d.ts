export type AgentRecord = { name: string; parent?: string; system: string; messages: { role: string; content: string }[]; updatedAt: number; lastError?: string };
export type AgentMap = Record<string, AgentRecord>;
export declare function emptyAgents(): AgentMap;
export declare function spawnAgent(agents: AgentMap, name: string, system?: string, parent?: string): { agents?: AgentMap; error?: string };
export declare function appendExchange(agents: AgentMap, name: string, userText: string, reply: { ok: boolean; text?: string; error?: string }): { agents?: AgentMap; error?: string };
export declare function wireMessages(agent: AgentRecord): { role: string; content: string }[];
export declare function listAgents(agents: AgentMap, running?: Set<string>): { name: string; parent: string; messages: number; updatedAt: number; lastError: string; running: boolean }[];
export declare function closeAgent(agents: AgentMap, name: string, running?: Set<string>): { agents?: AgentMap; error?: string };
export declare function treeRows(agents: AgentMap): (AgentRecord & { depth: number; children: number })[];
export declare function agentPath(agents: AgentMap, name: string): string;

export declare const FANOUT_LIMIT: number;
export declare const FANOUT_PARALLEL: number;
export declare function mapWithLimit<T, R>(items: readonly T[] | null | undefined, limit: number, worker: (item: T, index: number) => Promise<R>): Promise<R[]>;
export declare function normalizeFanout(raw: unknown, options?: { maxParallel?: number }): { tasks?: Array<{ name: string; task: string }>; maxParallel?: number; error?: string; name?: string; limit?: number };
export declare function summarizeFanout(results: unknown): { ok: boolean; answered: number; total: number; results: Array<{ name: string; status: string; text: string; error?: string }> };
