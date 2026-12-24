import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  listWindows, getUiOutline, invokeElement, getElement, screenshot, click, scroll, drag, hover, toggleMouse, typeText, keypress,
  buildPowerShellArgs, encodePowerShellCommand, redactLogText,
  DEFAULT_TIMEOUT_MS, MAX_OUTLINE_NODES, MAX_CAPTURE_DIM, MAX_TEXT_LENGTH, MAX_COORD,
} from "../src/main/computer-use-win.ts";

// Every test injects a fake runner; no PowerShell, mouse, keyboard or real screenshot runs.
function fake(handler) {
  const calls = { count: 0, kills: 0, scripts: [], options: [] };
  const runner = {
    run(script, options) { calls.count++; calls.scripts.push(script); calls.options.push(options); return Promise.resolve().then(() => handler(script, options, calls)); },
    kill() { calls.kills++; },
  };
  return { runner, calls };
}
const reply = (value) => fake(() => ({ stdout: JSON.stringify(value), stderr: "", code: 0 }));
const payload = (options) => JSON.parse(Buffer.from(options.env.CUW_PAYLOAD_B64, "base64").toString("utf8"));

test("listWindows parses, filters empty/zero-size entries and caps at 100", async () => {
  const raw = [
    { title: "   ", pid: 1, x: 0, y: 0, width: 10, height: 10 },
    { title: "Zero", pid: 2, x: 0, y: 0, width: 0, height: 10 },
    { title: "NoPid", x: 0, y: 0, width: 10, height: 10 },
    null,
  ];
  for (let i = 0; i < 120; i++) raw.push({ title: ` Window ${i} `, processName: i === 0 ? "notepad" : "", pid: 100 + i, x: -10 + i, y: i, width: 800, height: 600, minimized: i === 0 });
  const { runner, calls } = reply({ ok: true, windows: raw });
  const logs = [];
  const result = await listWindows({ runner, onLog: (line) => logs.push(line) });
  assert.equal(result.ok, true);
  assert.equal(result.windows.length, 100);
  assert.deepEqual(result.windows[0], { title: "Window 0", processName: "notepad", pid: 100, x: -10, y: 0, width: 800, height: 600, minimized: true });
  assert.ok(result.windows.every((w) => w.title && w.width > 0 && w.height > 0));
  assert.equal(calls.options[0].timeoutMs, DEFAULT_TIMEOUT_MS);
  assert.match(calls.scripts[0], /EnumWindows/);
  assert.match(calls.scripts[0], /GetWindowRect/);
  assert.match(calls.scripts[0], /Get-Process/);
  assert.deepEqual(logs, ["listWindows count=100"]);
});

test("listWindows kills the runner on timeout and maps failures without throwing", async () => {
  let observed;
  let kills = 0;
  const hanging = { run(script, opts) { observed = opts; return new Promise(() => {}); }, kill() { kills++; } };
  const started = Date.now();
  const timed = await listWindows({ runner: hanging, timeoutMs: 30 });
  assert.equal(timed.ok, false);
  assert.equal(timed.error.code, "timeout");
  assert.equal(kills, 1);
  assert.equal(observed.timeoutMs, 30);
  assert.ok(Date.now() - started < 400);
  const reported = await listWindows({ runner: { run: async () => ({ stdout: "", stderr: "", code: null, timedOut: true }) } });
  assert.equal(reported.error.code, "timeout");
  const rejected = fake(() => { throw new Error("spawn EACCES"); });
  const r1 = await listWindows({ runner: rejected.runner });
  assert.equal(r1.ok, false);
  assert.equal(r1.error.code, "runner_error");
  const nonzero = fake(() => ({ stdout: "", stderr: "denied " + "x".repeat(5000), code: 5 }));
  const r2 = await listWindows({ runner: nonzero.runner });
  assert.equal(r2.ok, false);
  assert.equal(r2.error.code, "nonzero_exit");
  assert.match(r2.error.message, /code 5/);
  assert.match(r2.error.message, /redacted/);
  assert.ok(r2.error.message.length < 400);
  const bad = fake(() => ({ stdout: "not json " + "y".repeat(1000), stderr: "", code: 0 }));
  const r3 = await listWindows({ runner: bad.runner });
  assert.equal(r3.ok, false);
  assert.equal(r3.error.code, "invalid_output");
  assert.ok(r3.error.message.length < 400);
  const missingRunner = await listWindows({});
  assert.equal(missingRunner.ok, false);
  assert.equal(missingRunner.error.code, "invalid_argument");
});

test("getUiOutline filters, caps, formats text, clamps options and hides windowTitle", async () => {
  const raw = [
    null, "bad", {}, { name: "", controlType: "", automationId: "" },
    { name: "Main", controlType: "Window", automationId: "main", bounds: { x: 0, y: 0, width: 800, height: 600 }, isEnabled: true, isOffscreen: false, depth: 0 },
    { name: "Too deep", controlType: "Button", automationId: "deep", bounds: { x: 0, y: 0, width: 1, height: 1 }, depth: 13 },
    { name: "OK", controlType: "Button", automationId: "ok", bounds: { x: 10, y: 20, width: 75, height: 24 }, isEnabled: true, isOffscreen: false, depth: 1 },
    { name: "Cancel", controlType: "Button", automationId: "cancel", bounds: { x: 100, y: 20, width: 75, height: 24 }, isEnabled: false, isOffscreen: true, depth: 1 },
    { name: "Fourth", controlType: "Edit", automationId: "fourth", bounds: { x: 0, y: 0, width: 10, height: 10 }, depth: 1 },
  ];
  const title = '\"; Remove-Item -Recurse C:\\ #';
  const { runner, calls } = reply({ ok: true, window: { title: "Demo" }, nodes: raw });
  const res = await getUiOutline({ runner, windowTitle: title, maxNodes: 3 });
  assert.equal(res.ok, true);
  assert.deepEqual(res.nodes.map((n) => n.name), ["Main", "OK", "Cancel"]);
  assert.deepEqual(res.nodes[1].bounds, { x: 10, y: 20, width: 75, height: 24 });
  assert.equal(res.windowTitle, "Demo");
  assert.match(res.text, /\[Window\] "Main"/);
  assert.match(res.text, /\[Button\] "Cancel".*disabled offscreen/);
  assert.doesNotMatch(res.text, /Fourth/);
  const p = payload(calls.options[0]);
  assert.equal(p.maxNodes, 3);
  assert.equal(p.maxDepth, 12);
  assert.equal(p.windowTitle, title);
  assert.ok(!calls.scripts[0].includes("Remove-Item"));
  assert.match(calls.scripts[0], /UIAutomationClient/);
  assert.match(calls.scripts[0], /ControlViewWalker/);
  const defaults = reply({ ok: true, nodes: [] });
  await getUiOutline({ runner: defaults.runner });
  assert.equal(payload(defaults.calls.options[0]).maxNodes, 200);
  const capped = reply({ ok: true, nodes: [] });
  await getUiOutline({ runner: capped.runner, maxNodes: 99999 });
  assert.equal(payload(capped.calls.options[0]).maxNodes, MAX_OUTLINE_NODES);
  const missing = reply({ ok: false, code: "window_not_found", message: "No window" });
  const noWindow = await getUiOutline({ runner: missing.runner, windowTitle: "Nope" });
  assert.equal(noWindow.ok, false);
  assert.equal(noWindow.error.code, "window_not_found");
});

