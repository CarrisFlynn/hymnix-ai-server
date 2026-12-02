import { closeAgent, emptyAgents, listAgents, spawnAgent } from "../../src/renderer/lib/agents.js";

// agent.list now reports whether each agent is working, and agent.close refuses one that
// is: deleting the record while the run continued left its answer with nowhere to go.

let agents = spawnAgent(emptyAgents(), "alpha").agents;
agents = spawnAgent(agents, "beta").agents;

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const idle = listAgents(agents);
check("an idle agent says so", idle.every((row) => row.running === false), JSON.stringify(idle.map((row) => row.running)));
const busy = listAgents(agents, new Set(["alpha"]));
check("a working agent says so", busy.find((row) => row.name === "alpha").running === true, JSON.stringify(busy));
check("the other one stays idle", busy.find((row) => row.name === "beta").running === false);

const refused = closeAgent(agents, "alpha", new Set(["alpha"]));
check("closing a working agent is refused", refused.error === "agent_running", String(refused.error));
check("and nothing was removed", refused.agents === undefined);

console.log("AGENTSTATE " + JSON.stringify({ ok: problems.length === 0, problems, refused: String(refused.error) }));
process.exit(problems.length ? 1 : 0);
