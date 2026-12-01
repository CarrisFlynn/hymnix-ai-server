import { _electron as electron } from "@playwright/test";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { rmSync } from "node:fs";

// A fetched docs page is mostly markup; handing it to a model spends the answer on tags.
// DSH's web_fetch renders HTML to markdown before returning it (dsh-tool-web: "HTML
// bodies are filtered and rendered to markdown; text bodies pass through"). This probe
// checks the real main-process fetch does the same: HTML becomes readable text, plain
// text is left exactly as it arrived.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-html-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
env.HX_HTTP_ALLOW = "127.0.0.1";

const html = '<!doctype html><html><head><title>HTML Probe</title><style>body{color:red}</style></head><body>'
  + '<nav><a href="/a">Home</a></nav><h1>Heading</h1>'
  + '<p>Read <a href="https://example.com/docs">docs</a> &amp; run it.</p>'
  + '<script>window.tracker = "do not read";</script></body></html>';
const plain = "function f(a) { return a < 2; }";

const server = createServer((request, response) => {
  if (request.url === "/page") {
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    response.end(html);
    return;
  }
  response.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
  response.end(plain);
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const base = "http://127.0.0.1:" + server.address().port;

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };
const parse = (raw) => { try { return typeof raw === "string" ? JSON.parse(raw) : raw; } catch { return { broken: String(raw).slice(0, 200) }; } };

try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* still held */ }
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
  await win.evaluate(() => { localStorage.setItem("hymnix.welcome", "1"); localStorage.setItem("hymnix.whatsNew", "9.9.9"); localStorage.setItem("hymnix.lang", "en"); });
  await win.reload();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
  await win.waitForTimeout(1200);

  const page = parse(await win.evaluate((url) => window.__hymnixDev.runTool("web.fetch", { url }), base + "/page"));
  const text = parse(await win.evaluate((url) => window.__hymnixDev.runTool("web.fetch", { url }), base + "/plain"));
  const pageBody = page && page.result ? page.result : page;
  const textBody = text && text.result ? text.result : text;
  const body = String(pageBody.text || "");

  check("the html page fetched", pageBody.status === 200, JSON.stringify(pageBody).slice(0, 120));
  check("it says it converted", pageBody.converted === "html", String(pageBody.converted));
  check("the title is kept", pageBody.title === "HTML Probe", String(pageBody.title));
  check("the byte count is the raw page", Number(pageBody.bytes) === Buffer.byteLength(html, "utf8"), String(pageBody.bytes) + " vs " + Buffer.byteLength(html, "utf8"));
  check("no script text reaches the model", !body.includes("tracker"), body.slice(0, 120));
  check("no style text reaches the model", !body.includes("color:red"));
  check("markup is gone", !/<(div|script|p|h1|body)\b/.test(body), body.slice(0, 120));
  check("the heading survives", body.includes("# Heading"), body.slice(0, 120));
  check("the link keeps its target", body.includes("docs (https://example.com/docs)"));
  check("entities are decoded", body.includes("& run it."), body.slice(-60));
  check("plain text is untouched", textBody.text === plain && textBody.converted === undefined, JSON.stringify(textBody).slice(0, 120));

  console.log("WEBHTML " + JSON.stringify({
    ok: problems.length === 0,
    problems,
    page: { converted: pageBody.converted, title: pageBody.title, bytes: pageBody.bytes, chars: body.length },
    plain: { converted: textBody.converted, text: textBody.text },
  }));
  if (problems.length) process.exitCode = 1;
} finally {
  await app.close();
  server.close();
}