test("screenshot validates PNG path/display, encodes path, defaults to tmpdir and bounds dimensions", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "cuw-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { runner, calls } = reply({ ok: true, width: 1920, height: 1080 });
  const badExt = await screenshot({ runner, path: join(dir, "shot.jpg") });
  assert.equal(badExt.ok, false);
  assert.equal(badExt.error.code, "invalid_argument");
  const badDisplay = await screenshot({ runner, path: join(dir, "ok.png"), display: 99 });
  assert.equal(badDisplay.ok, false);
  assert.equal(badDisplay.error.code, "invalid_argument");
  assert.equal(calls.count, 0);
  const target = join(dir, "shot.PNG");
  const ok = await screenshot({ runner, path: target, display: 1 });
  assert.deepEqual(ok, { ok: true, path: resolve(target), width: 1920, height: 1080 });
  const p = payload(calls.options[0]);
  assert.equal(p.path, resolve(target));
  assert.equal(p.display, "1");
  assert.equal(p.maxDim, MAX_CAPTURE_DIM);
  assert.ok(p.temp.startsWith(resolve(target)));
  assert.match(calls.scripts[0], /CopyFromScreen/);
  assert.ok(!calls.scripts[0].includes("shot.PNG"));
  const def = reply({ ok: true, width: 1280, height: 720 });
  const fallback = await screenshot({ runner: def.runner, display: "primary" });
  assert.equal(fallback.ok, true);
  assert.ok(fallback.path.startsWith(tmpdir()) && fallback.path.endsWith(".png"));
  const dp = payload(def.calls.options[0]);
  assert.equal(dp.path, fallback.path);
  assert.equal(dp.display, "primary");
  const huge = await screenshot({ runner: reply({ ok: true, width: MAX_CAPTURE_DIM + 1, height: 10 }).runner, path: join(dir, "huge.png") });
  assert.equal(huge.ok, false);
  assert.equal(huge.error.code, "invalid_output");
});

test("screenshot cleans partial temp/target on failure but keeps a pre-existing target", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "cuw-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const target = join(dir, "partial.png");
  let seen;
  const runner1 = { async run(script, options) { seen = payload(options); writeFileSync(seen.temp, "partial"); writeFileSync(seen.path, "partial"); return { stdout: "", stderr: "capture failed", code: 1 }; } };
  const failed = await screenshot({ runner: runner1, path: target });
  assert.equal(failed.ok, false);
  assert.equal(failed.error.code, "nonzero_exit");
  assert.equal(existsSync(target), false);
  assert.equal(existsSync(seen.temp), false);
  const keep = join(dir, "keep.png");
  writeFileSync(keep, "old");
  let seen2;
  const runner2 = { async run(script, options) { seen2 = payload(options); writeFileSync(seen2.temp, "new-partial"); return { stdout: "", stderr: "failed", code: 2 }; } };
  const failed2 = await screenshot({ runner: runner2, path: keep });
  assert.equal(failed2.ok, false);
  assert.equal(existsSync(keep), true);
  assert.equal(existsSync(seen2.temp), false);
});

test("click validates bounds/button and sends values only through env/base64 + -EncodedCommand", async () => {
  const { runner, calls } = reply({ ok: true });
  const ok = await click({ runner, x: 1234, y: 4321, button: "right" });
  assert.deepEqual(ok, { ok: true });
  assert.deepEqual(payload(calls.options[0]), { x: 1234, y: 4321, down: 8, up: 16 });
  const script = calls.scripts[0];
  assert.ok(!script.includes("1234") && !script.includes("4321"));
  assert.match(script, /SetCursorPos/);
  assert.match(script, /mouse_event/);
  const args = buildPowerShellArgs(script);
  assert.equal(args[args.length - 2], "-EncodedCommand");
  assert.equal(args[args.length - 1], encodePowerShellCommand(script));
  assert.equal(Buffer.from(args[args.length - 1], "base64").toString("utf16le"), script);
  assert.ok(!args.join(" ").includes("SetCursorPos"));
  for (const [x, y] of [[-1, 0], [0, MAX_COORD + 1], [1.5, 2], ["10", 2], [NaN, 2]]) {
    const res = await click({ runner, x, y });
    assert.equal(res.ok, false);
    assert.equal(res.error.code, "invalid_argument");
  }
  const badButton = await click({ runner, x: 1, y: 1, button: "back" });
  assert.equal(badButton.ok, false);
  assert.equal(calls.count, 1);
});

test("typeText sends text only as base64 env, enforces cap, and logs no text", async () => {
  const secret = 'Hello "); Remove-Item -Recurse C:\\ #';
  const { runner, calls } = reply({ ok: true });
  const logs = [];
  const ok = await typeText({ runner, text: secret, onLog: (line) => logs.push(line) });
  assert.deepEqual(ok, { ok: true });
  assert.deepEqual(payload(calls.options[0]), { text: secret });
  assert.ok(!calls.scripts[0].includes(secret));
  assert.ok(!calls.scripts[0].includes("Remove-Item"));
  assert.match(calls.scripts[0], /SendKeys/);
  assert.deepEqual(logs, ["typeText chars=" + secret.length]);
  assert.ok(!logs[0].includes("Hello"));
  const tooLong = await typeText({ runner, text: "a".repeat(MAX_TEXT_LENGTH + 1) });
  assert.equal(tooLong.ok, false);
  assert.equal(tooLong.error.code, "invalid_argument");
  assert.equal((await typeText({ runner, text: "" })).ok, false);
  assert.equal((await typeText({ runner, text: "a\u0000b" })).ok, false);
  assert.equal(calls.count, 1);
  const max = reply({ ok: true });
  assert.equal((await typeText({ runner: max.runner, text: "a".repeat(MAX_TEXT_LENGTH) })).ok, true);
});

test("keypress enforces a strict whitelist and maps Ctrl combos", async () => {
  const valid = [["Enter", "{ENTER}"], ["a", "a"], ["Ctrl+C", "^C"], ["ctrl+tab", "^{TAB}"], ["Up", "{UP}"]];
  for (const [keys, send] of valid) {
    const { runner, calls } = reply({ ok: true });
    const res = await keypress({ runner, keys });
    assert.equal(res.ok, true, keys);
    assert.deepEqual(payload(calls.options[0]), { send });
    assert.ok(!calls.scripts[0].includes(JSON.stringify({ send })));
    assert.equal(calls.count, 1);
  }
  const { runner, calls } = reply({ ok: true });
  const malicious = ["Enter; calc", "Ctrl+C; Remove-Item x", "a{b}", "{ENTER}", "F4", "Ctrl+Shift+C", "Ctrl++", "Ctrl+", "Space", "Ctrl+;", "x".repeat(65)];
  for (const keys of malicious) {
    const res = await keypress({ runner, keys });
    assert.equal(res.ok, false, keys);
    assert.equal(res.error.code, "invalid_argument");
  }
  assert.equal((await keypress({ runner, keys: 5 })).ok, false);
  assert.equal((await keypress({ runner })).ok, false);
  assert.equal(calls.count, 0);
});

