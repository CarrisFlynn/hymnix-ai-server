import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
const cwd = resolve(process.cwd());
const out = resolve(cwd, '../docs/screenshots');
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + mkdtempSync(resolve(tmpdir(), "hx-shots-")), "."], cwd, env });
const win = await app.firstWindow();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
const now = new Date().toISOString();
const NL = String.fromCharCode(10);
const answer1 = ["看过三处。safePath() 原来只把路径规范化，没有解开链接：一个指向工作区外的 junction 仍然能通过包含性检查。", "", "改成先取最近一个存在祖先的 realpath，再对它做 inside() 判断；返回的仍是用户写的那条路径，错误信息里不该出现真实位置。另外两处调用点补了同样的检查，并加了一条测试：建一个指向 C:\\Windows 的 junction，断言读文件被拒。"].join(NL);
const answer2 = ["pnpm test", "", "ℹ tests 304", "ℹ pass 304", "ℹ fail 0", "", "加上 Python 侧 18 条，全绿。"].join(NL);
const msgs = [
  { role: "user", content: "把 agent-tools.ts 里的路径检查过一遍，有能越出工作区的写法就修掉。" },
  { role: "assistant", content: answer1 },
  { role: "user", content: "跑一下测试。" },
  { role: "assistant", content: answer2 }
];
const session = { id: "promo1", name: "路径检查与越界修复", createdAt: now, updatedAt: now, count: msgs.length, model: "qwen3:8b", draft: "", pinned: true, messages: msgs };
const rows = [
  { id: "promo1", name: "路径检查与越界修复", at: now, count: msgs.length, model: "qwen3:8b", pinned: true },
  { id: "promo2", name: "终端启动器探测", at: now, count: 6, model: "qwen3:8b", pinned: false },
  { id: "promo3", name: "共享会话的每日配额", at: now, count: 9, model: "qwen3:8b", pinned: false }
];
await win.evaluate(([session, rows]) => {
  localStorage.setItem("hymnix.welcome","1"); localStorage.setItem("hymnix.lang","en");
  localStorage.setItem("hymnix.reduceMotion","0");
  localStorage.setItem("hymnix.appearance.v2", JSON.stringify({ mode: "dark", darkTheme: "aurora-cyan", lightTheme: "camellia-white" }));
  localStorage.setItem("hymnix.chat.sessions.v2", JSON.stringify([session]));
  localStorage.setItem("hymnix.chat.history", JSON.stringify(rows));
  localStorage.setItem("hymnix.chat.saved", JSON.stringify(session));
}, [session, rows]);
await win.reload();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
await win.setViewportSize({ width: 1600, height: 1000 });
for (let i = 0; i < 60; i += 1) { const b = await win.evaluate(() => window.hymnix.bootstrap()); if (b.ready) break; await win.waitForTimeout(500); }
await win.evaluate(() => window.__hymnixDev.navigate("Chat"));
await win.waitForTimeout(1500);
await win.screenshot({ path: resolve(out, "orbit-chat.png") });
console.log("SHOT chat");
await win.click(".cb-chip.model").catch(() => {});
await win.waitForTimeout(800);
await win.screenshot({ path: resolve(out, "orbit-reasoning.png") });
console.log("SHOT reasoning");
await win.keyboard.press("Escape").catch(() => {});
await win.waitForTimeout(400);
await win.evaluate(() => window.__hymnixDev.navigate("Terminal"));
await win.waitForTimeout(2500);
await win.screenshot({ path: resolve(out, "orbit-terminal.png") });
console.log("SHOT terminal");
await win.evaluate(() => { const p = JSON.parse(localStorage.getItem("hymnix.appearance.v2")); p.mode = "light"; localStorage.setItem("hymnix.appearance.v2", JSON.stringify(p)); });
await win.reload();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
await win.waitForTimeout(1500);
for (let i = 0; i < 40; i += 1) { const b = await win.evaluate(() => window.hymnix.bootstrap()); if (b.ready) break; await win.waitForTimeout(400); }
await win.evaluate(() => window.__hymnixDev.navigate("Chat"));
await win.waitForTimeout(1200);
await win.screenshot({ path: resolve(out, "orbit-light.png") });
console.log("SHOT light");
await app.close();