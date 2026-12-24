/** Sub2API probe: Settings panel + main IPC login/sync/logout against a local mock gateway. */
import { _electron as electron } from "@playwright/test";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const requests = [];
const mock = createServer((req, res) => {
  let raw = "";
  req.on("data", (chunk) => { raw += chunk; });
  req.on("end", () => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    requests.push(req.method + " " + url.pathname);
    const send = (status, body) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
    const env = (data) => ({ code: 0, message: "ok", data });
    if (req.method === "POST" && url.pathname === "/api/v1/auth/login") {
      const body = JSON.parse(raw || "{}");
      if (body.password !== "probe-secret") return send(401, { code: "INVALID_CREDENTIALS", message: "bad password" });
      return send(200, env({ access_token: "token-probe", refresh_token: "refresh-probe", expires_in: 3600, user: { email: "probe@example.com", id: 1 } }));
    }
    if (req.method === "GET" && url.pathname === "/api/v1/groups/available") return send(200, env([]));
    if (req.method === "GET" && url.pathname === "/api/v1/user/profile") return send(200, env({ email: "probe@example.com", allowed_groups: [], balance: 12.5 }));
    if (req.method === "GET" && url.pathname === "/api/v1/keys") return send(200, env({ items: [] }));
    if (req.method === "POST" && url.pathname === "/api/v1/keys") return send(200, env({ id: 1, key: "sk-probe-secret", group_id: null }));
    if (req.method === "GET" && url.pathname === "/v1/models") return send(200, { object: "list", data: [{ id: "deepseek-chat" }, { id: "deepseek-flash" }] });
    send(404, { code: 404, message: "not found" });
  });
});
await new Promise((done) => mock.listen(0, "127.0.0.1", done));
const base = "http://127.0.0.1:" + mock.address().port;
const profile = mkdtempSync(resolve(tmpdir(), "hx-sub2api-probe-"));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd: resolve(process.cwd()), env });
const problems = [];
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 90000 });
  await win.evaluate(() => { localStorage.setItem("hymnix.welcome", "1"); localStorage.setItem("hymnix.whatsNew", "99.99.99"); localStorage.setItem("hymnix.lang", "zh"); localStorage.setItem("hymnix.surface", "orbit"); });
  await win.reload(); await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 90000 }); await win.waitForTimeout(300);
  await win.locator(".side button.side-row").last().click(); await win.waitForTimeout(250);
  await win.locator(".settings-nav button").filter({ hasText: /^Sub2API$/ }).click(); await win.waitForTimeout(300);
  const baseInput = win.locator('input[aria-label="中转站地址"]');
  if (!(await baseInput.count())) problems.push("Sub2API settings section missing");
  await baseInput.fill(base); await baseInput.press("Tab");
  let saved = null;
  for (let i = 0; i < 30; i += 1) { const s = await win.evaluate(() => window.hymnix.settings.get()); if (s.sub2apiBaseUrl === base) { saved = s; break; } await win.waitForTimeout(100); }
  if (!saved) problems.push("sub2apiBaseUrl did not persist");
  await win.locator('input[aria-label="邮箱"]').fill("probe@example.com");
  await win.locator('input[aria-label="密码"]').fill("probe-secret");
  await win.locator("button").filter({ hasText: /^登录$/ }).first().click();
  await win.waitForFunction(() => (document.querySelector(".sub2api-status")?.textContent || "").includes("probe@example.com"), null, { timeout: 15000 }).catch(() => problems.push("login did not reach signed-in state"));
  const statusText = await win.locator(".sub2api-status").innerText().catch(() => "");
  if (!statusText.includes("probe@example.com")) problems.push("status missing email: " + statusText);
  const modelsText = await win.locator(".sub2api-models").innerText().catch(() => "");
  if (!modelsText.includes("deepseek-chat")) problems.push("models missing after login: " + modelsText);
  if (!requests.includes("POST /api/v1/keys") || !requests.includes("GET /v1/models")) problems.push("expected mock endpoints not called: " + requests.join(","));
  await win.locator("button").filter({ hasText: /^退出登录$/ }).first().click(); await win.waitForTimeout(400);
  const afterLogout = await win.locator(".sub2api-status").innerText().catch(() => "");
  if (!afterLogout.includes("未登录")) problems.push("logout did not clear state: " + afterLogout);
} finally { try { await app.close(); } catch {} await new Promise((done) => mock.close(done)); rmSync(profile, { recursive: true, force: true }); }
if (problems.length) { console.log("FAIL: Sub2API probe (" + problems.length + ")"); for (const p of problems) console.log("  " + p); process.exitCode = 1; }
else console.log("PASS: Sub2API settings persist the gateway URL and login/sync/logout works through main IPC");