test("redactLogText bounds huge text and long tokens", () => {
  const huge = redactLogText("word ".repeat(1000), 120);
  assert.ok(huge.length <= 120);
  assert.match(huge, /redacted/);
  assert.equal(redactLogText("ok".repeat(50), 500), "ok".repeat(50));
  const token = redactLogText("prefix " + "Q".repeat(300) + " suffix", 240);
  assert.match(token, /\[redacted\]/);
  assert.ok(redactLogText("a\nb\u0000c", 240) === "a b c");
});

test("screenshot windowHandle is validated and forwarded to the capture payload", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "cuw-win-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { runner, calls } = reply({ ok: true, width: 420, height: 240 });
  for (const windowHandle of [0, -1, 1.5, 4294967296, "123"]) {
    const bad = await screenshot({ runner, path: join(dir, "shot.png"), windowHandle });
    assert.equal(bad.ok, false);
    assert.equal(bad.error.code, "invalid_argument");
  }
  assert.equal(calls.count, 0);
  const ok = await screenshot({ runner, path: join(dir, "shot.png"), windowHandle: 32245506 });
  assert.deepEqual(ok, { ok: true, path: resolve(join(dir, "shot.png")), width: 420, height: 240 });
  const p = payload(calls.options[0]);
  assert.equal(p.windowHandle, 32245506);
  assert.ok(calls.scripts[0].includes("PrintWindow"));
});

test("invokeElement validates input, forwards name/value and reads the action", async () => {
  const badName = await invokeElement({ runner: (() => { throw new Error("no"); }), elementName: "" });
  assert.equal(badName.ok, false);
  assert.equal(badName.error.code, "invalid_argument");
  const badValue = await invokeElement({ runner: (() => { throw new Error("no"); }), elementName: "Ok", value: "bad\u0007" });
  assert.equal(badValue.ok, false);
  assert.equal(badValue.error.code, "invalid_argument");
  const { runner, calls } = reply({ ok: true, windowTitle: "Demo", elementName: "Click Me", controlType: "Button", action: "invoke" });
  const ok = await invokeElement({ runner, windowTitle: "Demo", elementName: "Click Me", controlType: "Button" });
  assert.deepEqual(ok, { ok: true, windowTitle: "Demo", elementName: "Click Me", controlType: "Button", action: "invoke" });
  const p = payload(calls.options[0]);
  assert.equal(p.elementName, "Click Me");
  assert.equal(p.controlType, "Button");
  assert.equal(p.setValue, false);
  assert.ok(calls.scripts[0].includes("InvokePattern"));
  const set = await invokeElement({ runner: reply({ ok: true, windowTitle: "Demo", elementName: "InputBox", controlType: "Edit", action: "set_value" }).runner, windowTitle: "Demo", elementName: "InputBox", value: "hello orbit" });
  assert.equal(set.ok, true);
  assert.equal(set.action, "set_value");
  const missing = await invokeElement({ runner: reply({ ok: false, code: "element_not_found", message: "No enabled matching UI element was found" }).runner, elementName: "Nope" });
  assert.equal(missing.ok, false);
  assert.equal(missing.error.code, "element_not_found");
});

test("getElement reads element metadata and redacts password values", async () => {
  const bad = await getElement({ runner: (() => { throw new Error("no"); }), elementName: "" });
  assert.equal(bad.ok, false);
  assert.equal(bad.error.code, "invalid_argument");
  const { runner, calls } = reply({ ok: true, windowTitle: "Demo", elementName: "InputBox", controlType: "Edit", automationId: "input", value: "hello orbit", isPassword: false, isReadOnly: false, helpText: " Enter a name ", isEnabled: true, isOffscreen: false, bounds: { x: 10, y: 20, width: 100, height: 30 } });
  const ok = await getElement({ runner, windowTitle: "Demo", elementName: "InputBox" });
  assert.equal(ok.ok, true);
  assert.equal(ok.value, "hello orbit");
  assert.equal(ok.controlType, "Edit");
  assert.equal(ok.bounds.width, 100);
  assert.equal(ok.isReadOnly, false);
  assert.equal(ok.helpText, "Enter a name");
  const p = payload(calls.options[0]);
  assert.equal(p.elementName, "InputBox");
  assert.ok(calls.scripts[0].includes("ValuePattern"));
  assert.ok(calls.scripts[0].includes("IsReadOnly"));
  assert.ok(calls.scripts[0].includes("HelpText"));
  const hidden = await getElement({ runner: reply({ ok: true, windowTitle: "Demo", elementName: "Password", controlType: "Edit", automationId: "", value: "secret", isPassword: true, isEnabled: true, isOffscreen: false, bounds: { x: 0, y: 0, width: 50, height: 20 } }).runner, elementName: "Password" });
  assert.equal(hidden.ok, true);
  assert.equal(hidden.isPassword, true);
  assert.equal(hidden.value, undefined);
  const missing = await getElement({ runner: reply({ ok: false, code: "element_not_found", message: "No enabled matching UI element was found" }).runner, elementName: "Nope" });
  assert.equal(missing.ok, false);
  assert.equal(missing.error.code, "element_not_found");
});

test("invokeElement supports explicit actions and rejects bad action/value combinations", async () => {
  const badAction = await invokeElement({ runner: (() => { throw new Error("no"); }), elementName: "X", action: "explode" });
  assert.equal(badAction.ok, false);
  assert.equal(badAction.error.code, "invalid_argument");
  const combo = await invokeElement({ runner: (() => { throw new Error("no"); }), elementName: "X", action: "scroll_down", value: "x" });
  assert.equal(combo.ok, false);
  assert.equal(combo.error.code, "invalid_argument");
  const scrollFake = reply({ ok: true, windowTitle: "Demo", elementName: "Scroller", controlType: "Pane", action: "page_down" });
  const scroll = await invokeElement({ runner: scrollFake.runner, windowTitle: "Demo", elementName: "Scroller", action: "page_down" });
  assert.equal(scroll.ok, true);
  assert.equal(scroll.action, "page_down");
  assert.equal(payload(scrollFake.calls.options[0]).action, "page_down");
  const expandFake = reply({ ok: true, windowTitle: "Demo", elementName: "Details", controlType: "Group", action: "expand" });
  const expand = await invokeElement({ runner: expandFake.runner, windowTitle: "Demo", elementName: "Details", action: "expand" });
  assert.equal(expand.ok, true);
  assert.equal(payload(expandFake.calls.options[0]).action, "expand");
  assert.ok(expandFake.calls.scripts[0].includes("ExpandCollapsePattern"));
  assert.ok(expandFake.calls.scripts[0].includes("ScrollPattern"));
});

