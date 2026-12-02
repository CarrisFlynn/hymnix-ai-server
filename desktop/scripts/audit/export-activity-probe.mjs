import { sessionToMarkdown } from "../../src/renderer/lib/session-export.js";

// A shared transcript used to list only what was said. The export now carries a
// "Tool activity" section, so a reader can see what was read, run or written.

const session = {
  name: "Export probe",
  model: "m",
  createdAt: "2026-12-02T00:00:00.000Z",
  messages: [{ role: "user", content: "hi" }, { role: "assistant", content: "ok" }],
};

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const plain = sessionToMarkdown(session, { now: new Date("2026-12-02T01:00:00.000Z") });
const withActivity = sessionToMarkdown(session, {
  now: new Date("2026-12-02T01:00:00.000Z"),
  activity: [
    { title: "shell.run", detail: "npm test", status: "ok", durationMs: 900 },
    { title: "fs.edit", detail: "src/app.ts", status: "error", durationMs: null },
  ],
});

check("a plain export has no activity section", !/Tool activity/.test(plain));
check("the section exists when there is activity", /## Tool activity/.test(withActivity));
check("the command is named", withActivity.includes("shell.run") && withActivity.includes("npm test"));
check("the time is kept", withActivity.includes("(900 ms)"));
check("the failure is not hidden", withActivity.includes("[error]"));
check("the conversation is still there", withActivity.includes("# Export probe") && withActivity.includes("ok"));

console.log("EXPORTACTIVITY " + JSON.stringify({ ok: problems.length === 0, problems, tail: withActivity.trimEnd().split("\n").slice(-4) }));
process.exit(problems.length ? 1 : 0);
