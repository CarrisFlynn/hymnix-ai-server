import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// The registry is part of the verification. A probe file that no round registered never
// runs, and a green gate says nothing about it; this reads the list the runner actually
// uses and compares it with the files on disk.

const here = dirname(fileURLToPath(import.meta.url));
const files = readdirSync(here).filter((name) => name.endsWith("-probe.mjs")).sort();
const source = readFileSync(join(here, "run-all.mjs"), "utf8");
const block = source.slice(source.indexOf("const ASSERTING = ["), source.indexOf("];", source.indexOf("const ASSERTING = [")));
const listed = [...block.matchAll(/"([^"]+\.mjs)"/g)].map((match) => match[1]);
const fastBlock = source.slice(source.indexOf("const FAST = ["), source.indexOf("];", source.indexOf("const FAST = [")));
const fast = [...fastBlock.matchAll(/"([^"]+\.mjs)"/g)].map((match) => match[1]);

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const unregistered = files.filter((name) => !listed.includes(name));
const missing = listed.filter((name) => !files.includes(name));
const fastNotListed = fast.filter((name) => !listed.includes(name));

check("every probe file is registered", unregistered.length === 0, unregistered.join(", "));
check("every registered probe has a file", missing.length === 0, missing.join(", "));
check("every fast probe is also in the full list", fastNotListed.length === 0, fastNotListed.join(", "));
check("the list is not empty", files.length > 10, String(files.length));

console.log("REGISTRY " + JSON.stringify({ ok: problems.length === 0, problems, files: files.length, listed: listed.length, fast: fast.length }));
process.exit(problems.length ? 1 : 0);
