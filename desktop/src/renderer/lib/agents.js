/**
 * Named agents that keep their own conversation history.
 *
 * The transport is one non-streaming completion per message; this module only
 * owns the state transitions, so the renderer stays thin and the rules are
 * testable without a model.
 */

/** Enough for one full fan-out (8) plus what a conversation already delegated. */
const MAX_AGENTS = 12;
const MAX_MESSAGES = 40;
const MAX_TEXT = 8000;

/** Own-property lookup: __proto__ and constructor must not look like agents. */
function own(agents, name) {
  return agents && Object.prototype.hasOwnProperty.call(agents, name) ? agents[name] : undefined;
}

export function emptyAgents() {
  return {};
}

/** Create one named agent; returns a new map. Refuses duplicates and overflow. */
export function spawnAgent(agents, name, system = "", parent = "") {
  const id = String(name || "").trim().slice(0, 40);
  if (!id) return { error: "name_required" };
  if (Object.prototype.hasOwnProperty.call(agents, id)) return { error: "already_exists" };
  if (Object.keys(agents).length >= MAX_AGENTS) return { error: "too_many_agents" };
  return {
    agents: { ...agents, [id]: { name: id, parent: String(parent || "").slice(0, 40), system: String(system || "").slice(0, MAX_TEXT), messages: [], updatedAt: Date.now() } },
  };
}

/**
 * Append one exchange. A failed reply is stored with its error so the next send
 * still has the user's message in context instead of silently losing it.
 */
export function appendExchange(agents, name, userText, reply) {
  const agent = own(agents, name);
  if (!agent) return { error: "no_agent" };
  const messages = agent.messages.concat([{ role: "user", content: String(userText || "").slice(0, MAX_TEXT) }]);
  if (reply && reply.ok) messages.push({ role: "assistant", content: String(reply.text || "").slice(0, MAX_TEXT) });
  return {
    agents: { ...agents, [name]: { ...agent, messages: messages.slice(-MAX_MESSAGES), updatedAt: Date.now(), lastError: reply && !reply.ok ? String(reply.error || "failed").slice(0, 200) : "" } },
  };
}

/** The wire messages for one call: system prompt (if any) plus the transcript. */
export function wireMessages(agent) {
  const list = [];
  if (agent.system) list.push({ role: "system", content: agent.system });
  return list.concat(agent.messages);
}

/**
 * Every agent, with whether it is working right now.
 *
 * The row used to describe only the transcript, so a model checking on a delegated
 * task saw the same list before and after agent.send and had to call agent.wait
 * blindly. running is the state the caller actually needs.
 */
export function listAgents(agents, running = new Set()) {
  return Object.values(agents).map((agent) => ({
    name: agent.name,
    parent: agent.parent || "",
    messages: agent.messages.length,
    updatedAt: agent.updatedAt,
    lastError: agent.lastError || "",
    running: running.has(agent.name),
  }));
}

export function closeAgent(agents, name, running = new Set()) {
  if (!own(agents, name)) return { error: "no_agent" };
  // Closing a working agent would delete the record while its run kept going: the
  // answer would arrive for nobody. Stop it first, then close it.
  if (running.has(name)) return { error: "agent_running" };
  const next = { ...agents };
  delete next[name];
  return { agents: next };
}

/** Depth-first rows: a child follows its parent, indented by depth. */
export function treeRows(agents) {
  // Null prototype: an agent may legitimately be named __proto__ or constructor,
  // and a plain {} would resolve those keys through the prototype chain.
  const byParent = Object.create(null);
  for (const agent of Object.values(agents)) {
    const key = agent.parent && own(agents, agent.parent) ? agent.parent : "";
    (byParent[key] = byParent[key] || []).push(agent);
  }
  const rows = [];
  const walk = (parent, depth) => {
    for (const agent of (own(byParent, parent) || []).sort((left, right) => left.name.localeCompare(right.name))) {
      rows.push({ ...agent, depth, children: (own(byParent, agent.name) || []).length });
      walk(agent.name, depth + 1);
    }
  };
  walk("", 0);
  return rows;
}

/** Slash path from the root, e.g. lead/reviewer/checker, the way DSH names agents. */
export function agentPath(agents, name) {
  const parts = [];
  let current = own(agents, name);
  let guard = 0;
  while (current && guard < 20) {
    parts.unshift(current.name);
    current = current.parent ? own(agents, current.parent) : undefined;
    guard += 1;
  }
  return parts.join("/");
}

/**
 * One call that runs several agents at once.
 *
 * Sequentially delegating to three agents costs three turns of waiting; the point of
 * separate agents is that they do not queue behind each other. This normalises the
 * request list (bounded, named, no duplicates) and summarises the answers so the
 * caller gets one result object instead of a fan of separate waits.
 */
export const FANOUT_LIMIT = 8;
/** How many runs may be in flight at once unless the caller says otherwise. */
export const FANOUT_PARALLEL = 3;

export function normalizeFanout(raw, options = {}) {
  const rows = Array.isArray(raw) ? raw : [];
  const seen = new Set();
  const tasks = [];
  for (const [index, row] of rows.entries()) {
    const task = String(row && typeof row === "object" ? row.task : row || "").trim().slice(0, 8000);
    if (!task) continue;
    const name = String(row && typeof row === "object" ? row.name || "" : "").trim().slice(0, 40) || "agent-" + (index + 1);
    if (seen.has(name)) return { error: "duplicate_name", name };
    seen.add(name);
    tasks.push({ name, task });
  }
  if (!tasks.length) return { error: "tasks_required" };
  if (tasks.length > FANOUT_LIMIT) return { error: "too_many_tasks", limit: FANOUT_LIMIT };
  // Eight requests at one local model is a stampede, not parallelism: the window is
  // capped unless the caller asks for more.
  const maxParallel = Math.min(Math.max(Math.floor(Number(options && options.maxParallel) || FANOUT_PARALLEL), 1), FANOUT_LIMIT);
  return { tasks, maxParallel };
}

/** One result object: how many answered, and each answer in one line of detail. */
export function summarizeFanout(results) {
  const rows = Array.isArray(results) ? results : [];
  const answered = rows.filter((row) => row && row.status === "done").length;
  return {
    ok: answered === rows.length && rows.length > 0,
    answered,
    total: rows.length,
    results: rows.map((row) => ({
      name: String(row && row.name || ""),
      status: String(row && row.status || "unknown"),
      text: String((row && row.text) || "").slice(0, 8000),
      ...(row && row.error ? { error: String(row.error) } : {}),
    })),
  };
}

/**
 * Run an async worker over items with a bounded number in flight.
 *
 * Order is the caller's order, not the finishing order, because the answers belong to
 * the tasks. This exists so a fan-out cannot turn into a burst against one model.
 */
export async function mapWithLimit(items, limit, worker) {
  const rows = Array.isArray(items) ? items : [];
  const width = Math.min(Math.max(1, Math.floor(Number(limit) || 1)), Math.max(1, rows.length));
  const results = new Array(rows.length);
  let next = 0;
  const pump = async () => {
    while (true) {
      const index = next;
      next += 1;
      if (index >= rows.length) return;
      results[index] = await worker(rows[index], index);
    }
  };
  await Promise.all(Array.from({ length: width }, () => pump()));
  return results;
}