test("invokeElement set_range parses finite numbers, forwards rangeValue and reports structured errors", async () => {
  const noRunner = { run() { throw new Error("should not run"); } };
  const missing = await invokeElement({ runner: noRunner, elementName: "Volume", action: "set_range" });
  assert.equal(missing.ok, false);
  assert.equal(missing.error.code, "invalid_argument");
  for (const value of ["", "   ", "abc", "NaN", "Infinity", "-Infinity", "1e999", "0x10", "7,5", "7; calc", "7\u0007", null, 7]) {
    const res = await invokeElement({ runner: noRunner, elementName: "Volume", action: "set_range", value });
    assert.equal(res.ok, false, String(value));
    assert.equal(res.error.code, "invalid_argument");
  }
  const { runner, calls } = reply({ ok: true, windowTitle: "Demo", elementName: "Volume", controlType: "Slider", action: "set_range" });
  const logs = [];
  const ok = await invokeElement({ runner, windowTitle: "Demo", automationId: "Volume", action: "set_range", value: "7", onLog: (line) => logs.push(line) });
  assert.deepEqual(ok, { ok: true, windowTitle: "Demo", elementName: "Volume", controlType: "Slider", action: "set_range" });
  const p = payload(calls.options[0]);
  assert.equal(p.action, "set_range");
  assert.equal(p.rangeValue, 7);
  assert.equal(p.setValue, false);
  assert.equal(p.value, "");
  const script = calls.scripts[0];
  assert.match(script, /RangeValuePattern/);
  assert.match(script, /\$pattern\.SetValue\(\$targetValue\)/);
  assert.match(script, /Current\.Minimum/);
  assert.match(script, /Current\.Maximum/);
  assert.match(script, /value_out_of_range/);
  assert.deepEqual(logs, ["invokeElement action=set_range"]);

  const decimal = reply({ ok: true, windowTitle: "Demo", elementName: "Volume", controlType: "Slider", action: "set_range" });
  const dec = await invokeElement({ runner: decimal.runner, elementName: "Volume", action: "set_range", value: " 3.5 " });
  assert.equal(dec.ok, true);
  assert.equal(payload(decimal.calls.options[0]).rangeValue, 3.5);

  const negative = reply({ ok: true, windowTitle: "Demo", elementName: "Temp", controlType: "Spinner", action: "set_range" });
  const neg = await invokeElement({ runner: negative.runner, elementName: "Temp", action: "set_range", value: "-2.25e1" });
  assert.equal(neg.ok, true);
  assert.equal(payload(negative.calls.options[0]).rangeValue, -22.5);

  const outOfRange = await invokeElement({ runner: reply({ ok: false, code: "value_out_of_range", message: "value must be between 0 and 10" }).runner, elementName: "Volume", action: "set_range", value: "11" });
  assert.equal(outOfRange.ok, false);
  assert.equal(outOfRange.error.code, "value_out_of_range");
  assert.match(outOfRange.error.message, /between 0 and 10/);

  const notActionable = await invokeElement({ runner: reply({ ok: false, code: "element_not_actionable", message: "The element does not support RangeValuePattern" }).runner, elementName: "Button", action: "set_range", value: "7" });
  assert.equal(notActionable.ok, false);
  assert.equal(notActionable.error.code, "element_not_actionable");
  assert.match(notActionable.error.message, /RangeValuePattern/);

  const combo = await invokeElement({ runner: noRunner, elementName: "Volume", action: "invoke", value: "7" });
  assert.equal(combo.ok, false);
  assert.equal(combo.error.code, "invalid_argument");
});

test("invokeElement and getElement match by automationId without elementName", async () => {
  const invFake = reply({ ok: true, windowTitle: "Demo", elementName: "Click Me", controlType: "Button", action: "invoke" });
  const inv = await invokeElement({ runner: invFake.runner, windowTitle: "Demo", automationId: "ClickMe" });
  assert.equal(inv.ok, true);
  assert.equal(inv.action, "invoke");
  const invPayload = payload(invFake.calls.options[0]);
  assert.equal(invPayload.automationId, "ClickMe");
  assert.equal(invPayload.elementName, "");
  assert.ok(invFake.calls.scripts[0].includes("$wantedAutomationId"));
  const getFake = reply({ ok: true, windowTitle: "Demo", elementName: "InputBox", controlType: "Edit", automationId: "InputBox", value: "abc", isPassword: false, isEnabled: true, isOffscreen: false, bounds: { x: 0, y: 0, width: 10, height: 10 } });
  const got = await getElement({ runner: getFake.runner, windowTitle: "Demo", automationId: "InputBox" });
  assert.equal(got.ok, true);
  assert.equal(got.value, "abc");
  assert.equal(payload(getFake.calls.options[0]).automationId, "InputBox");
});

test("index selects the nth matching element and is validated", async () => {
  const bad = await invokeElement({ runner: (() => { throw new Error("no"); }), elementName: "Dup", index: 100 });
  assert.equal(bad.ok, false);
  assert.equal(bad.error.code, "invalid_argument");
  const neg = await getElement({ runner: (() => { throw new Error("no"); }), elementName: "Dup", index: -1 });
  assert.equal(neg.ok, false);
  assert.equal(neg.error.code, "invalid_argument");
  const fake = reply({ ok: true, windowTitle: "Demo", elementName: "Dup", controlType: "Button", action: "invoke" });
  const ok = await invokeElement({ runner: fake.runner, windowTitle: "Demo", elementName: "Dup", index: 1 });
  assert.equal(ok.ok, true);
  assert.equal(payload(fake.calls.options[0]).index, 1);
  assert.ok(fake.calls.scripts[0].includes("$wantedIndex"));
  const getFake = reply({ ok: true, windowTitle: "Demo", elementName: "Dup", controlType: "Button", automationId: "", value: "", isPassword: false, isEnabled: true, isOffscreen: false, bounds: { x: 0, y: 0, width: 1, height: 1 } });
  const got = await getElement({ runner: getFake.runner, windowTitle: "Demo", elementName: "Dup", index: 1 });
  assert.equal(got.ok, true);
  assert.equal(payload(getFake.calls.options[0]).index, 1);
});

test("invokeElement accepts scroll_into_view and focus actions", async () => {
  for (const action of ["scroll_into_view", "focus"]) {
    const fake = reply({ ok: true, windowTitle: "Demo", elementName: "Item", controlType: "ListItem", action });
    const result = await invokeElement({ runner: fake.runner, windowTitle: "Demo", elementName: "Item", action });
    assert.equal(result.ok, true, action);
    assert.equal(result.action, action);
    assert.equal(payload(fake.calls.options[0]).action, action);
    assert.ok(fake.calls.scripts[0].includes("ScrollItemPattern"));
    assert.ok(fake.calls.scripts[0].includes("SetFocus"));
  }
});

