import fs from "node:fs"; import assert from "node:assert/strict";
const read = (file) => fs.readFileSync(new URL(file, import.meta.url), "utf8");
const main = read("../src/main/main.ts"), preload = read("../src/preload/preload.ts"), renderer = read("../src/renderer/main.tsx");
const readme = read("../README.md");
for (const token of ["contextIsolation:true", "sandbox:true", "nodeIntegration:false", "setWindowOpenHandler", "will-navigate", "Content-Security-Policy"]) assert.ok(main.includes(token), `main missing ${token}`);
for (const token of ["backend-gateway-headless.exe", "headless_gateway.py", "GatewayLifecycle"]) assert.ok(main.includes(token), `main supervisor missing ${token}`);
const lifecycle = read("../src/main/gateway-lifecycle.ts");
assert.ok(lifecycle.includes("compatibleVersion(payload.gateway)"), "external gateway version is checked");
for (const token of ["contextBridge.exposeInMainWorld", "AbortController"]) assert.ok(preload.includes(token) || main.includes(token), `IPC shell missing ${token}`);
for (const token of ["api/tags", "v1/chat/completions", "Authorization", "127.0.0.1:11435"]) assert.ok(main.includes(token), `main gateway contract missing ${token}`);
assert.ok(renderer.includes("127.0.0.1:11435"), "renderer gateway port mismatch");
assert.ok(readme.includes("127.0.0.1:11435"), "README gateway port mismatch");
assert.ok(!readme.includes("127.0.0.1:11434"), "README documents the upstream model port as the gateway port");
assert.ok(readme.includes("held in memory"), "README must document memory-only API key handling");
assert.ok(!readme.includes("HYMNIx_GATEWAY_TOKEN"), "README must not claim an environment token contract");
assert.ok(renderer.includes("__APP_VERSION__"), "renderer must show the app version in About");
assert.ok(renderer.includes('head("About"') && renderer.includes("{__APP_VERSION__} · Hymnix Studio"), "app version must be in About rather than the title bar");
assert.ok(!renderer.includes('"ORBIT · "'), "title bar must not carry the old version badge");
assert.ok(main.includes("minWidth: 800, minHeight: 560"), "window must support the planned minimum dimensions");
assert.ok(main.includes("Math.min(1294") && main.includes("Math.min(830"), "window must open at the reference size (1294x830 DIP)");
assert.ok(main.includes('"window:appearance"') && preload.includes('"window:appearance"'), "native window appearance must follow renderer theme selection");
for (const view of ["Chat","History","Gateway","Models","Terminal","Monitor","Changelog","Support","Settings"]) assert.ok(renderer.includes(view), `renderer missing view ${view}`);
for (const token of ['aria-label={t("Navigation")}', 't("Message")', 'className="chat-title"', 'className="side-brand"']) assert.ok(renderer.includes(token), `renderer accessibility/name missing ${token}`);
const chat = read("../src/renderer/chat-navigation.tsx");
for (const token of ['aria-live="polite"', 'aria-current', 'Conversation turns']) assert.ok(chat.includes(token), `chat navigation missing ${token}`);
assert.ok(chat.includes("messageDay") && read("../src/renderer/chat.tsx").includes("formatMessageTime"), "chat messages must group by date and display readable times");
for (const page of ["Files", "Tools", "Approvals", "Logs"]) assert.ok(!renderer.includes(`return render${page}()`), `${page} page must stay removed`);
assert.ok(renderer.includes('if (active === "Changelog") return renderChangelog()'), "changelog must be the only log page");
assert.ok(renderer.includes("navTrailRef") && renderer.includes("function goBack") && renderer.includes('key === "ArrowLeft"'), "every page needs a way back (Alt+Left and the nav trail)");
assert.ok(renderer.includes('items: ["Chat", "Models", "Gateway", "Monitor", "Plugins", "Changelog", "Support"]'), "the workspace list keeps every page that exists, including the gateway monitor");
assert.ok(renderer.includes('if (active === "Plugins") return renderPlugins()'), "Plugins navigation must reach the management workflow");
assert.ok(preload.includes('ipcRenderer.invoke("plugins:list")') && main.includes('ipcMain.handle("plugins:action"'), "plugin management must use validated preload IPC");
const gatewayCore = read("../../server/gateway_core.py");
assert.ok(gatewayCore.includes('if path == "/admin/plugins"') && gatewayCore.includes('plugins.unload(plugin_id)') && gatewayCore.includes('plugins.set_enabled(plugin_id, False)'), "plugin management must use the authenticated gateway and stop plugins when permissions are revoked");
for (const token of ['setting-row', 'switch', 'segmented', 'ICONS', 'THEMES.filter']) assert.ok(renderer.includes(token), `renderer design system missing ${token}`);
const themeManager = read("../src/theme/themeManager.ts");
for (const token of ['dataset.theme', 'dataset.mode', 'THEMES', 'readStoredTheme', 'applyTheme', 'deep-sea-blue', 'neon-black', 'ink-green', 'honey-crimson', 'graphite-gold']) assert.ok(themeManager.includes(token), `theme manager missing ${token}`);
const tokenEntry = read("../src/styles/index.css");
for (const token of ['./tokens/semantic.css', './tokens/primitives.css', './base.css', './themes.css']) assert.ok(tokenEntry.includes(token), `token entry missing ${token}`);
for (const name of ['light-camellia','light-deepsea','light-ink','light-honey','dark-orange','dark-aurora','dark-neon','dark-rog','dark-graphite']) {
  const theme = read(`../src/styles/themes/${name}.css`);
  for (const token of ['[data-theme=', '--bg:', '--accent:', '--accent-fill:', '--text:', '--border:']) assert.ok(theme.includes(token), `theme ${name} missing ${token}`);
}
const catalog = read("../src/renderer/ModelCatalog.tsx");
for (const token of ['catalog-row', 'catalog-scroll', 'catalog-filters', 'type="search"']) assert.ok(catalog.includes(token), `model catalog missing ${token}`);
const styles = read("../src/renderer/styles.css");
for (const token of ['--s4', '--fs-title', '.model-grid', '.setting-row', '.segmented', '--on-accent']) assert.ok(styles.includes(token), `stylesheet design system missing ${token}`);
// Colour tokens moved out of the component sheet in Phase 1; the selectors now
// live in the theme layer, so assert against that instead of the legacy file.
const themeLayer = ['light-camellia', 'light-deepsea', 'light-ink', 'light-honey', 'dark-orange', 'dark-aurora', 'dark-neon', 'dark-rog', 'dark-graphite']
  .map((name) => read(`../src/styles/themes/${name}.css`)).join("\n");
