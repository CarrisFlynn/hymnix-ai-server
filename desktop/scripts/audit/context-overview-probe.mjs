/** Global Context page probe: KPI, 7-day chart, heatmap, filters, search and session jump. */
import { _electron as electron } from "@playwright/test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const profile = mkdtempSync(resolve(tmpdir(), "hx-context-overview-"));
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
  const now = Date.now();
  const iso = (offset) => new Date(now - offset).toISOString();
  const session = (id, name, offset, model, text) => ({ id, name, createdAt: iso(offset), updatedAt: iso(offset), count: 2, model, draft: "", pinned: false, messages: [
    { id: id + "-u", role: "user", content: text, at: iso(offset) },
    { role: "assistant", content: "收到，已经处理。" + text, at: iso(offset) },
  ] });
  await win.evaluate((rows) => window.__hymnixDev.seedSessions(rows), [
    session("s-a", "修复搜索", 0, "deepseek-chat", "检查上下文的最近使用情况"),
    session("s-b", "看板整理", 3 * 86_400_000, "deepseek-reasoner", "整理任务看板的筛选条件"),
    session("s-c", "早期实验", 20 * 86_400_000, "gpt-4o", "早期的一次模型实验记录"),
  ]);
  await win.locator(".side-nav .side-row").filter({ hasText: /^上下文$/ }).click();
  await win.waitForSelector(".context-page", { timeout: 5000 });
  await win.waitForTimeout(250);
  if ((await win.locator(".metric-card").count()) !== 4) problems.push("metric cards != 4");
  const metrics = await win.locator(".metric-card").allInnerTexts();
  if (!metrics[0].includes("~") || metrics[0].includes("~0")) problems.push("7-day tokens wrong: " + metrics[0]);
  if (!metrics[1].includes("2")) problems.push("7-day conversations wrong: " + metrics[1]);
  if (!metrics[3].includes("3")) problems.push("all conversations wrong: " + metrics[3]);
  if ((await win.locator(".context-chart-col").count()) !== 7) problems.push("chart columns != 7");
  if ((await win.locator(".context-heatmap i").count()) !== 28) problems.push("heatmap cells != 28");
  const cards = win.locator(".context-session");
  if ((await cards.count()) !== 3) problems.push("session cards != 3");
  else if (!(await cards.first().innerText()).includes("修复搜索")) problems.push("sessions not sorted newest first");
  const filterButton = (label) => win.locator(".context-filters .segmented button").filter({ hasText: label }).first();
  await filterButton("7 天").click(); await win.waitForTimeout(150);
  if ((await cards.count()) !== 2) problems.push("7-day filter cards=" + await cards.count());
  await filterButton("30 天").click(); await win.waitForTimeout(150);
  if ((await cards.count()) !== 3) problems.push("30-day filter cards=" + await cards.count());
  await filterButton("全部").click(); await win.waitForTimeout(150);
  const search = win.locator(".context-filters input[type=search]");
  await search.fill("修复"); await win.waitForTimeout(150);
  if ((await cards.count()) !== 1) problems.push("search filter cards=" + await cards.count());
  await search.fill(""); await win.waitForTimeout(150);
  await cards.first().click();
  await win.waitForTimeout(350);
  const title = await win.locator(".chat-head .chat-title").innerText().catch(() => "");
  if (title !== "修复搜索") problems.push("session jump title=" + title);
  const activeTab = await win.locator(".chat-head .chat-tabs button.active").innerText().catch(() => "");
  if (!activeTab.includes("上下文")) problems.push("session jump did not open Context tab: " + activeTab);
  if (!(await win.locator(".context-bar").count())) problems.push("jumped session Context panel is missing");
} finally { try { await app.close(); } catch {} rmSync(profile, { recursive: true, force: true }); }
if (problems.length) { console.log("FAIL: context overview probe (" + problems.length + ")"); for (const p of problems) console.log("  " + p); process.exitCode = 1; }
else console.log("PASS: Context overview metrics, chart, heatmap, filters, search and session jump all work");
