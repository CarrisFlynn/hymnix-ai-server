import test from "node:test";
import assert from "node:assert/strict";
import { rankSearch } from "../src/renderer/lib/search-rank.js";

/**
 * The command palette and settings sidebar used to filter with a plain substring test.
 * These cases pin the replacement: NFKC/lowercase/diacritic-insensitive text, whitespace
 * AND terms across label/detail, the exact > prefix > word start > substring >
 * subsequence ladder, and stable ordering.
 */

const labelsOf = (hits) => hits.map((hit) => hit.item.label);

test("an empty or blank query keeps every item in input order with score 0", () => {
  const items = [
    { label: "Alpha", detail: "first" },
    { label: "Beta", detail: "second" },
    { label: "Gamma", detail: "third" },
  ];
  for (const query of ["", "   ", "\t\n", null, undefined]) {
    const hits = rankSearch(query, items);
    assert.deepEqual(hits.map((hit) => hit.item), items);
    assert.deepEqual(hits.map((hit) => hit.index), [0, 1, 2]);
    assert.deepEqual(hits.map((hit) => hit.score), [0, 0, 0]);
  }
  assert.equal(rankSearch("", items)[0].item, items[0], "items are returned by reference");
  assert.deepEqual(rankSearch("", []), []);
  assert.deepEqual(rankSearch("", items, { limit: 2 }).map((hit) => hit.item.label), ["Alpha", "Beta"]);
  assert.deepEqual(rankSearch("alpha", items, { limit: 0 }), []);
});

test("case, NFKC compatibility characters and diacritics are folded", () => {
  const items = [
    { label: "Café résumé", detail: "Résumé builder" },
    { label: "Ångström notes", detail: "naïve" },
    { label: "ＶＩＤＥＯ settings", detail: "full-width title" },
    { label: "video", detail: "plain" },
  ];
  assert.deepEqual(labelsOf(rankSearch("cafe resume", items)), ["Café résumé"]);
  assert.deepEqual(labelsOf(rankSearch("CAFÉ", items)), ["Café résumé"]);
  assert.deepEqual(labelsOf(rankSearch("résumé", [{ label: "Resume" }])), ["Resume"]);
  assert.deepEqual(labelsOf(rankSearch("angstrom", items)), ["Ångström notes"]);
  assert.deepEqual(labelsOf(rankSearch("naive", items)), ["Ångström notes"]);
  assert.deepEqual(labelsOf(rankSearch("video", items)), ["video", "ＶＩＤＥＯ settings"]);
  assert.deepEqual(labelsOf(rankSearch("ｖｉｄｅｏ", items)), ["video", "ＶＩＤＥＯ settings"]);
  assert.deepEqual(labelsOf(rankSearch("ﬁle", [{ label: "File" }])), ["File"]);
});

test("Chinese queries match and rank exact, prefix, word start, substring, subsequence", () => {
  const items = [
    { label: "系统设置" },
    { label: "设置面板" },
    { label: "设置" },
    { label: "设 计 置" },
    { label: "系统 设置" },
    { label: "视频" },
  ];
  const hits = rankSearch("设置", items);
  assert.deepEqual(labelsOf(hits), ["设置", "设置面板", "系统 设置", "系统设置", "设 计 置"]);
  assert.deepEqual(hits.map((hit) => hit.score), [100, 80, 60, 40, 20]);
  assert.deepEqual(labelsOf(rankSearch("图像", items)), []);
});

test("every term must match; terms may split across label and detail", () => {
  const items = [
    { id: "split", label: "Image settings", detail: "Choose the video model" },
    { id: "only-image", label: "Image settings", detail: "Choose the audio model" },
    { id: "reordered", label: "Video options", detail: "Per-image size" },
    { id: "adjacent", label: "Image and video", detail: "" },
  ];
  const hits = rankSearch("image video", items);
  assert.deepEqual(hits.map((hit) => hit.item.id), ["adjacent", "split", "reordered"]);
  assert.deepEqual(rankSearch("image nonexistent", items), []);
  assert.deepEqual(rankSearch("alpha beta", [{ label: "alpha" }, { label: "beta" }]), []);
  assert.deepEqual(labelsOf(rankSearch("image\u3000video", items)), [
    "Image and video",
    "Image settings",
    "Video options",
  ], "an ideographic space splits terms like ASCII whitespace");
});