for (const token of ['[data-theme="camellia-white"]', '[data-theme="rog-red-black"]', '[data-theme="deep-sea-blue"]', '[data-theme="neon-black"]', '--on-accent']) assert.ok(themeLayer.includes(token) || styles.includes(token), `theme layer missing ${token}`);
assert.ok(!styles.includes('[data-theme="daylight"]') && !themeLayer.includes('[data-theme="daylight"]'), "the retired daylight theme must be gone");
assert.ok(themeManager.includes('"deep-sea-blue"') && themeManager.includes('"neon-black"'), "theme catalogue missing the shipped palettes");
assert.ok(!renderer.includes('"Product review"'), "no demo workspace fixtures");
const i18n = read("../src/renderer/i18n.ts");
assert.ok(renderer.includes('from "./i18n"'), "renderer must use the i18n module");
for (const key of ["Chat", "Models", "Settings", "Stop", "Send ↵", "WORKSPACES"]) assert.ok(i18n.includes(key), `i18n missing key ${key}`);
assert.ok(i18n.includes("工作区") && i18n.includes("对话") && i18n.includes("模型"), "i18n missing Chinese translations");
assert.ok(i18n.includes('export function setLang') && i18n.includes('localStorage'), "i18n must persist the language choice");
const pkg = JSON.parse(read("../package.json"));
assert.deepEqual(pkg.build.nsis.installerLanguages, ["en_US", "zh_CN"], "installer must offer exactly English and Chinese");
assert.equal(pkg.build.productName, "Hymnix Orbit", "product name must be Hymnix Orbit");
assert.equal(pkg.build.appId, "com.hymnix.orbit", "app id must match the Orbit identity");
assert.ok(/scheduler/i.test(pkg.description) && /gateway/i.test(pkg.description), "description must state scheduler + local gateway");
assert.equal(pkg.build.nsis.displayLanguageSelector, true, "installer must show the language selector");
// --- provider adapters: three dialects behind one chat contract -------------
const providers = read("../src/main/providers.ts");
const protocol = read("../src/shared/protocol.ts");
for (const token of ['export type ProviderKind = "ollama" | "openai" | "anthropic" | "openclaw"', "ProviderApi", "ProviderProbeResult"]) {
  assert.ok(protocol.includes(token), `protocol must declare ${token}`);
}
for (const token of ["streamAnthropic", "streamOpenClaw", "toAnthropicMessages", "openClawModel", "probeProvider", '"/v1/messages"']) {
  assert.ok(providers.includes(token) || providers.includes(token.replace(/"/g, "")), `adapter layer missing ${token}`);
}
assert.ok(providers.includes("anthropic-version"), "Anthropic requests must carry anthropic-version");
assert.ok(providers.includes("x-openclaw-agent-id"), "OpenClaw requests must carry the agent header");
assert.ok(!providers.includes('from "./'), "the adapter layer must stay self-contained so the test can import it directly");
assert.ok(main.includes("normalizeKind(value.kind)") && main.includes("streamProvider"), "the main process must dispatch on the provider kind");
assert.ok(main.includes('"provider:probe"') && main.includes('"provider:models"'), "provider probes must be exposed over IPC");
assert.ok(preload.includes("kind: input.kind") && preload.includes("provider: {"), "preload must forward the provider kind");
for (const token of ["PROVIDER_PRESETS", "switchProviderKind", "providerDraft", 'kind: cloudMode ? providerKind : "openai"']) {
  assert.ok(renderer.includes(token), `renderer must wire ${token}`);
}
assert.ok(!renderer.includes('gatewayTab === "Cloud API"'), "the cloud tab is now the API providers tab");
// --- core capability must not depend on the optional gateway -----------------
// The gateway is an extra: health, the model list, model control and a local chat
// turn all work with it stopped. Regression: a 1.4.0 bump once made the whole app
// unusable because the readiness gate only accepted 1.3.x.
assert.ok(main.includes('/api/tags'), "the model list must come from Ollama directly");
assert.ok(main.includes('/api/ps'), "load state must come from Ollama directly");
assert.ok(main.includes('kind: "ollama"') && main.includes("streamProvider("), "a local chat turn must run through the native Ollama adapter");
assert.ok(!/channels\.health[\s\S]{0,200}await gateway\.bootstrap\(\)/.test(main), "health must not require the gateway");
const lifecycleModule = read("../src/main/gateway-lifecycle.ts");
assert.ok(!/\^1\\\.3/.test(lifecycleModule), "the readiness gate must not hard-code 1.3");
assert.ok(lifecycleModule.includes("SUPPORTED_GATEWAY_MINORS"), "the supported gateway versions must be explicit");

// --- approvals must actually gate tool calls --------------------------------
const gatewaySource = read("../../server/gateway_core.py");
assert.ok(!/if True:\s*\n\s*# Global "auto allow"/.test(gatewaySource), "the auto-approve branch must follow the setting, not run unconditionally");
assert.ok(gatewaySource.includes('CFG.get("auto_approve_tools", False)'), "auto-approve must be conditional on the setting");
const toolsSource = read("../../server/hxcore/tools.py");
assert.ok(toolsSource.includes('register("fs.write"'), "a write tool must exist, or the approval queue can never fill");
assert.ok(toolsSource.includes('"fs.write"') && gatewaySource.includes('"fs.write"'), "fs.write must be classified as a write tool");
assert.ok(main.includes("typeof raw === \"string\"") || main.includes("normalizeError"), "tool errors arrive as strings and must be accepted");

// --- security fixes from the 2026-11-26 audit ------------------------------
const pluginsSource = read("../../server/hxcore/plugins.py");
for (const attr of ["__traceback__", "tb_frame", "f_globals", "f_locals", "f_code", "gi_frame"]) {
  assert.ok(pluginsSource.includes('"' + attr + '"'), "plugin sandbox must reject " + attr);
}
assert.ok(pluginsSource.includes("_call_handler(handler, args)"), "plugin tools must receive their arguments (tolerating zero-arg handlers)");
const gatewayCode = read("../../server/gateway_core.py");
assert.ok(gatewayCode.includes("def normalized_path("), "proxied paths must be decoded before matching");
assert.ok(/safe_path = normalized_path\(path\)/.test(gatewayCode), "the blocked-prefix check must use the normalised path");
assert.ok(gatewayCode.includes('self.headers.get("Transfer-Encoding") is not None'), "chunked bodies must be rejected outright");
assert.ok(gatewayCode.includes("if code >= 400:"), "error responses must close the connection so unread bodies cannot leak into the next request");
assert.equal((gatewayCode.match(/gateway internal error/g) || []).length, 1, "one request must produce one error response");

// --- second-batch hardening -------------------------------------------------
assert.ok(read("../../server/hxcore/tools.py").includes("tempfile.mkstemp"), "fs.write must use a unique temp file");
assert.ok(read("../../server/hxcore/approvals.py").includes("os.replace(tmp,p)"), "approval mode writes must be atomic");
assert.ok(read("../../server/hxcore/approvals.py").includes("rm_rf_variants"), "destructive command variants must be classified");
assert.ok(read("../../server/hxcore/credentials.py").includes("fullmatch"), "git credential hosts must be validated");
assert.ok(main.includes("Refusing to send a token over plain http"), "tokens must not travel over cleartext to a remote host");
assert.ok(main.includes("Preview is limited to the workspace, cache and app data folders"), "preview must stay inside the app's folders");
assert.ok(main.includes('ipcMain.on("terminal:unsubscribe"'), "unsubscribe must be its own channel");
assert.ok(!preload.includes('unsubscribe: (id: string) => { ipcRenderer.send("terminal:cancel"'), "unsubscribe must not cancel");
assert.ok(renderer.includes("Turn on full access?"), "full access needs an acknowledgement dialog");
assert.ok(renderer.includes("Always allow this tool?"), "tool-wide approval needs an acknowledgement dialog");
assert.ok(!/ids = approvalsSelected\.length \? approvalsSelected\.slice\(\)/.test(renderer), "an empty selection must never approve everything");

// --- final security batch ---------------------------------------------------
const gatewayFinal = read("../../server/gateway_core.py");
assert.ok(gatewayFinal.includes('CFG.get("trust_proxy_headers", False)'), "forwarded headers must be opt-in");
assert.ok(gatewayFinal.includes('not parsed_admin.path.startswith("/admin/")'), "admin API must not accept a query-string key");
assert.ok(gatewayFinal.includes('"x-forwarded-for"'), "proxy requests must drop forwarded headers");
const mcpFinal = read("../../server/hxcore/mcp.py");
assert.ok(mcpFinal.includes("_mcp_command_allowed"), "MCP commands must be validated");
assert.ok(mcpFinal.includes("_ALLOWED_MCP_EXECUTABLES"), "MCP may only launch known runtimes");
assert.ok(read("../../server/hymnix_main.py").includes("cloudflared_sha256"), "cloudflared downloads must be hash-pinned");
assert.ok(main.includes("async function shutdownAll"), "quit and restart must share one shutdown path");
assert.ok(main.includes("void shutdownAll().finally(() => { allowQuit = true; app.relaunch(); app.quit(); })"), "restart must clean up before relaunching");

// --- automation (scheduled tasks) -------------------------------------------
assert.ok(renderer.includes('["Terminal", "Jobs", "Automation"]'), "automation stays a page; subagents live in the conversation panel");
assert.ok(renderer.includes('if (active === "Automation") return renderAutomation();'), "the automation page must be reachable");
assert.ok(renderer.includes("window.hymnix.automation.onFire"), "the renderer must react to fired tasks");
assert.ok(main.includes('ipcMain.handle("automation:create"'), "automation IPC must exist");
assert.ok(main.includes("automation.start()"), "the scheduler must start with the app");
assert.ok(main.includes("automation.stop()"), "the scheduler must stop on quit");
assert.ok(preload.includes("automation: {"), "the preload bridge must expose automation");
assert.ok(read("../src/shared/schedule.ts").includes("frequency_too_high"), "rules are validated before scheduling");

assert.ok(read("../../server/gateway_core.py").includes("body_not_allowed_on_options"), "OPTIONS with a body must be rejected");
assert.ok(!renderer.includes("translateDom("), "no DOM rewriting may remain in the renderer");
assert.ok(renderer.includes("sendRef.current(task.prompt)"), "scheduled tasks must reach the live send");
assert.ok(renderer.includes("decideApproval(pending.id, \"approve\")"), "always-allow must answer the pending request");
const toolsSourceAgain = read("../../server/hxcore/tools.py");
assert.ok(/^import tempfile/m.test(toolsSourceAgain), "tools.py must import tempfile for atomic writes");
assert.ok(toolsSourceAgain.includes('for alias in ("data", "text")'), "fs.write aliases are normalised before validation");
assert.ok(toolsSourceAgain.includes('"required":["path","content"]'), "fs.write declares one complete contract");
assert.ok(read("../../server/gateway_core.py").includes("approve=_approved"), "approved tools must run through the registry's approval gate");
assert.ok(renderer.includes("setAlwaysAllowConfirm({ tool: row.tool, id: row.id })"), "always-allow must carry the request id");
// --- fourth-review follow-ups ------------------------------------------------
const toolsFinal = read("../../server/hxcore/tools.py");
assert.ok(toolsFinal.includes("args = normalize_args(name, args)"), "aliases must be normalised before the approval digest");
assert.ok(read("../../server/gateway_core.py").includes("tool_registry.normalize_args(name, args)"), "the gateway must hash the same normalised args it approves");
assert.ok(read("../../server/gateway_core.py").includes('key != "trust_proxy_headers"'), "proxy trust must never be persisted");
assert.ok(read("../../server/gateway_core.py").includes("not value.isdigit()"), "a malformed Content-Length must be rejected");
// --- agent-side tools --------------------------------------------------------
const agentCatalog = read("../../server/hxcore/tools.py");
assert.ok(agentCatalog.includes('register("shell.run"'), "the agent needs a command tool");
assert.ok(agentCatalog.includes('register("fs.edit"'), "the agent needs a structured edit tool");
assert.ok(renderer.includes('"shell.run"') && renderer.includes('"fs.edit"'), "both tools must be advertised to the model");
// Was a contiguous-string match, which any reordering of the set broke; read the
// set itself so the assertion is about membership rather than layout.
const writeSet = (read("../../server/gateway_core.py").match(/_TOOL_WRITE = \{([^}]*)\}/) || [])[1] || "";
assert.ok(writeSet.includes('"fs.edit"') && writeSet.includes('"shell.run"'), "both must be classified as machine-changing");
assert.ok(writeSet.includes('"patch.apply"'), "patch.apply must be a write, not an unknown exec that the default policy denies");
const readSet = (read("../../server/gateway_core.py").match(/_TOOL_READ = \{([^}]*)\}/) || [])[1] || "";
assert.ok(readSet.includes('"web.fetch"'), "web.fetch changes nothing and must not be denied as an exec tool");
// --- DSH capability slice ----------------------------------------------------
assert.ok(renderer.includes("SUBAGENT_TOOL_SPEC"), "the model must be offered a subagent tool");
assert.ok(renderer.includes('"goal.write"'), "goals need a write tool");
assert.ok(renderer.includes('"skill.load"'), "skills need a load tool");
assert.ok(preload.includes("skills: {"), "the shell must expose skill discovery");
assert.ok(main.includes("skills:list"), "skill discovery lives in the main process");
assert.ok(main.includes('"gateway:complete"'), "subagents need one non-streaming completion");
// --- persistent terminal -----------------------------------------------------
assert.ok(read("../../server/hxcore/tools.py").includes('register("term.start"'), "the agent needs a persistent shell");
assert.ok(renderer.includes('"term.write"'), "term tools must be advertised to the model");
assert.ok(read("../../server/gateway_core.py").includes('"term.start", "term.write", "term.stop"'), "terminal mutations must be approval-gated");
// --- named agents and code navigation ----------------------------------------
assert.ok(renderer.includes('"agent.spawn"') && renderer.includes('"agent.send"'), "named agents must be offered to the model");
assert.ok(renderer.includes("session-panel") && renderer.includes("renderSubagentsSection()"), "subagents live in the floating session panel, the way DSH shows them");
assert.ok(renderer.includes('"code.definition"'), "symbol navigation must be offered");
assert.ok(main.includes("code:outline"), "navigation lives in the main process");
assert.ok(preload.includes("code: {"), "the shell must expose navigation");
console.log("PASS: secure shell protocol/static contract");
