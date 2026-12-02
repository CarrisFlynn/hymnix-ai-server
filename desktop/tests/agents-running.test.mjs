import { test } from "node:test";
import assert from "node:assert/strict";
import { closeAgent, emptyAgents, listAgents, spawnAgent } from "../src/renderer/lib/agents.js";

/**
 * A delegated agent has a state, and the tools now say it.
 *
 * agent.list described only the transcript, so a model checking on a task saw the same
 * list before and after agent.send; and agent.close deleted a working agent, leaving
 * its answer to arrive for nobody.
 */

function two() {
  let agents = spawnAgent(emptyAgents(), "alpha").agents;
  agents = spawnAgent(agents, "beta", "be terse").agents;
  return agents;
}

test("the list says which agent is working", () => {
  const agents = two();
  const idle = listAgents(agents);
  assert.equal(idle.every((row) => row.running === false), true, JSON.stringify(idle));
  const busy = listAgents(agents, new Set(["alpha"]));
  assert.equal(busy.find((row) => row.name === "alpha").running, true);
  assert.equal(busy.find((row) => row.name === "beta").running, false);
});

test("a working agent is not closed", () => {
  const agents = two();
  const refused = closeAgent(agents, "alpha", new Set(["alpha"]));
  assert.equal(refused.error, "agent_running");
  assert.equal(refused.agents, undefined, "nothing was removed");
  const closed = closeAgent(agents, "alpha");
  assert.equal(Boolean(closed.agents), true);
  assert.equal(Object.keys(closed.agents).includes("alpha"), false);
});

test("closing an unknown agent is still no_agent", () => {
  assert.equal(closeAgent(two(), "ghost").error, "no_agent");
});
