import { buildDiffReport } from "../../src/renderer/lib/diff-report.js";

// /diff used to call git diff once, which answers "since the last add": a user who had
// staged everything was told there were no changes. The report names both views.

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const clean = buildDiffReport({ working: { clean: true, files: 0 }, staged: { clean: true, files: 0 } });
const stagedOnly = buildDiffReport({ working: { clean: true, files: 0 }, staged: { clean: false, files: 1, added: 2, removed: 0, patch: "+a\n" } });
const both = buildDiffReport({ working: { clean: false, files: 1, added: 1, removed: 0, patch: "+w\n" }, staged: { clean: false, files: 1, added: 1, removed: 0, patch: "+s\n" } });

check("both empty is clean", /no uncommitted changes/.test(clean), clean);
check("a staged-only change is reported", /Diff \(staged\)/.test(stagedOnly), stagedOnly.replace(/\s+/g, " ").slice(0, 120));
check("and the working tree is not claimed", !/working tree/.test(stagedOnly), stagedOnly.replace(/\s+/g, " ").slice(0, 120));
check("two views are labelled apart", /working tree/.test(both) && /staged/.test(both), both.replace(/\s+/g, " ").slice(0, 160));
check("both patches are present", both.includes("+w") && both.includes("+s"), both.replace(/\s+/g, " ").slice(0, 160));

console.log("DIFFREPORT " + JSON.stringify({ ok: problems.length === 0, problems, clean, stagedOnly: stagedOnly.replace(/\s+/g, " ").slice(0, 90) }));
process.exit(problems.length ? 1 : 0);