test("invokeElement and getElement accept windowHandle and validate its range", async () => {
  const bad = await invokeElement({ runner: (() => { throw new Error("no"); }), windowHandle: 0, elementName: "Box" });
  assert.equal(bad.ok, false);
  assert.equal(bad.error.code, "invalid_argument");
  const badGet = await getElement({ runner: (() => { throw new Error("no"); }), windowHandle: 4294967296, elementName: "Box" });
  assert.equal(badGet.ok, false);
  assert.equal(badGet.error.code, "invalid_argument");
  const fake = reply({ ok: true, windowTitle: "Demo", elementName: "Box", controlType: "Button", action: "invoke" });
  const invoked = await invokeElement({ runner: fake.runner, windowHandle: 12345, elementName: "Box" });
  assert.equal(invoked.ok, true);
  assert.equal(payload(fake.calls.options[0]).windowHandle, 12345);
  assert.ok(fake.calls.scripts[0].includes("FromHandle"));
  assert.ok(fake.calls.scripts[0].includes("$wantedHandle"));
  const getFake = reply({ ok: true, windowTitle: "Demo", elementName: "Box", controlType: "Button", automationId: "", value: "", isPassword: false, isEnabled: true, isOffscreen: false, bounds: { x: 0, y: 0, width: 1, height: 1 } });
  const got = await getElement({ runner: getFake.runner, windowHandle: 12345, elementName: "Box" });
  assert.equal(got.ok, true);
  assert.equal(payload(getFake.calls.options[0]).windowHandle, 12345);
});

test("listWindows filters by processName case-insensitively and validates length", async () => {
  const raw = [
    { title: "Chrome A", processName: "chrome", pid: 10, x: 0, y: 0, width: 800, height: 600 },
    { title: "Note", processName: "Notepad", pid: 11, x: 0, y: 0, width: 400, height: 300 },
    { title: "Chrome B", processName: "chrome", pid: 12, x: 0, y: 0, width: 640, height: 480 },
  ];
  const { runner } = reply({ ok: true, windows: raw });
  const filtered = await listWindows({ runner, processName: "CHR" });
  assert.equal(filtered.ok, true);
  assert.deepEqual(filtered.windows.map((w) => w.title), ["Chrome A", "Chrome B"]);
  const bad = await listWindows({ runner, processName: "x".repeat(129) });
  assert.equal(bad.ok, false);
  assert.equal(bad.error.code, "invalid_argument");
  const empty = await listWindows({ runner, processName: "" });
  assert.equal(empty.windows.length, 3);
});

test("getUiOutline accepts windowHandle and validates its range", async () => {
  const bad = await getUiOutline({ runner: (() => { throw new Error("no"); }), windowHandle: -1 });
  assert.equal(bad.ok, false);
  assert.equal(bad.error.code, "invalid_argument");
  const fake = reply({ ok: true, windowTitle: "Demo", nodes: [{ name: "Box", controlType: "Edit", automationId: "InputBox", bounds: { x: 0, y: 0, width: 10, height: 10 }, isEnabled: true, isOffscreen: false, depth: 1 }], text: "Box" });
  const result = await getUiOutline({ runner: fake.runner, windowHandle: 12345, maxNodes: 10 });
  assert.equal(result.ok, true);
  assert.equal(result.nodes.length, 1);
  assert.equal(payload(fake.calls.options[0]).windowHandle, 12345);
  assert.ok(fake.calls.scripts[0].includes("FromHandle"));
  assert.ok(fake.calls.scripts[0].includes("$wantedHandle"));
});

test("getElement reports TogglePattern toggleState and ignores unknown values", async () => {
  const fake = reply({ ok: true, windowTitle: "Demo", elementName: "OptIn", controlType: "CheckBox", automationId: "OptIn", value: "", isPassword: false, isEnabled: true, isOffscreen: false, toggleState: "on", bounds: { x: 0, y: 0, width: 10, height: 10 } });
  const got = await getElement({ runner: fake.runner, windowTitle: "Demo", automationId: "OptIn" });
  assert.equal(got.ok, true);
  assert.equal(got.toggleState, "on");
  assert.ok(fake.calls.scripts[0].includes("TogglePattern"));
  const bad = reply({ ok: true, windowTitle: "Demo", elementName: "OptIn", controlType: "CheckBox", automationId: "OptIn", value: "", isPassword: false, isEnabled: true, isOffscreen: false, toggleState: "maybe", bounds: { x: 0, y: 0, width: 10, height: 10 } });
  const gotBad = await getElement({ runner: bad.runner, windowTitle: "Demo", automationId: "OptIn" });
  assert.equal(gotBad.ok, true);
  assert.equal(gotBad.toggleState, undefined);
});

test("getElement reports SelectionItem isSelected and ignores non-boolean values", async () => {
  const fake = reply({ ok: true, windowTitle: "Demo", elementName: "Two", controlType: "ListItem", automationId: "", value: "", isPassword: false, isEnabled: true, isOffscreen: false, isSelected: true, bounds: { x: 0, y: 0, width: 10, height: 10 } });
  const got = await getElement({ runner: fake.runner, windowTitle: "Demo", elementName: "Two" });
  assert.equal(got.ok, true);
  assert.equal(got.isSelected, true);
  assert.ok(fake.calls.scripts[0].includes("SelectionItemPattern"));
  const bad = reply({ ok: true, windowTitle: "Demo", elementName: "Two", controlType: "ListItem", automationId: "", value: "", isPassword: false, isEnabled: true, isOffscreen: false, isSelected: "yes", bounds: { x: 0, y: 0, width: 10, height: 10 } });
  const gotBad = await getElement({ runner: bad.runner, windowTitle: "Demo", elementName: "Two" });
  assert.equal(gotBad.ok, true);
  assert.equal(gotBad.isSelected, undefined);
});

test("getElement reports RangeValuePattern values and ignores non-finite numbers", async () => {
  const fake = reply({ ok: true, windowTitle: "Demo", elementName: "Volume", controlType: "Slider", automationId: "Volume", value: "", isPassword: false, isEnabled: true, isOffscreen: false, rangeValue: 4, rangeMinimum: 0, rangeMaximum: 10, bounds: { x: 0, y: 0, width: 10, height: 10 } });
  const got = await getElement({ runner: fake.runner, windowTitle: "Demo", automationId: "Volume" });
  assert.equal(got.ok, true);
  assert.equal(got.rangeValue, 4);
  assert.equal(got.rangeMinimum, 0);
  assert.equal(got.rangeMaximum, 10);
  assert.ok(fake.calls.scripts[0].includes("RangeValuePattern"));
  const bad = reply({ ok: true, windowTitle: "Demo", elementName: "Volume", controlType: "Slider", automationId: "Volume", value: "", isPassword: false, isEnabled: true, isOffscreen: false, rangeValue: "4", rangeMinimum: null, rangeMaximum: 10, bounds: { x: 0, y: 0, width: 10, height: 10 } });
  const gotBad = await getElement({ runner: bad.runner, windowTitle: "Demo", automationId: "Volume" });
  assert.equal(gotBad.ok, true);
  assert.equal(gotBad.rangeValue, undefined);
  assert.equal(gotBad.rangeMinimum, undefined);
  assert.equal(gotBad.rangeMaximum, 10);
});

