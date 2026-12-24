import test from "node:test";
import assert from "node:assert/strict";
import { copyText } from "../src/renderer/lib/clipboard.js";

test("copyText uses the async clipboard when available", async () => {
  const copied = [];
  const ok = await copyText("hello", { clipboard: { writeText: async (value) => copied.push(value) }, document: undefined });
  assert.equal(ok, true);
  assert.deepEqual(copied, ["hello"]);
});

test("copyText falls back to a readonly textarea when clipboard is missing or rejects", async () => {
  for (const clipboard of [undefined, { writeText: async () => { throw new Error("blocked"); } }]) {
    const created = [];
    let removed = 0, appended = 0, commands = [];
    const area = { value: "", attrs: {}, style: {}, setAttribute(name, value) { this.attrs[name] = value; }, select() {}, remove() { removed++; } };
    const doc = { body: { appendChild(node) { appended++; assert.equal(node, area); } }, createElement(tag) { assert.equal(tag, "textarea"); created.push(area); return area; }, execCommand(command) { commands.push(command); return true; } };
    const ok = await copyText("fallback text", { clipboard, document: doc });
    assert.equal(ok, true);
    assert.equal(created.length, 1);
    assert.equal(appended, 1);
    assert.equal(removed, 1);
    assert.equal(area.value, "fallback text");
    assert.equal(area.attrs.readonly, "");
    assert.equal(area.style.position, "fixed");
    assert.deepEqual(commands, ["copy"]);
  }
});

test("copyText reports false when both clipboard and fallback fail", async () => {
  const ok = await copyText("x", { clipboard: null, document: { body: { appendChild() {} }, createElement() { return { style: {}, remove() {} }; }, execCommand() { return false; } } });
  assert.equal(ok, false);
  assert.equal(await copyText("x", { clipboard: null, document: undefined }), false);
});
