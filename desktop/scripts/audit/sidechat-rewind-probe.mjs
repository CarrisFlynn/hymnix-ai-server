/** Sidechat rewind probe: a sidechat tool write is restorable from its own checkpoint. */
import { _electron as electron } from "@playwright/test";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, unlinkSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
const profile = mkdtempSync(resolve(tmpdir(), "hx-sidechat-rewind-probe-"));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd: resolve(process.cwd()), env });
const problems = [];
let probeFile = "";
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 90000 });
  await win.evaluate(() => { localStorage.setItem("hymnix.welcome", "1"); localStorage.setItem("hymnix.whatsNew", "99.99.99"); localStorage.setItem("hymnix.lang", "zh"); localStorage.setItem("hymnix.surface", "orbit"); });
  await win.reload(); await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 90000 }); await win.waitForTimeout(350);
  const root = await win.evaluate(() => window.hymnix.workspace.current());
  const base = String(root?.effective || root?.path || process.cwd());
  probeFile = resolve(base, "sidechat-rewind-probe-new.txt");
  if (existsSync(probeFile)) unlinkSync(probeFile);
  await win.locator(".side-chat-launch").first().click();
  await win.waitForSelector(".side-chat-body", { timeout: 5000 }); await win.waitForTimeout(200);
  await win.evaluate(() => window.__hymnixDev.mockSideTurns([
    { text: "写入中", calls: [{ id: "call-side-write", name: "fs.write", arguments: JSON.stringify({ path: "sidechat-rewind-probe-new.txt", content: "changed" }) }] },
    { text: "写入完成" },
  ]));
  const sideComposer = win.locator(".side-composer textarea");
  await sideComposer.fill("修改探针文件"); await sideComposer.press("Enter");
  const allow = win.locator("button").filter({ hasText: /^(允许一次|Allow once)$/ }).first();
  await allow.waitFor({ timeout: 10000 }).catch(() => problems.push("approval button did not appear"));
  if (await allow.count()) { await allow.click(); await win.waitForTimeout(250); }
  await win.waitForFunction(() => [...document.querySelectorAll(".side-bubble.assistant")].some((n) => (n.textContent || "").includes("写入完成")), null, { timeout: 12000 }).catch(() => problems.push("side tool turn did not finish"));
  await win.waitForTimeout(250);
  const afterTool = existsSync(probeFile) ? readFileSync(probeFile, "utf8") : "<missing>";
  if (afterTool !== "changed") problems.push("sidechat tool write did not create the file: " + afterTool);
  const rewindButton = win.locator(".side-bubble-rewind").first();
  if (!(await rewindButton.count())) problems.push("sidechat rewind button missing");
  else { await rewindButton.click(); await win.waitForTimeout(600); }
  if (existsSync(probeFile)) problems.push("sidechat rewind did not delete the created file: " + readFileSync(probeFile, "utf8"));
  const toast = await win.locator(".toast").innerText().catch(() => "");
  if (!/已回退|rewound/i.test(toast)) problems.push("rewind toast missing: " + toast.slice(0, 100));
} finally { try { await app.close(); } catch {} rmSync(profile, { recursive: true, force: true }); if (probeFile && existsSync(probeFile)) { try { unlinkSync(probeFile); } catch {} } }
if (problems.length) { console.log("FAIL: sidechat rewind probe (" + problems.length + ")"); for (const p of problems) console.log("  " + p); process.exitCode = 1; }
else console.log("PASS: sidechat tool writes are recorded in their own rewind checkpoint and restorable");