test("getElement reports ValuePattern isReadOnly and HelpText with trimming and bounds", async () => {
  const base = { ok: true, windowTitle: "Demo", elementName: "Name", controlType: "Edit", automationId: "Name", value: "abc", isPassword: false, isEnabled: true, isOffscreen: false, bounds: { x: 0, y: 0, width: 10, height: 10 } };
  const on = reply({ ...base, isReadOnly: true, helpText: "  Read-only field  " });
  const gotOn = await getElement({ runner: on.runner, windowTitle: "Demo", automationId: "Name" });
  assert.equal(gotOn.ok, true);
  assert.equal(gotOn.isReadOnly, true);
  assert.equal(gotOn.helpText, "Read-only field");
  assert.ok(on.calls.scripts[0].includes("IsReadOnly"));
  assert.ok(on.calls.scripts[0].includes("HelpText"));
  assert.ok(on.calls.scripts[0].includes(".Trim()"));
  const off = reply({ ...base, isReadOnly: false, helpText: "   " });
  const gotOff = await getElement({ runner: off.runner, windowTitle: "Demo", automationId: "Name" });
  assert.equal(gotOff.ok, true);
  assert.equal(gotOff.isReadOnly, false);
  assert.equal(gotOff.helpText, undefined);
  const bad = reply({ ...base, isReadOnly: "yes", helpText: 42 });
  const gotBad = await getElement({ runner: bad.runner, windowTitle: "Demo", automationId: "Name" });
  assert.equal(gotBad.ok, true);
  assert.equal(gotBad.isReadOnly, undefined);
  assert.equal(gotBad.helpText, undefined);
  const long = reply({ ...base, isReadOnly: true, helpText: " " + "x".repeat(600) + " " });
  const gotLong = await getElement({ runner: long.runner, windowTitle: "Demo", automationId: "Name" });
  assert.equal(gotLong.ok, true);
  assert.equal(gotLong.isReadOnly, true);
  assert.equal(gotLong.helpText.length, 512);
  assert.equal(gotLong.helpText, "x".repeat(512));
});

test("getElement reports TextPattern text and selection, truncation and password redaction", async () => {
  const fake = reply({ ok: true, windowTitle: "Demo", elementName: "Doc", controlType: "Document", automationId: "Doc", value: "", isPassword: false, isEnabled: true, isOffscreen: false, text: "Hello world", textTruncated: true, selection: { text: "world" }, bounds: { x: 0, y: 0, width: 10, height: 10 } });
  const got = await getElement({ runner: fake.runner, windowTitle: "Demo", automationId: "Doc" });
  assert.equal(got.ok, true);
  assert.equal(got.text, "Hello world");
  assert.equal(got.textTruncated, true);
  assert.deepEqual(got.selection, { text: "world" });
  assert.ok(fake.calls.scripts[0].includes("TextPattern"));
  const secret = reply({ ok: true, windowTitle: "Demo", elementName: "Pwd", controlType: "Edit", automationId: "Pwd", value: "", isPassword: true, isEnabled: true, isOffscreen: false, text: "secret", selection: { text: "sec" }, bounds: { x: 0, y: 0, width: 10, height: 10 } });
  const hid = await getElement({ runner: secret.runner, windowTitle: "Demo", automationId: "Pwd" });
  assert.equal(hid.text, undefined);
  assert.equal(hid.selection, undefined);
  assert.equal(hid.isPassword, true);
  const bad = reply({ ok: true, windowTitle: "Demo", elementName: "Doc", controlType: "Document", automationId: "Doc", value: "", isPassword: false, isEnabled: true, isOffscreen: false, text: 42, selection: { text: 7 }, bounds: { x: 0, y: 0, width: 10, height: 10 } });
  const ignored = await getElement({ runner: bad.runner, windowTitle: "Demo", automationId: "Doc" });
  assert.equal(ignored.text, undefined);
  assert.equal(ignored.selection, undefined);
});

test("click supports double-click via clickCount and rejects invalid counts before running", async () => {
  const { runner, calls } = reply({ ok: true });
  const logs = [];
  const twice = await click({ runner, x: 10, y: 20, button: "left", clickCount: 2, onLog: (line) => logs.push(line) });
  assert.deepEqual(twice, { ok: true });
  assert.deepEqual(payload(calls.options[0]), { x: 10, y: 20, down: 2, up: 4, clickCount: 2 });
  assert.match(calls.scripts[0], /for \(\$i = 0; \$i -lt \$clickCount; \$i\+\+\)/);
  assert.match(calls.scripts[0], /clickCount must be 1 or 2/);
  assert.ok(logs.some((line) => line.includes("count=2")));
  for (const badCount of [0, 3, 1.5, "2", NaN]) {
    const bad = await click({ runner, x: 1, y: 1, clickCount: badCount });
    assert.equal(bad.ok, false);
    assert.equal(bad.error.code, "invalid_argument");
  }
  assert.equal(calls.count, 1);
});

test("click validates holdMs and forwards it into the PowerShell hold duration", async () => {
  const { runner, calls } = reply({ ok: true });
  const held = await click({ runner, x: 5, y: 6, holdMs: 120 });
  assert.deepEqual(held, { ok: true });
  assert.deepEqual(payload(calls.options[0]), { x: 5, y: 6, down: 2, up: 4, holdMs: 120 });
  assert.match(calls.scripts[0], /Start-Sleep -Milliseconds \$holdMs/);
  assert.match(calls.scripts[0], /holdMs must be between 0 and 3000/);
  for (const badHold of [-1, 3001, 1.5, "50", NaN]) {
    const bad = await click({ runner, x: 1, y: 1, holdMs: badHold });
    assert.equal(bad.ok, false);
    assert.equal(bad.error.code, "invalid_argument");
  }
  assert.equal(calls.count, 1);
  const zero = await click({ runner, x: 5, y: 6, holdMs: 0 });
  assert.deepEqual(zero, { ok: true });
  assert.equal(payload(calls.options[1]).holdMs, 0);
});

test("click supports modifiers and releases them in finally", async () => {
  const { runner, calls } = reply({ ok: true });
  const logs = [];
  const res = await click({ runner, x: 7, y: 8, modifiers: ["ctrl", "shift"], onLog: (line) => logs.push(line) });
  assert.deepEqual(res, { ok: true });
  assert.deepEqual(payload(calls.options[0]), { x: 7, y: 8, down: 2, up: 4, modifiers: ["ctrl", "shift"] });
  assert.match(calls.scripts[0], /keybd_event/);
  assert.match(calls.scripts[0], /finally/);
  assert.match(calls.scripts[0], /vkMap/);
  assert.ok(logs.some((line) => line.includes("mods=ctrl+shift")));
  for (const badMods of [["ctrl", "ctrl"], ["win"], "ctrl", ["ctrl", "shift", "alt", "meta", "ctrl"]]) {
    const bad = await click({ runner, x: 1, y: 1, modifiers: badMods });
    assert.equal(bad.ok, false);
    assert.equal(bad.error.code, "invalid_argument");
  }
  assert.equal(calls.count, 1);
});