test("an exact phrase beats the same words scattered or reversed", () => {
  const items = [
    { id: "reversed", label: "Video image" },
    { id: "scattered", label: "Image and video" },
    { id: "exact", label: "Image video" },
  ];
  const hits = rankSearch("image video", items);
  assert.deepEqual(hits.map((hit) => hit.item.id), ["exact", "scattered", "reversed"]);
  assert.ok(hits[0].score > hits[1].score && hits[1].score > hits[2].score);
});

test("single-term ranking follows exact > prefix > word start > substring > subsequence", () => {
  const items = [
    { label: "preset" },
    { label: "set" },
    { label: "smoke test" },
    { label: "quick set panel" },
    { label: "settings" },
    { label: "unrelated" },
  ];
  const hits = rankSearch("set", items);
  assert.deepEqual(labelsOf(hits), ["set", "settings", "quick set panel", "preset", "smoke test"]);
  assert.deepEqual(hits.map((hit) => hit.score), [100, 80, 60, 40, 20]);
  assert.deepEqual(labelsOf(rankSearch("set", [{ label: "steam" }])), [], "subsequence requires characters in order");
});

test("label matches outrank detail matches at the same tier", () => {
  const items = [
    { id: "detail-substring", label: "Other", detail: "preset" },
    { id: "label-prefix", label: "Settings" },
    { id: "detail-exact", label: "Preferences", detail: "set" },
    { id: "label-word", label: "quick set panel" },
  ];
  const hits = rankSearch("set", items);
  assert.deepEqual(hits.map((hit) => hit.item.id), ["label-prefix", "detail-exact", "label-word", "detail-substring"]);
  assert.deepEqual(hits.map((hit) => hit.score), [80, 70, 60, 28]);
});

test("equal scores keep the caller's order and the input array is untouched", () => {
  const items = [
    { id: "c", label: "apple" },
    { id: "a", label: "apply" },
    { id: "b", label: "apps" },
  ];
  const hits = rankSearch("app", items);
  assert.deepEqual(hits.map((hit) => hit.item.id), ["c", "a", "b"]);
  assert.deepEqual(hits.map((hit) => hit.score), [80, 80, 80]);
  assert.deepEqual(hits.map((hit) => hit.index), [0, 1, 2]);
  assert.deepEqual(items.map((item) => item.id), ["c", "a", "b"]);
  assert.equal(hits[0].item, items[0]);
});

test("options select custom label/detail fields, getters, and a result limit", () => {
  const items = [
    { id: 1, title: "Deploy notes", subtitle: "Release checklist" },
    { id: 2, title: "Local notes", subtitle: "Deploy draft" },
    { id: 3, title: "Deploy", subtitle: "x" },
  ];
  const fields = { labelField: "title", detailField: "subtitle" };
  assert.deepEqual(rankSearch("deploy", items, fields).map((hit) => hit.item.id), [3, 1, 2]);
  const getters = { labelField: (item) => item.title, detailField: (item) => item.subtitle };
  assert.deepEqual(rankSearch("deploy", items, getters).map((hit) => hit.item.id), [3, 1, 2]);
  assert.deepEqual(rankSearch("deploy", items, { ...fields, detailField: null }).map((hit) => hit.item.id), [3, 1]);
  assert.deepEqual(rankSearch("deploy", items, { ...fields, limit: 2 }).map((hit) => hit.item.id), [3, 1]);
  assert.deepEqual(rankSearch("deploy", items, { labelField: "title", detailField: (item) => item.subtitle })[0].item.id, 3);
});

test("bare string items rank by their own text", () => {
  assert.deepEqual(rankSearch("app", ["apple", "banana", "app"]).map((hit) => hit.item), ["app", "apple"]);
  assert.deepEqual(rankSearch("zzz", ["apple", "banana"]), []);
});
