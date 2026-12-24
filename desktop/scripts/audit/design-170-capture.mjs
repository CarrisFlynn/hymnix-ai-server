/** Capture the 1.7.0 DSH-inspired shell from a real Electron window. */
import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { existsSync, mkdirSync, rmSync } from "node:fs";
const cwd = resolve(process.cwd());
const profile = resolve(cwd, ".tmp-design-170-profile");
const data = resolve(cwd, ".tmp-design-170-data");
rmSync(profile, { recursive: true, force: true });
rmSync(data, { recursive: true, force: true });
mkdirSync(profile, { recursive: true }); mkdirSync(data, { recursive: true });
const out = resolve(cwd, "..", "docs", "redesign-1.7.0"); mkdirSync(out, { recursive: true });
const env = { ...process.env, HYMNIX_DATA_DIR: data }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(document.querySelector('.side')), null, { timeout: 90000 });
  await win.evaluate(() => {
    localStorage.setItem('hymnix.welcome','1');
    localStorage.setItem('hymnix.whatsNew','99.99.99');
    localStorage.setItem('hymnix.lang','zh');
    localStorage.setItem('hymnix.surface','orbit');
    localStorage.setItem('hymnix.appearance.v2', JSON.stringify({ mode:'light', lightTheme:'camellia-white', darkTheme:'aurora-cyan' }));
  });
  await win.reload();
  await win.waitForFunction(() => Boolean(document.querySelector('.chat-head')), null, { timeout: 90000 });
  await win.waitForTimeout(900);
  await win.screenshot({ path: resolve(out, 'orbit-landing.png') });
  console.log('captured orbit');
  // Switch to the plain AI surface through the real segmented control.
  await win.locator('.surface-switch-btn[data-surface="ai"]').click();
  await win.waitForTimeout(500);
  await win.screenshot({ path: resolve(out, 'ai-landing.png') });
  console.log('captured ai');
  // Seed a real conversation in Orbit and capture the reading column.
  await win.locator('.surface-switch-btn[data-surface="orbit"]').click();
  await win.evaluate(() => {
    const now = new Date().toISOString();
    const sessions = [{ id:'design-170', name:'1.7.0 布局验收', createdAt:now, updatedAt:now, movedAt:now, count:4, model:'deepseek-v4.1-flash', draft:'', pinned:true, messages:[
      { role:'user', at:now, content:'检查当前仓库的布局，把对话区改得更像 DeepSeek Harness，并保持 Orbit 和普通 AI 的区别。' },
      { role:'assistant', at:now, content:'已读取 AppFrame、SidebarRoot 和 ConversationRoot 的结构。\n\n- 侧栏 280px：品牌、模式切换、新建任务、工作区与会话。\n- 主区改为两行头部：标题行 + 主题色下划线视图页签。\n- 阅读列最大 880px，输入卡是 20px 圆角的悬浮层。' },
      { role:'user', at:now, content:'继续补齐模型供应商和 Claude Code 任务入口。' },
      { role:'assistant', at:now, content:'供应商目录已加入火山方舟、OpenCode Go 的 OpenAI / Anthropic 协议入口，以及 OpenAI、Anthropic、DeepSeek。' }
    ]}];
    localStorage.setItem('hymnix.chat.sessions.v2', JSON.stringify(sessions));
    localStorage.setItem('hymnix.chat.active', 'design-170');
  });
  await win.reload();
  await win.waitForFunction(() => Boolean(document.querySelector('.chat-viewport')), null, { timeout: 90000 });
  await win.waitForTimeout(700);
  await win.screenshot({ path: resolve(out, 'orbit-conversation.png') });
  console.log('captured conversation');
  // Provider catalog: open Models -> Cloud API -> Add provider.
  await win.locator('.side-nav .side-row', { hasText: '模型' }).first().click();
  await win.waitForTimeout(500);
  await win.locator('.section-tabs button').nth(1).click();
  await win.waitForTimeout(450);
  await win.locator('.section-head .btn.primary').first().click();
  await win.waitForTimeout(450);
  await win.screenshot({ path: resolve(out, 'providers-catalog-170.png') });
  await win.locator('.provider-form-tabs button').nth(1).click();
  await win.waitForTimeout(350);
  await win.screenshot({ path: resolve(out, 'providers-170.png') });
  console.log('captured providers');
} finally {
  try { await app.close(); } catch {}
  rmSync(profile, { recursive: true, force: true }); rmSync(data, { recursive: true, force: true });
}

