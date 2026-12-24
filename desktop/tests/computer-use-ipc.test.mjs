// Fake-runner coverage for the computer-use IPC bridge, tools, preload and protocol.
// No real PowerShell, mouse, keyboard, window enumeration or screenshot runs here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { stripTypeScriptTypes } from "node:module";
import vm from "node:vm";
import { listWindows, getUiOutline, screenshot, click, typeText, keypress } from "../src/main/computer-use-win.ts";
import {
  callLocalTool, configureComputerUseTools, configureTools, hasLocalTool, isDangerousTool,
  listToolDefs, toolRoot, validateComputerUseScreenshotPath,
} from "../src/main/agent-tools.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const TMP = os.tmpdir();
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");

const SAMPLE_WINDOWS = [
  { title: " Editor ", processName: " Code.exe ", pid: 101, x: 10, y: 20, width: 800, height: 600, minimized: false },
  { title: "Terminal", processName: "WindowsTerminal.exe", pid: 202, x: -5, y: 0, width: 900, height: 700, minimized: true },
  { title: "", processName: "ignored", pid: 303, x: 0, y: 0, width: 10, height: 10 },
];
const SAMPLE_NODES = [
  { name: "Document", controlType: "Edit", automationId: "doc", bounds: { x: 1, y: 2, width: 300, height: 200 }, isEnabled: true, isOffscreen: false, depth: 0 },
  { name: "Status", controlType: "Text", automationId: "", bounds: { x: 3, y: 4, width: 100, height: 20 }, isEnabled: true, isOffscreen: false, depth: 1 },
  { name: "Overflow", controlType: "Button", automationId: "btn", bounds: { x: 5, y: 6, width: 80, height: 30 }, isEnabled: false, isOffscreen: false, depth: 1 },
];

/** A runner that only returns scripted JSON for each core script family. */
function fakeComputerUseRunner() {
  const calls = [];
  const state = { kills: 0 };
  const reply = (value) => ({ stdout: JSON.stringify(value), stderr: "", code: 0 });
  const runner = {
    async run(script, options) {
      const env = options && options.env ? options.env : {};
      const payload = env.CUW_PAYLOAD_B64 ? JSON.parse(Buffer.from(env.CUW_PAYLOAD_B64, "base64").toString("utf8")) : null;
      calls.push({ script, options, payload });
      if (script.includes("EnumWindows(")) return reply({ ok: true, windows: SAMPLE_WINDOWS });
      if (script.includes("AutomationElement]::RootElement")) return reply({ ok: true, window: { title: "Editor - sample" }, nodes: SAMPLE_NODES });
      if (script.includes("CopyFromScreen(")) return reply({ ok: true, width: 1280, height: 720 });
      if (script.includes("SetCursorPos(")) return reply({ ok: true });
      if (script.includes("Replace($cr")) return reply({ ok: true });
      if (script.includes("$p.send")) return reply({ ok: true });
      throw new Error("unexpected script routed to fake runner");
    },
    kill() { state.kills += 1; },
  };
  return { runner, calls, state };
}

function spyRunner() {
  const calls = [];
  return {
    calls,
    runner: { async run(script, options) { calls.push({ script, options }); return { stdout: "{\"ok\":true}", stderr: "", code: 0 }; } },
  };
}

function makeFixture() {
  const root = mkdtempSync(join(TMP, "hx-cu-ipc-"));
  const workspace = join(root, "workspace");
  const userData = join(root, "userData");
  mkdirSync(workspace, { recursive: true });
  mkdirSync(join(userData, "screenshots"), { recursive: true });
  return { root, workspace, userData };
}

function extractIpcBlock() {
  const text = read("src/main/main.ts");
  const start = text.indexOf("// ---------- computer use IPC ----------");
  const end = text.indexOf("// ---------- end computer use IPC ----------");
  assert.ok(start >= 0 && end > start, "main.ts must delimit the computer use IPC block");
  return text.slice(start, end + "// ---------- end computer use IPC ----------".length);
}

