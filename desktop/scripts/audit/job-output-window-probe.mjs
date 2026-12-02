import { sliceJobOutput } from "../../src/renderer/lib/jobs.js";

// job.output handed over only the tail, so the middle of a long log was unreachable.
// The window an offset asks for is now reported with its start/end/total.

const log = Array.from({ length: 300 }, (_, index) => "line " + index).join("\n");
const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const tail = sliceJobOutput(log, { maxChars: 400 });
check("the default is the tail", tail.text === log.slice(-400) && tail.end === log.length, String(tail.text.length));
check("it says how much it left out", tail.truncated === true && tail.start > 0, String(tail.start));

const middle = sliceJobOutput(log, { offset: 400, maxChars: 400 });
check("an offset reads the middle", middle.text === log.slice(400, 800), String(middle.start) + "-" + String(middle.end));
check("with its own window bounds", middle.start === 400 && middle.end === 800, String(middle.start) + "-" + String(middle.end));

const small = sliceJobOutput("done", {});
check("a short log is whole", small.text === "done" && small.truncated === false && small.total === 4);

console.log("JOBWINDOW " + JSON.stringify({ ok: problems.length === 0, problems, total: middle.total, window: [middle.start, middle.end] }));
process.exit(problems.length ? 1 : 0);
