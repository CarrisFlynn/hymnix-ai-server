import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../src/renderer/public/theme-bootstrap.js", import.meta.url), "utf8");

/** Run the real bootstrap file with a fake page around it. */
function boot({ appearance, legacy, systemDark }) {
  const store = new Map();
  if (appearance) store.set("hymnix.appearance.v2", JSON.stringify(appearance));
  if (legacy) store.set("hymnix.theme", legacy);
  const root = { dataset: {}, style: {} };
  runInNewContext(source, {
    localStorage: { getItem: (key) => (store.has(key) ? store.get(key) : null) },
    matchMedia: () => ({ matches: systemDark }),
    document: { documentElement: root },
    Math,
    JSON,
    Number,
  });
  return root;
}

test("a fresh dark start paints the dark theme, not a retired id", () => {
  const root = boot({ appearance: null, legacy: null, systemDark: true });
  assert.equal(root.dataset.theme, "aurora-cyan");
  assert.equal(root.dataset.mode, "dark");
});

test("a stored retired id still resolves to a real theme", () => {
  const root = boot({ appearance: { mode: "dark", darkTheme: "cyan-dark", lightTheme: "camellia-white" }, systemDark: false });
  assert.equal(root.dataset.theme, "aurora-cyan", "cyan-dark must not reach the first paint");
});

test("the short-lived emerald id is mapped too", () => {
  const root = boot({ appearance: { mode: "dark", darkTheme: "emerald-silver", lightTheme: "camellia-white" }, systemDark: false });
  assert.equal(root.dataset.theme, "aurora-cyan");
});

test("a light start still paints the light theme", () => {
  const root = boot({ appearance: { mode: "light", darkTheme: "aurora-cyan", lightTheme: "camellia-white" }, systemDark: true });
  assert.equal(root.dataset.theme, "camellia-white");
  assert.equal(root.dataset.mode, "light");
});

test("every theme the bootstrap knows about is defined by a stylesheet", () => {
  const listed = [...source.matchAll(/"(camellia-white|deep-sea-blue|ink-green|honey-crimson|aurora-cyan|orange-dark|rog-red-black|neon-black|graphite-gold)"/g)].map((m) => m[1]);
  const dir = new URL("../src/styles/themes/", import.meta.url);
  const defined = new Set();
  for (const name of readdirSync(dir)) {
    for (const match of readFileSync(new URL(name, dir), "utf8").matchAll(/\[data-theme="([\w-]+)"\]/g)) defined.add(match[1]);
  }
  for (const id of new Set(listed)) {
    assert.ok(defined.has(id), "the bootstrap names a theme no stylesheet defines: " + id);
  }
});
