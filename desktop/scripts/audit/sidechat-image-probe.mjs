/** Sidechat image probe: read_image is available, attaches into the sidechat context, and never leaks into main chat images. */
import { _electron as electron } from "@playwright/test";
import { mkdtempSync, rmSync, writeFileSync, unlinkSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
const TINY_PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=";
const profile = mkdtempSync(resolve(tmpdir(), "hx-sidechat-image-probe-"));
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
  probeFile = resolve(base, "sidechat-image-probe.png");
  writeFileSync(probeFile, Buffer.from(TINY_PNG, "base64"));
  const names = await win.evaluate(() => window.__hymnixDev.sideToolNames());
  if (!names.includes("read_image")) problems.push("read_image missing from sidechat tool specs");
  if (!names.includes("ask_user_question")) problems.push("ask_user_question missing from sidechat specs");
  await win.locator(".side-chat-launch").first().click();
  await win.waitForSelector(".side-chat-body", { timeout: 5000 }); await win.waitForTimeout(200);
  await win.evaluate(() => window.__hymnixDev.mockSideTurns([
    { text: "看图", calls: [{ id: "call-side-img", name: "read_image", arguments: JSON.stringify({ path: "sidechat-image-probe.png" }) }] },
    { text: "看图完成" },
  ]));
  const sideComposer = win.locator(".side-composer textarea");
  await sideComposer.fill("读这张图"); await sideComposer.press("Enter");
  await win.waitForFunction(() => [...document.querySelectorAll(".side-bubble.assistant")].some((n) => (n.textContent || "").includes("看图完成")), null, { timeout: 12000 }).catch(() => problems.push("sidechat read_image turn did not finish"));
  const leaked = await win.evaluate(() => window.__hymnixDev.toolImagesCount()).catch(() => -1);
  if (leaked !== 0) problems.push("sidechat read_image polluted main tool image context: " + leaked);
} finally { try { await app.close(); } catch {} rmSync(profile, { recursive: true, force: true }); if (probeFile && existsSync(probeFile)) { try { unlinkSync(probeFile); } catch {} } }
if (problems.length) { console.log("FAIL: sidechat image probe (" + problems.length + ")"); for (const p of problems) console.log("  " + p); process.exitCode = 1; }
else console.log("PASS: sidechat exposes read_image, keeps its image context isolated from main chat");
