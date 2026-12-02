import { callLocalTool } from "../../src/main/agent-tools.ts";

// sysinfo used require("node:os") inside its handler: fine in the packaged CJS main
// process, a ReferenceError under the ESM test runner. It imports statically now, so
// the machine can actually be described to a caller and to a test.

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const info = await callLocalTool("sysinfo", {});
check("the call answered", info.ok, String(info.error));
check("it names the platform", Boolean(info.ok) && info.result.platform === process.platform, JSON.stringify(info.ok && info.result.platform));
check("it counts the cpus", Boolean(info.ok) && Number(info.result.cpus) >= 1, JSON.stringify(info.ok && info.result.cpus));
check("it reports memory", Boolean(info.ok) && Number(info.result.totalMemGb) > 0, JSON.stringify(info.ok && info.result.totalMemGb));
check("it names the node version", Boolean(info.ok) && info.result.node === process.versions.node, JSON.stringify(info.ok && info.result.node));

console.log("SYSINFO " + JSON.stringify({ ok: problems.length === 0, problems, platform: info.ok ? info.result.platform : null, cpus: info.ok ? info.result.cpus : null }));
process.exit(problems.length ? 1 : 0);
