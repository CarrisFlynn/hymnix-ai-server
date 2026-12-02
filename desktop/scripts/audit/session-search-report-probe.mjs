import { searchSessions } from "../../src/renderer/lib/session-view.js";

// session_search answered {total, sessions} and nothing about what it read, so an empty
// store and a 40-conversation miss looked identical. The answer says how many it searched
// and how many matched beyond the limit.

const session = (id, messages) => ({ id, name: id, updatedAt: "2026-12-02T00:00:00.000Z", messages });
const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const empty = searchSessions([], { query: "cors" });
check("an empty store says so", /no saved conversations/i.test(String(empty.note)), String(empty.note));

const miss = searchSessions([session("a", [{ role: "user", content: "hi" }])], { query: "cors" });
check("a miss reports the search size", miss.searched === 1 && /1 searched/.test(String(miss.note)), String(miss.note));

const many = Array.from({ length: 3 }, (_, index) => session("s" + index, [{ role: "user", content: "cors " + index }]));
const cut = searchSessions(many, { query: "cors", limit: 1 });
check("a cut list says what is left", cut.total === 3 && cut.omitted === 2 && /2 more conversations/.test(String(cut.note)), String(cut.note));

console.log("SESSIONSEARCH " + JSON.stringify({ ok: problems.length === 0, problems, empty: empty.note, miss: miss.note, cut: cut.note }));
process.exit(problems.length ? 1 : 0);
