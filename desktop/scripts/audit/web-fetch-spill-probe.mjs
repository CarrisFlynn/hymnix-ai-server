import { _electron as electron } from "@playwright/test";
import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { rmSync } from "node:fs";

// A page bigger than the inline budget used to arrive cut with truncated: false — the
// flag compared the body to the limit the reader had already stopped at — and the rest
// was simply gone. DSH keeps the complete text reachable behind a locator (dsh-spill),
// and this probe checks the real main-process fetch does the same: the beginning inline,
// the whole page in a log the file tools can open.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-fetch-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
// The private-destination rule stays on; this names the one host the probe serves from.
env.HX_HTTP_ALLOW = "127.0.0.1";

const bigPage = "START-OF-PAGE\n" + "x".repeat(600 * 1024) + "\nEND-OF-PAGE\n";
const server = createServer((request, response) => {
  response.writeHead(200, { "Content-Type": "text/plain", "Cache-Control": "no-store" });
  response.end(request.url === "/big" ? bigPage : "small page");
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

  const big = parse(await win.evaluate((url) => window.__hymnixDev.runTool("web.fetch", { url }), base + "/big"));
  const small = parse(await win.evaluate((url) => window.__hymnixDev.runTool("web.fetch", { url }), base + "/small"));

  const body = big && big.result ? big.result : big;
  const smallBody = small && small.result ? small.result : small;
  check("the fetch ran", Boolean(body) && body.status === 200, JSON.stringify(body).slice(0, 120));
  check("a big page is marked truncated", body.truncated === true, String(body.truncated));
  check("the real byte count is reported", Number(body.bytes) > 600 * 1024, String(body.bytes));
  check("the inline part stays in budget", String(body.text || "").length <= 256 * 1024, String(String(body.text || "").length));
  check("the inline part is the beginning", String(body.text || "").startsWith("START-OF-PAGE"));
  check("a log path comes back", Boolean(body.log_path) && existsSync(String(body.log_path)), String(body.log_path));
  const log = body.log_path && existsSync(String(body.log_path)) ? readFileSync(String(body.log_path), "utf8") : "";
  check("the log holds the whole page", log.includes("START-OF-PAGE") && log.includes("END-OF-PAGE"), String(log.length));
  check("the log names the request", log.includes("$ GET " + base + "/big"));
  check("the log lives under the profile", /tool-output[/\\]web-/.test(String(body.log_path)), String(body.log_path));
  check("a small page is untouched", smallBody.truncated === false && smallBody.text === "small page", JSON.stringify({ truncated: smallBody.truncated, text: smallBody.text }));

  console.log("WEBFETCH " + JSON.stringify({
    ok: problems.length === 0,
    problems,
    big: { truncated: body.truncated, bytes: body.bytes, inline: String(body.text || "").length, log: body.log_path },
    small: { truncated: smallBody.truncated, text: smallBody.text },
  }));
  if (problems.length) process.exitCode = 1;
} finally {
  await app.close();
  server.close();
}
