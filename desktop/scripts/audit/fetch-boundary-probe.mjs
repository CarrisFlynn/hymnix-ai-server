import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";
import "../../src/main/agent-shell.ts";

// web.fetch keeps the first 256 KB inline. It used to slice by UTF-16 units, so a page
// of emoji could lose the other half of one character; the search preview and the file
// window learned this first, and all three share cutAtCharBoundary now.

const root = mkdtempSync(join(tmpdir(), "hymnix-fetch-probe-"));
configureTools(root);
process.env.HX_HTTP_ALLOW = "127.0.0.1";

// One ASCII character shifts every emoji, so the 256 KB cut lands between the two
// halves of one instead of on a boundary.
const body = "x" + "😀".repeat(150_000);
const server = createServer((request, response) => {
  response.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Content-Length": Buffer.byteLength(body) });
  response.end(body);
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const url = "http://127.0.0.1:" + server.address().port + "/wide";

const loneSurrogate = (text) => {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
    }
    if (code >= 0xdc00 && code <= 0xdfff) {
      const previous = text.charCodeAt(index - 1);
      if (!(previous >= 0xd800 && previous <= 0xdbff)) return true;
    }
  }
  return false;
};

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const fetched = await callLocalTool("web.fetch", { url });
const text = fetched.ok ? String(fetched.result.text || "") : "";
check("the fetch ran", fetched.ok, String(fetched.error));
check("the answer says it was cut", Boolean(fetched.ok) && fetched.result.truncated === true, String(fetched.ok && fetched.result.truncated));
check("no half character survives", fetched.ok && loneSurrogate(text) === false, String(text.length));
check("it is close to the 256 KB budget", text.length >= 262_142 && text.length <= 262_144, String(text.length));

server.close();
rmSync(root, { recursive: true, force: true });
console.log("FETCHBOUND " + JSON.stringify({ ok: problems.length === 0, problems, length: text.length }));
process.exit(problems.length ? 1 : 0);
