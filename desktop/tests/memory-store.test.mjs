import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addNote, forget, listNotes, loadMemory, MAX_NOTES_PER_WORKSPACE, MAX_NOTE_LENGTH } from "../src/main/memory-store.ts";

/**
 * Memory is a JSON file the agent writes to between conversations, so the store has
 * to survive a corrupt file, refuse empty notes and never grow without a bound.
 */
const withFile = (run) => {
  const dir = mkdtempSync(join(tmpdir(), "hx-memory-"));
  try { run(join(dir, "memory.json")); } finally { rmSync(dir, { recursive: true, force: true }); }
};

test("a missing file reads as empty", () => withFile((path) => {
  assert.deepEqual(loadMemory(path), { version: 1, workspaces: {} });
  assert.deepEqual(listNotes(path, "/w"), []);
}));

test("notes are per workspace", () => withFile((path) => {
  addNote(path, "/a", "use pnpm");
  addNote(path, "/b", "use npm");
  assert.equal(listNotes(path, "/a").length, 1);
  assert.equal(listNotes(path, "/b")[0].text, "use npm");
  assert.deepEqual(listNotes(path, "/c"), []);
}));

test("an empty note is refused", () => withFile((path) => {
  assert.equal(addNote(path, "/a", "   ").ok, false);
  assert.equal(listNotes(path, "/a").length, 0);
}));

test("long text is capped, not rejected", () => withFile((path) => {
  const result = addNote(path, "/a", "x".repeat(2000));
  assert.equal(result.ok, true);
  assert.equal(result.note.text.length, MAX_NOTE_LENGTH);
}));

test("notes stay bounded", () => withFile((path) => {
  for (let i = 0; i < MAX_NOTES_PER_WORKSPACE + 5; i += 1) addNote(path, "/a", "note " + i);
  const notes = listNotes(path, "/a");
  assert.equal(notes.length, MAX_NOTES_PER_WORKSPACE);
  assert.equal(notes[notes.length - 1].text, "note 204");
}));

test("forget removes one, or all", () => withFile((path) => {
  const first = addNote(path, "/a", "one").note;
  addNote(path, "/a", "two");
  assert.equal(forget(path, "/a", first.id).removed, 1);
  assert.equal(listNotes(path, "/a").length, 1);
  assert.equal(forget(path, "/a").removed, 1);
  assert.equal(listNotes(path, "/a").length, 0);
}));

test("a corrupt file does not throw", () => withFile((path) => {
  writeFileSync(path, "{not json", "utf8");
  assert.deepEqual(listNotes(path, "/a"), []);
  assert.equal(addNote(path, "/a", "recovered").ok, true);
  assert.equal(listNotes(path, "/a")[0].text, "recovered");
}));
