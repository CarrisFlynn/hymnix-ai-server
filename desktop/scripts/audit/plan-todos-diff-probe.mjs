import { todosDiff } from "../../src/renderer/lib/plan.js";

// todo_write normalises the list (30 kept, duplicates merged, blanks ignored) but used
// to answer with only the final count: a model that sent 35 saw 30 and no reason.

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const clean = todosDiff({ todos: ["a", "b", "c"] });
check("a clean list is whole", clean.given === 3 && clean.kept === 3 && clean.duplicates === 0 && clean.over === 0, JSON.stringify(clean));

const messy = todosDiff({ todos: ["a", "a", "", "b"] });
check("duplicates are counted", messy.duplicates === 1, JSON.stringify(messy));
check("blanks are counted", messy.blank === 1, JSON.stringify(messy));
check("and the kept count is honest", messy.kept === 2, JSON.stringify(messy));

const many = todosDiff({ todos: Array.from({ length: 34 }, (_, index) => "s" + index) });
check("the limit is reported", many.kept === 30 && many.over === 4, JSON.stringify(many));

console.log("TODODIFF " + JSON.stringify({ ok: problems.length === 0, problems, clean, messy, over: many.over }));
process.exit(problems.length ? 1 : 0);