test("scroll validates coordinates and deltas and forwards wheel payload", async () => {
  const { runner, calls } = reply({ ok: true });
  const logs = [];
  const ok = await scroll({ runner, x: 100, y: 200, deltaX: 2, deltaY: -3, onLog: (line) => logs.push(line) });
  assert.deepEqual(ok, { ok: true });
  assert.deepEqual(payload(calls.options[0]), { x: 100, y: 200, deltaX: 2, deltaY: -3 });
  assert.match(calls.scripts[0], /CuwScroll/);
  assert.match(calls.scripts[0], /0x0800/);
  assert.match(calls.scripts[0], /0x01000/);
  assert.match(calls.scripts[0], /SetCursorPos/);
  assert.ok(logs.some((line) => line.includes("deltaX=2") && line.includes("deltaY=-3")));
  for (const [x, y, dx, dy] of [[-1, 0, 0, 1], [0, MAX_COORD + 1, 0, 1], [0, 0, 0, 0], [0, 0, 11, 0], [0, 0, 0, -11], [0, 0, 1.5, 0], [0, 0, "2", 0]]) {
    const bad = await scroll({ runner, x, y, deltaX: dx, deltaY: dy });
    assert.equal(bad.ok, false);
    assert.equal(bad.error.code, "invalid_argument");
  }
  assert.equal(calls.count, 1);
  const onlyY = await scroll({ runner, x: 1, y: 2, deltaY: 4 });
  assert.deepEqual(onlyY, { ok: true });
  assert.deepEqual(payload(calls.options[1]), { x: 1, y: 2, deltaX: 0, deltaY: 4 });
});

test("drag validates endpoints/button/duration and forwards a drag payload", async () => {
  const { runner, calls } = reply({ ok: true });
  const logs = [];
  const ok = await drag({ runner, x1: 10, y1: 20, x2: 30, y2: 40, button: "right", durationMs: 250, onLog: (line) => logs.push(line) });
  assert.deepEqual(ok, { ok: true });
  assert.deepEqual(payload(calls.options[0]), { x1: 10, y1: 20, x2: 30, y2: 40, down: 8, up: 16, durationMs: 250 });
  assert.match(calls.scripts[0], /CuwDrag/);
  assert.match(calls.scripts[0], /mouse_event/);
  assert.match(calls.scripts[0], /SetCursorPos/);
  assert.match(calls.scripts[0], /finally/);
  assert.ok(logs.some((line) => line.includes("button=right") && line.includes("durationMs=250")));
  for (const opts of [
    { x1: -1, y1: 0, x2: 1, y2: 1 }, { x1: 0, y1: 0, x2: MAX_COORD + 1, y2: 1 },
    { x1: 1, y1: 1, x2: 1, y2: 1 }, { x1: 0, y1: 0, x2: 1, y2: 1, button: "back" },
    { x1: 0, y1: 0, x2: 1, y2: 1, durationMs: 49 }, { x1: 0, y1: 0, x2: 1, y2: 1, durationMs: 5001 },
    { x1: 0, y1: 0, x2: 1, y2: 1, durationMs: 1.5 }, { x1: 0, y1: 0, x2: 1, y2: 1, durationMs: "100" },
  ]) {
    const bad = await drag({ runner, ...opts });
    assert.equal(bad.ok, false);
    assert.equal(bad.error.code, "invalid_argument");
  }
  assert.equal(calls.count, 1);
  const defaults = await drag({ runner, x1: 0, y1: 0, x2: 5, y2: 5 });
  assert.deepEqual(defaults, { ok: true });
  assert.deepEqual(payload(calls.options[1]), { x1: 0, y1: 0, x2: 5, y2: 5, down: 2, up: 4, durationMs: 400 });
});

test("hover validates coordinates and moves the cursor without mouse buttons", async () => {
  const { runner, calls } = reply({ ok: true });
  const logs = [];
  const ok = await hover({ runner, x: 123, y: 456, onLog: (line) => logs.push(line) });
  assert.deepEqual(ok, { ok: true });
  assert.deepEqual(payload(calls.options[0]), { x: 123, y: 456 });
  assert.match(calls.scripts[0], /CuwHover/);
  assert.match(calls.scripts[0], /SetCursorPos/);
  assert.ok(!calls.scripts[0].includes("mouse_event"));
  assert.ok(logs.some((line) => line.includes("x=123") && line.includes("y=456")));
  for (const [x, y] of [[-1, 0], [0, MAX_COORD + 1], [1.5, 2], ["1", 2], [NaN, 2]]) {
    const bad = await hover({ runner, x, y });
    assert.equal(bad.ok, false);
    assert.equal(bad.error.code, "invalid_argument");
  }
  assert.equal(calls.count, 1);
});

test("getElement reports acceleratorKey, itemStatus and isRequiredForForm form metadata", async () => {
  const fake = reply({ ok: true, windowTitle: "Demo", elementName: "Name", controlType: "Edit", automationId: "Name", value: "", isPassword: false, isEnabled: true, isOffscreen: false, acceleratorKey: " Ctrl+S ", itemStatus: " Required ", isRequiredForForm: true, bounds: { x: 0, y: 0, width: 10, height: 10 } });
  const got = await getElement({ runner: fake.runner, windowTitle: "Demo", automationId: "Name" });
  assert.equal(got.ok, true);
  assert.equal(got.acceleratorKey, "Ctrl+S");
  assert.equal(got.itemStatus, "Required");
  assert.equal(got.isRequiredForForm, true);
  assert.ok(fake.calls.scripts[0].includes("AcceleratorKey"));
  assert.ok(fake.calls.scripts[0].includes("ItemStatus"));
  assert.ok(fake.calls.scripts[0].includes("IsRequiredForForm"));
  const empty = reply({ ok: true, windowTitle: "Demo", elementName: "Name", controlType: "Edit", automationId: "Name", value: "", isPassword: false, isEnabled: true, isOffscreen: false, acceleratorKey: " ", itemStatus: 42, isRequiredForForm: false, bounds: { x: 0, y: 0, width: 10, height: 10 } });
  const skipped = await getElement({ runner: empty.runner, windowTitle: "Demo", automationId: "Name" });
  assert.equal(skipped.acceleratorKey, undefined);
  assert.equal(skipped.itemStatus, undefined);
  assert.equal(skipped.isRequiredForForm, undefined);
});