function createIpcHarness(runner, fixture) {
  const handlers = new Map();
  const senderChecks = { count: 0 };
  const context = vm.createContext({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    assertSender: () => { senderChecks.count += 1; },
    defaultPowerShellRunner: runner,
    listWindows, getUiOutline, screenshot, click, typeText, keypress,
    validateComputerUseScreenshotPath, toolRoot, os, join,
    app: { getPath: (name) => { assert.equal(name, "userData"); return fixture.userData; } },
  });
  const script = stripTypeScriptTypes(extractIpcBlock(), { mode: "strip" });
  new vm.Script(script + "\nregisterComputerUseIpc();", { filename: "main-computer-use-ipc.js" }).runInContext(context);
  const invoke = async (channel, input) => {
    const handler = handlers.get(channel);
    assert.ok(handler, "missing IPC handler: " + channel);
    const value = await handler({ sender: { getURL: () => "app://hymnix/index.html" } }, input);
    return value === undefined ? value : JSON.parse(JSON.stringify(value));
  };
  return { handlers, invoke, senderChecks };
}

test("main registers eight computer-use IPC handlers and routes them through the default runner", async () => {
  const fixture = makeFixture();
  const fake = fakeComputerUseRunner();
  const spy = spyRunner();
  configureTools(fixture.workspace);
  try {
    const { handlers, invoke, senderChecks } = createIpcHarness(fake.runner, fixture);
    assert.deepEqual([...handlers.keys()].sort(), [
      "computer-use:click", "computer-use:get-element", "computer-use:invoke-element", "computer-use:keypress", "computer-use:list-windows",
      "computer-use:screenshot", "computer-use:type-text", "computer-use:ui-outline",
    ]);
    const mainSource = read("src/main/main.ts");
    assert.ok(mainSource.includes("registerComputerUseIpc();"), "startup must register the computer-use IPC");
    assert.ok(mainSource.includes("configureComputerUseTools({ runner: defaultPowerShellRunner, screenshotDir: join(app.getPath(\"userData\"), \"screenshots\") });"), "tools must share the default runner and screenshot root");
    assert.ok(mainSource.includes("import { listWindows, getUiOutline, invokeElement, getElement, screenshot, click, typeText, keypress, defaultPowerShellRunner } from \"./computer-use-win.ts\";"));

    // list-windows: core normalizes titles and drops nameless windows.
    const windows = await invoke("computer-use:list-windows", {});
    assert.equal(windows.ok, true);
    assert.equal(windows.windows.length, 2);
    assert.deepEqual(windows.windows[0], { title: "Editor", processName: "Code.exe", pid: 101, x: 10, y: 20, width: 800, height: 600, minimized: false });
    assert.equal(windows.windows[1].title, "Terminal");

    // ui-outline: input reaches the script payload, nodes are capped by maxNodes.
    const outline = await invoke("computer-use:ui-outline", { windowTitle: "Editor", maxNodes: 2, runner: spy.runner, script: "ignored" });
    assert.equal(outline.ok, true);
    assert.equal(outline.windowTitle, "Editor - sample");
    assert.equal(outline.nodes.length, 2);
    assert.match(outline.text, /Document/);
    const outlineCall = fake.calls[fake.calls.length - 1];
    assert.deepEqual(outlineCall.payload, { windowTitle: "Editor", windowHandle: 0, maxNodes: 2, maxDepth: 12 });
    const beforeBadOutline = fake.calls.length;
    const badOutline = await invoke("computer-use:ui-outline", { windowTitle: 7 });
    assert.equal(badOutline.ok, false);
    assert.equal(badOutline.error.code, "invalid_argument");
    assert.equal(fake.calls.length, beforeBadOutline, "invalid ui-outline must not run PowerShell");

    // click: custom runner/script fields from the renderer never reach the core.
    const clicked = await invoke("computer-use:click", { x: 15, y: 25, button: "right", runner: spy.runner, script: "Remove-Item" });
    assert.deepEqual(clicked, { ok: true });
    const clickCall = fake.calls[fake.calls.length - 1];
    assert.deepEqual(clickCall.payload, { x: 15, y: 25, down: 0x0008, up: 0x0010 });
    assert.deepEqual(Object.keys(clickCall.payload).sort(), ["down", "up", "x", "y"]);
    assert.equal(spy.calls.length, 0, "renderer-supplied runner must be ignored");
    const beforeBadClick = fake.calls.length;
    for (const bad of [{ x: -1, y: 2 }, { x: 1.5, y: 2 }, { x: 1, y: 20001 }, { x: 1, y: 2, button: "back" }]) {
      const result = await invoke("computer-use:click", bad);
      assert.equal(result.ok, false);
      assert.equal(result.error.code, "invalid_argument");
    }
    assert.equal(fake.calls.length, beforeBadClick, "invalid click input must not run PowerShell");

    // type-text: exact text passes to the payload; overlong text is rejected first.
    const typed = await invoke("computer-use:type-text", { text: "hello 世界" });
    assert.deepEqual(typed, { ok: true });
    assert.deepEqual(fake.calls[fake.calls.length - 1].payload, { text: "hello 世界" });
    const beforeBadText = fake.calls.length;
    const tooLong = await invoke("computer-use:type-text", { text: "x".repeat(10_001) });
    assert.equal(tooLong.ok, false);
    assert.equal(tooLong.error.code, "invalid_argument");
    const emptyText = await invoke("computer-use:type-text", { text: "" });
    assert.equal(emptyText.error.code, "invalid_argument");
    assert.equal(fake.calls.length, beforeBadText);

    // keypress: whitelist maps Ctrl+a to ^a and rejects unsupported keys.
    const pressed = await invoke("computer-use:keypress", { keys: "Ctrl+a" });
    assert.deepEqual(pressed, { ok: true });
    assert.deepEqual(fake.calls[fake.calls.length - 1].payload, { send: "^a" });
    const named = await invoke("computer-use:keypress", { keys: "enter" });
    assert.deepEqual(named, { ok: true });
    assert.deepEqual(fake.calls[fake.calls.length - 1].payload, { send: "{ENTER}" });
    const beforeBadKey = fake.calls.length;
    for (const keys of ["Alt+F4", "Ctrl+Shift+a", "F1", ""]) {
      const result = await invoke("computer-use:keypress", { keys });
      assert.equal(result.ok, false);
      assert.equal(result.error.code, "invalid_argument");
    }
    assert.equal(fake.calls.length, beforeBadKey);

    // screenshot: default path lives in temp; the three allowed roots are accepted.
    const shotDefault = await invoke("computer-use:screenshot", {});
    assert.equal(shotDefault.ok, true);
    assert.ok(shotDefault.path.startsWith(TMP));
    assert.match(shotDefault.path, /\.png$/);
    assert.equal(shotDefault.width, 1280);
    assert.equal(shotDefault.height, 720);
    const suffix = "hx-cu-" + process.pid + "-" + Date.now() + ".png";
    for (const [label, target, display] of [
      ["temp", join(TMP, suffix), "primary"],
      ["userData", join(fixture.userData, "screenshots", suffix), 1],
      ["workspace", join(fixture.workspace, suffix), undefined],
    ]) {
      const result = await invoke("computer-use:screenshot", display === undefined ? { path: target, runner: spy.runner } : { path: target, display, runner: spy.runner });
      assert.equal(result.ok, true, label + " path should be allowed");
      assert.equal(result.path, target);
      const call = fake.calls[fake.calls.length - 1];
      assert.deepEqual(Object.keys(call.payload).sort(), ["display", "maxDim", "path", "temp", "windowHandle"]);
      assert.equal(call.payload.path, target);
      assert.equal(call.payload.maxDim, 8192);
      if (display !== undefined) assert.equal(call.payload.display, String(display));
    }
    assert.equal(spy.calls.length, 0);
    const beforeBadShots = fake.calls.length;
    const outside = join(ROOT, "computer-use-outside-shot.png");
    const traversal = join(TMP, "..", "computer-use-traversal-shot.png");
    const nonPng = join(TMP, "computer-use-shot.jpg");
    for (const [label, badPath] of [["outside", outside], ["traversal", traversal], ["non-png", nonPng]]) {
      const result = await invoke("computer-use:screenshot", { path: badPath, runner: spy.runner, script: "ignored" });
      assert.equal(result.ok, false, label + " path must be rejected");
      assert.equal(result.error.code, "invalid_argument");
    }
    for (const badPath of ["", 42, null]) {
      const result = await invoke("computer-use:screenshot", { path: badPath });
      assert.equal(result.ok, false);
      assert.equal(result.error.code, "invalid_argument");
    }
    const badDisplay = await invoke("computer-use:screenshot", { display: 99 });
    assert.equal(badDisplay.ok, false);
    assert.equal(badDisplay.error.code, "invalid_argument");
    assert.equal(fake.calls.length, beforeBadShots, "rejected screenshot inputs must not run PowerShell");
    assert.equal(spy.calls.length, 0);
    assert.equal(senderChecks.count, 28, "every IPC call must pass assertSender");
  } finally {
    configureTools("");
    rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("computer-use tools declare read-only vs approval-required schemas", () => {
  const defs = listToolDefs();
  const byName = new Map(defs.map((def) => [def.name, def]));
  const readOnly = ["computer.list_windows", "computer.get_ui_outline"];
  const writes = ["computer.screenshot", "computer.click", "computer.type_text", "computer.keypress"];
  for (const name of [...readOnly, ...writes]) {
    assert.equal(hasLocalTool(name), true, name + " must be registered");
    assert.ok(byName.get(name), name + " must be in listToolDefs");
  }
  for (const name of readOnly) assert.equal(isDangerousTool(name), false, name + " must be read-only");
  for (const name of writes) assert.equal(isDangerousTool(name), true, name + " must require approval");

  const list = byName.get("computer.list_windows");
  assert.equal(list.schema.type, "object");
  assert.equal(list.schema.properties.processName.maxLength, 128);

  const outline = byName.get("computer.get_ui_outline");
  assert.equal(outline.schema.properties.windowTitle.maxLength, 512);
  assert.equal(outline.schema.properties.maxNodes.minimum, 1);
  assert.equal(outline.schema.properties.maxNodes.maximum, 500);

  const shot = byName.get("computer.screenshot");
  assert.equal(shot.schema.properties.path.maxLength, 4096);
  assert.deepEqual(shot.schema.properties.display.anyOf, [{ type: "integer", minimum: 0, maximum: 31 }, { type: "string", enum: ["primary"] }]);

  const clickDef = byName.get("computer.click");
  assert.deepEqual(clickDef.schema.required, ["x", "y"]);
  for (const axis of ["x", "y"]) {
    assert.equal(clickDef.schema.properties[axis].type, "integer");
    assert.equal(clickDef.schema.properties[axis].minimum, 0);
    assert.equal(clickDef.schema.properties[axis].maximum, 20_000);
  }
  assert.deepEqual(clickDef.schema.properties.button.enum, ["left", "right", "middle"]);

  const typed = byName.get("computer.type_text");
  assert.deepEqual(typed.schema.required, ["text"]);
  assert.equal(typed.schema.properties.text.minLength, 1);
  assert.equal(typed.schema.properties.text.maxLength, 10_000);

  const keyed = byName.get("computer.keypress");
  assert.deepEqual(keyed.schema.required, ["keys"]);
  assert.equal(keyed.schema.properties.keys.minLength, 1);
  assert.equal(keyed.schema.properties.keys.maxLength, 64);
});

test("computer-use tools run through the configured fake runner and share the screenshot policy", async () => {
  const fixture = makeFixture();
  const fake = fakeComputerUseRunner();
  const spy = spyRunner();
  configureTools(fixture.workspace);
  configureComputerUseTools({ runner: fake.runner, screenshotDir: join(fixture.userData, "screenshots") });
  try {
    const listed = await callLocalTool("computer.list_windows", {});
    assert.equal(listed.ok, true);
    assert.equal(listed.result.ok, true);
    assert.equal(listed.result.windows.length, 2);
    assert.equal(listed.result.windows[0].title, "Editor");

    const outline = await callLocalTool("computer.get_ui_outline", { windowTitle: "Editor", maxNodes: 1 });
    assert.equal(outline.ok, true);
    assert.equal(outline.result.ok, true);
    assert.equal(outline.result.nodes.length, 1);
    assert.equal(outline.result.nodes[0].name, "Document");
    const badOutline = await callLocalTool("computer.get_ui_outline", { windowTitle: 9 });
    assert.equal(badOutline.ok, true);
    assert.equal(badOutline.result.ok, false);
    assert.equal(badOutline.result.error.code, "invalid_argument");

    const allowedShot = join(fixture.userData, "screenshots", "tool-shot.png");
    const shot = await callLocalTool("computer.screenshot", { path: allowedShot, display: "primary", runner: spy.runner, script: "ignored" });
    assert.equal(shot.ok, true);
    assert.equal(shot.result.ok, true);
    assert.equal(shot.result.path, allowedShot);
    assert.deepEqual(Object.keys(shot.result).sort(), ["height", "ok", "path", "width"]);
    assert.equal(spy.calls.length, 0);
    const beforeBadShot = fake.calls.length;
    for (const badPath of [join(ROOT, "outside-tool-shot.png"), join(TMP, "..", "outside-tool-shot.png"), join(TMP, "tool-shot.jpg")]) {
      const result = await callLocalTool("computer.screenshot", { path: badPath, runner: spy.runner });
      assert.equal(result.ok, true);
      assert.equal(result.result.ok, false);
      assert.equal(result.result.error.code, "invalid_argument");
    }
    assert.equal(fake.calls.length, beforeBadShot);
    assert.equal(spy.calls.length, 0);

    const clicked = await callLocalTool("computer.click", { x: 5, y: 6, button: "middle" });
    assert.equal(clicked.ok, true);
    assert.deepEqual(clicked.result, { ok: true });
    assert.deepEqual(fake.calls[fake.calls.length - 1].payload, { x: 5, y: 6, down: 0x0020, up: 0x0040 });
    const beforeBadClick = fake.calls.length;
    const badClick = await callLocalTool("computer.click", { x: 20001, y: 0 });
    assert.equal(badClick.ok, true);
    assert.equal(badClick.result.ok, false);
    assert.equal(badClick.result.error.code, "invalid_argument");
    assert.equal(fake.calls.length, beforeBadClick);

    const typed = await callLocalTool("computer.type_text", { text: "abc" });
    assert.equal(typed.result.ok, true);
    assert.deepEqual(fake.calls[fake.calls.length - 1].payload, { text: "abc" });
    const beforeBadText = fake.calls.length;
    const tooLong = await callLocalTool("computer.type_text", { text: "x".repeat(10_001) });
    assert.equal(tooLong.result.ok, false);
    assert.equal(tooLong.result.error.code, "invalid_argument");
    assert.equal(fake.calls.length, beforeBadText);

    const named = await callLocalTool("computer.keypress", { keys: "Ctrl+Enter" });
    assert.equal(named.result.ok, true);
    assert.deepEqual(fake.calls[fake.calls.length - 1].payload, { send: "^{ENTER}" });
    const beforeBadKey = fake.calls.length;
    const badKey = await callLocalTool("computer.keypress", { keys: "Alt+F4" });
    assert.equal(badKey.result.ok, false);
    assert.equal(badKey.result.error.code, "invalid_argument");
    assert.equal(fake.calls.length, beforeBadKey);

    // The exported validator is the same policy the main IPC block uses.
    assert.equal(validateComputerUseScreenshotPath(allowedShot, [fixture.userData + "/screenshots"]).ok, true);
    assert.equal(validateComputerUseScreenshotPath(join(ROOT, "outside-tool-shot.png"), [TMP, join(fixture.userData, "screenshots"), fixture.workspace]).ok, false);
    assert.equal(validateComputerUseScreenshotPath(join(TMP, "..", "x.png"), [TMP]).ok, false);
    const narrowRoot = join(TMP, "hx-cu-narrow-root");
    assert.equal(validateComputerUseScreenshotPath(join(narrowRoot, "shot.png"), [narrowRoot]).ok, true);
    assert.equal(validateComputerUseScreenshotPath(join(narrowRoot + "-evil", "shot.png"), [narrowRoot]).ok, false, "a sibling prefix must not pass containment");
  } finally {
    configureComputerUseTools(null);
    configureTools("");
    rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("preload exposes window.hymnix.computerUse -> computer-use IPC channels", async () => {
  const calls = [];
  let exposed = null;
  let script = stripTypeScriptTypes(read("src/preload/preload.ts"), { mode: "strip" });
  script = script.replace(/import\s*\{[^}]*\}\s*from\s*"electron";/, "const { contextBridge, ipcRenderer } = globalThis.__electron;");
  script = script.replace(/import\s+type[^;]*;/g, "");
  const context = vm.createContext({
    __electron: {
      contextBridge: { exposeInMainWorld: (name, api) => { exposed = { name, api }; } },
      ipcRenderer: {
        invoke: async (channel, payload) => { calls.push({ channel, payload }); return { ok: true, marker: calls.length }; },
        on: () => {}, send: () => {}, removeListener: () => {},
      },
    },
  });
  new vm.Script(script, { filename: "preload-computer-use.js" }).runInContext(context);
  assert.ok(exposed, "preload must expose a window bridge");
  assert.equal(exposed.name, "hymnix");
  const api = exposed.api.computerUse;
  assert.ok(api, "hymnix.computerUse must exist");
  for (const name of ["listWindows", "uiOutline", "screenshot", "click", "typeText", "keypress"]) {
    assert.equal(typeof api[name], "function", name + " must be exposed");
  }
  assert.deepEqual(await api.listWindows(), { ok: true, marker: 1 });
  await api.uiOutline({ windowTitle: "Editor", maxNodes: 5 });
  await api.uiOutline();
  await api.screenshot({ path: join(TMP, "preload-shot.png"), display: "primary" });
  await api.screenshot();
  await api.click({ x: 1, y: 2, button: "left" });
  await api.typeText({ text: "hello" });
  await api.keypress({ keys: "Ctrl+a" });
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    { channel: "computer-use:list-windows", payload: {} },
    { channel: "computer-use:ui-outline", payload: { windowTitle: "Editor", maxNodes: 5 } },
    { channel: "computer-use:ui-outline", payload: {} },
    { channel: "computer-use:screenshot", payload: { path: join(TMP, "preload-shot.png"), display: "primary" } },
    { channel: "computer-use:screenshot", payload: {} },
    { channel: "computer-use:click", payload: { x: 1, y: 2, button: "left" } },
    { channel: "computer-use:type-text", payload: { text: "hello" } },
    { channel: "computer-use:keypress", payload: { keys: "Ctrl+a" } },
  ]);
});

test("protocol declares the computer-use result shapes and API matching the core", () => {
  const protocol = read("src/shared/protocol.ts");
  for (const token of [
    "export type ComputerUseError = { code: string; message: string };",
    "export type ComputerUseResult<T extends object = {}> = ({ ok: true } & T) | { ok: false; error: ComputerUseError };",
    "export type ComputerUseWindowInfo = { title: string; processName: string; pid: number; x: number; y: number; width: number; height: number; minimized?: boolean };",
    "export type ComputerUseUiNode = { name: string; controlType: string; automationId: string; bounds: ComputerUseBounds; isEnabled: boolean; isOffscreen: boolean; depth?: number };",
    "windows: ComputerUseWindowInfo[]",
    "windowTitle: string; nodes: ComputerUseUiNode[]; text: string",
    "path: string; width: number; height: number",
    "listWindows(): Promise<ComputerUseListWindowsResult>;",
    "uiOutline(input?: ComputerUseUiOutlineInput): Promise<ComputerUseUiOutlineResult>;",
    "screenshot(input?: ComputerUseScreenshotInput): Promise<ComputerUseScreenshotResult>;",
    "click(input: ComputerUseClickInput): Promise<ComputerUseResult>;",
    "typeText(input: ComputerUseTypeTextInput): Promise<ComputerUseResult>;",
    "keypress(input: ComputerUseKeypressInput): Promise<ComputerUseResult>;",
    "computerUse: ComputerUseApi;",
  ]) assert.ok(protocol.includes(token), "protocol missing: " + token);
});
