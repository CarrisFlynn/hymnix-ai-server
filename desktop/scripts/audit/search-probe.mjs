/** Search engine probe: settings order/toggles, direct engine test, and web.search through SearXNG. */
import { _electron as electron } from "@playwright/test";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const mock = createServer((req, res) => {
  const url = new URL(req.url || "/", "http://127.0.0.1");
  if (url.pathname === "/search") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ results: [
      { title: "OpenAI API documentation", url: "https://example.com/openai-api", content: "OpenAI API reference and guide" },
      { title: "OpenAI models", url: "https://example.com/openai-models", content: "OpenAI model catalog" },
    ] }));
    return;
  }
  res.writeHead(404); res.end("no");
});
await new Promise((done) => mock.listen(0, "127.0.0.1", done));
const port = mock.address().port;
const searxUrl = "http://127.0.0.1:" + port;
const profile = mkdtempSync(resolve(tmpdir(), "hx-search-probe-"));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd: resolve(process.cwd()), env });
const problems = [];
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 90000 });
  await win.evaluate(() => { localStorage.setItem("hymnix.welcome", "1"); localStorage.setItem("hymnix.whatsNew", "99.99.99"); localStorage.setItem("hymnix.lang", "zh"); localStorage.setItem("hymnix.surface", "orbit"); });
  await win.reload();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 90000 });
  await win.waitForTimeout(300);
  await win.locator(".side button.side-row").last().click();
  await win.waitForTimeout(250);
  await win.locator(".settings-nav button").filter({ hasText: /^搜索$/ }).click();
  await win.waitForTimeout(250);
  const rows = await win.locator(".search-engine-row").count();
  if (rows !== 9) problems.push("engine rows=" + rows);
  const waitSetting = async (check) => {
    for (let i = 0; i < 40; i += 1) {
      const settings = await win.evaluate(() => window.hymnix.settings.get());
      if (check(settings)) return settings;
      await win.waitForTimeout(100);
    }
    return null;
  };
  await win.locator('.search-engine-row[data-engine="searxng"] input[type=checkbox]').click();
  await win.waitForTimeout(150);
  for (const id of ["bing", "baidu", "ddg", "so360"]) {
    await win.locator('.search-engine-row[data-engine="' + id + '"] input[type=checkbox]').click();
    await win.waitForTimeout(150);
  }
  const saved = await waitSetting((s) => Array.isArray(s.searchEngines) && s.searchEngines.length === 1 && s.searchEngines[0] === "searxng");
  if (!saved) problems.push("searchEngines did not persist as [searxng]");
  const urlInput = win.locator('input[aria-label="SearXNG 地址"]');
  await urlInput.fill(searxUrl);
  await urlInput.press("Tab");
  const withUrl = await waitSetting((s) => s.searchSearxUrl === searxUrl);
  if (!withUrl) problems.push("searchSearxUrl did not persist");
  const testButton = win.locator("button").filter({ hasText: /测试启用的引擎/ }).first();
  if (!(await testButton.count())) problems.push("test enabled engines button missing");
  else {
    await testButton.click();
    await win.waitForFunction(() => Boolean(document.querySelector('.search-engine-row[data-engine="searxng"] .search-engine-status')), null, { timeout: 15000 });
    const status = await win.locator('.search-engine-row[data-engine="searxng"] .search-engine-status').innerText();
    if (!status.includes("✓") || !status.includes("2")) problems.push("engine test status wrong: " + status);
  }
  const raw = await win.evaluate(async () => await window.__hymnixDev.runTool("web.search", { query: "OpenAI", count: 3 }));
  let report = null;
  try { report = JSON.parse(String(raw)); } catch { /* reported below */ }
  if (!report || report.ok !== true) problems.push("web.search failed: " + String(raw).slice(0, 240));
  else {
    if (report.provider !== "searxng") problems.push("web.search provider=" + report.provider);
    if (!Array.isArray(report.hits) || report.hits.length !== 2) problems.push("web.search hits=" + JSON.stringify(report.hits));
    if (report.hits?.[0]?.url !== "https://example.com/openai-api") problems.push("web.search first hit wrong");
  }
  const keyInput = win.locator('input[aria-label="Exa API 密钥"]');
  await keyInput.fill("exa-test-key"); await keyInput.press("Tab");
  let savedKey = null;
  for (let i = 0; i < 30; i += 1) {
    const settings = await win.evaluate(() => window.hymnix.settings.get());
    if (settings.searchApiKeys && settings.searchApiKeys.exa === "exa-test-key") { savedKey = settings; break; }
    await win.waitForTimeout(100);
  }
  if (!savedKey) problems.push("paid search key did not persist");
  const multiRaw = await win.evaluate(async () => await window.__hymnixDev.runTool("multi_search", { query: "OpenAI", count: 3, engines: ["searxng"] }));
  let multi = null;
  try { multi = JSON.parse(String(multiRaw)); } catch { /* reported below */ }
  if (!multi || multi.ok !== true) problems.push("multi_search failed: " + String(multiRaw).slice(0, 200));
  else {
    if (!Array.isArray(multi.hits) || multi.hits.length !== 2) problems.push("multi_search hits=" + JSON.stringify(multi.hits));
    if (!Array.isArray(multi.engines) || !multi.engines.includes("searxng")) problems.push("multi_search engines=" + JSON.stringify(multi.engines));
    if (!multi.hits?.[0]?.engines?.includes("searxng")) problems.push("multi_search hit sources missing");
  }
} finally { try { await app.close(); } catch {} await new Promise((done) => mock.close(done)); rmSync(profile, { recursive: true, force: true }); }
if (problems.length) { console.log("FAIL: search probe (" + problems.length + ")"); for (const p of problems) console.log("  " + p); process.exitCode = 1; }
else console.log("PASS: search settings persist paid keys, engine tests work, and web.search + multi_search use the configured SearXNG engine");