test("keypress supports modifiers and rejects combos or invalid modifier lists", async () => {
  const { runner, calls } = reply({ ok: true });
  const logs = [];
  const res = await keypress({ runner, keys: "Tab", modifiers: ["ctrl", "shift"], onLog: (line) => logs.push(line) });
  assert.deepEqual(res, { ok: true });
  assert.deepEqual(payload(calls.options[0]), { send: "{TAB}", modifiers: ["ctrl", "shift"] });
  assert.match(calls.scripts[0], /keybd_event/);
  assert.match(calls.scripts[0], /finally/);
  assert.ok(logs.some((line) => line.includes("mods=ctrl+shift")));
  for (const bad of [
    { keys: "Ctrl+a", modifiers: ["shift"] },
    { keys: "a", modifiers: ["ctrl", "ctrl"] },
    { keys: "a", modifiers: ["win"] },
    { keys: "a", modifiers: "ctrl" },
    { keys: "a", modifiers: ["ctrl", "shift", "alt", "meta", "ctrl"] },
  ]) {
    const out = await keypress({ runner, ...bad });
    assert.equal(out.ok, false);
    assert.equal(out.error.code, "invalid_argument");
  }
  assert.equal(calls.count, 1);
});

test("getUiOutline includes optional helpText and value metadata in nodes and text", async () => {
  const raw = [
    { name: "Input", controlType: "Edit", automationId: "in", bounds: { x: 0, y: 0, width: 100, height: 20 }, isEnabled: true, isOffscreen: false, depth: 0, helpText: " Helpful hint ", value: "typed value" },
    { name: "Plain", controlType: "Button", automationId: "btn", bounds: { x: 0, y: 30, width: 80, height: 20 }, isEnabled: true, isOffscreen: false, depth: 1, helpText: 42, value: null },
  ];
  const { runner, calls } = reply({ ok: true, window: { title: "Demo" }, nodes: raw });
  const res = await getUiOutline({ runner, windowTitle: "Demo", maxNodes: 5 });
  assert.equal(res.ok, true);
  assert.equal(res.nodes[0].helpText, "Helpful hint");
  assert.equal(res.nodes[0].value, "typed value");
  assert.equal(res.nodes[1].helpText, undefined);
  assert.equal(res.nodes[1].value, undefined);
  assert.ok(res.text.includes("value=\"typed value\""));
  assert.ok(res.text.includes("help=\"Helpful hint\""));
  assert.ok(calls.scripts[0].includes("HelpText"));
  assert.ok(calls.scripts[0].includes("ValuePattern"));
});

test("toggleMouse presses and releases each button with the right flag without moving the cursor", async () => {
  const expected = { left: [2, 4], right: [8, 16], middle: [32, 64] };
  const { runner, calls } = reply({ ok: true });
  const logs = [];
  let index = 0;
  for (const [button, [down, up]] of Object.entries(expected)) {
    for (const [direction, flag] of [["down", down], ["up", up]]) {
      const res = await toggleMouse({ runner, button, direction, onLog: (line) => logs.push(line) });
      assert.deepEqual(res, { ok: true });
      assert.deepEqual(payload(calls.options[index]), { flag });
      assert.match(calls.scripts[index], /CuwToggle/);
      assert.match(calls.scripts[index], /mouse_event/);
      assert.ok(!calls.scripts[index].includes("SetCursorPos"));
      index++;
    }
  }
  assert.ok(logs.some((line) => line.includes("button=left") && line.includes("direction=down")));
  for (const bad of [{ button: "back", direction: "down" }, { button: "left", direction: "side" }, {}]) {
    const res = await toggleMouse({ runner, ...bad });
    assert.equal(res.ok, false);
    assert.equal(res.error.code, "invalid_argument");
  }
  assert.equal(calls.count, 6);
});

test("drag supports modifiers and releases them in finally", async () => {
  const { runner, calls } = reply({ ok: true });
  const logs = [];
  const res = await drag({ runner, x1: 1, y1: 2, x2: 3, y2: 4, modifiers: ["ctrl", "alt"], onLog: (line) => logs.push(line) });
  assert.deepEqual(res, { ok: true });
  assert.deepEqual(payload(calls.options[0]), { x1: 1, y1: 2, x2: 3, y2: 4, down: 2, up: 4, durationMs: 400, modifiers: ["ctrl", "alt"] });
  assert.match(calls.scripts[0], /keybd_event/);
  assert.match(calls.scripts[0], /finally/);
  assert.ok(logs.some((line) => line.includes("mods=ctrl+alt")));
  for (const badMods of [["ctrl", "ctrl"], ["win"], "ctrl", ["ctrl", "shift", "alt", "meta", "ctrl"]]) {
    const bad = await drag({ runner, x1: 0, y1: 0, x2: 1, y2: 1, modifiers: badMods });
    assert.equal(bad.ok, false);
    assert.equal(bad.error.code, "invalid_argument");
  }
  assert.equal(calls.count, 1);
});

test("getElement reports keyboard focus flags and ignores non-boolean values", async () => {
  const fake = reply({ ok: true, windowTitle: "Demo", elementName: "Input", controlType: "Edit", automationId: "in", value: "", isPassword: false, isEnabled: true, isOffscreen: false, isKeyboardFocusable: true, hasKeyboardFocus: false, bounds: { x: 0, y: 0, width: 10, height: 10 } });
  const got = await getElement({ runner: fake.runner, windowTitle: "Demo", automationId: "in" });
  assert.equal(got.ok, true);
  assert.equal(got.isKeyboardFocusable, true);
  assert.equal(got.hasKeyboardFocus, false);
  assert.ok(fake.calls.scripts[0].includes("IsKeyboardFocusable"));
  assert.ok(fake.calls.scripts[0].includes("HasKeyboardFocus"));
  const bad = reply({ ok: true, windowTitle: "Demo", elementName: "Input", controlType: "Edit", automationId: "in", value: "", isPassword: false, isEnabled: true, isOffscreen: false, isKeyboardFocusable: "yes", hasKeyboardFocus: 1, bounds: { x: 0, y: 0, width: 10, height: 10 } });
  const ignored = await getElement({ runner: bad.runner, windowTitle: "Demo", automationId: "in" });
  assert.equal(ignored.isKeyboardFocusable, undefined);
  assert.equal(ignored.hasKeyboardFocus, undefined);
});

test("getElement passes processId when finite and ignores invalid values", async () => {
  const first = reply({ ok: true, windowTitle: "Demo", elementName: "Input", controlType: "Edit", automationId: "in", processId: 4321, value: "", isPassword: false, isEnabled: true, isOffscreen: false, bounds: { x: 0, y: 0, width: 10, height: 10 } });
  const res = await getElement({ runner: first.runner, windowTitle: "Demo", automationId: "in" });
  assert.equal(res.ok, true);
  assert.equal(res.processId, 4321);
  assert.ok(first.calls.scripts[0].includes("ProcessId"));
  for (const bad of ["x", -3, null, 1.5e30]) {
    const next = reply({ ok: true, windowTitle: "Demo", elementName: "Input", controlType: "Edit", automationId: "in", processId: bad, value: "", isPassword: false, isEnabled: true, isOffscreen: false, bounds: { x: 0, y: 0, width: 10, height: 10 } });
    const out = await getElement({ runner: next.runner, windowTitle: "Demo", automationId: "in" });
    assert.equal(out.ok, true);
    assert.equal(out.processId, undefined);
  }
});
