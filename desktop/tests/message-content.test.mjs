import { test } from "node:test";
import assert from "node:assert/strict";
import { buildMessageContent, MAX_IMAGE_BYTES } from "../src/shared/message-content.ts";

/**
 * Attachments used to reach the model as a filename and a size, so an image was never
 * actually seen. These tests pin what each protocol receives instead.
 */
const png = "data:image/png;base64,iVBORw0KGgo=";
const image = { name: "shot.png", size: 2048, kind: "image", dataUrl: png };
const textFile = { name: "notes.md", size: 30, kind: "text", text: "# note" };

test("text only stays a string", () => {
  const built = buildMessageContent("hello", [textFile], "openai");
  assert.equal(typeof built.content, "string");
  assert.ok(String(built.content).includes("notes.md"));
  assert.ok(String(built.content).includes("# note"));
});

test("openai receives image_url parts", () => {
  const built = buildMessageContent("look", [image], "openai");
  assert.ok(Array.isArray(built.content));
  const parts = built.content;
  assert.equal(parts[0].type, "text");
  assert.deepEqual(parts[1], { type: "image_url", image_url: { url: png } });
  assert.equal(built.images, 1);
});

test("anthropic receives base64 source blocks", () => {
  const built = buildMessageContent("look", [image], "anthropic");
  const parts = built.content;
  const block = parts.find((part) => part.type === "image");
  assert.deepEqual(block, { type: "image", source: { type: "base64", media_type: "image/png", data: "iVBORw0KGgo=" } });
});

test("a text-only model is told what it cannot see", () => {
  const built = buildMessageContent("look", [image], "text");
  assert.equal(typeof built.content, "string");
  assert.ok(String(built.content).includes("cannot see images"));
  assert.equal(built.images, 0);
});

test("an oversized or unread image is reported, not sent", () => {
  const big = { ...image, size: MAX_IMAGE_BYTES + 1 };
  const missing = { name: "x.png", size: 10, kind: "image" };
  const built = buildMessageContent("look", [big, missing], "openai");
  assert.deepEqual(built.skipped, ["shot.png", "x.png"]);
  assert.equal(built.images, 0);
  assert.ok(String(built.content).includes("shot.png"));
});

test("a malformed base64 payload is refused, not turned into an image part", () => {
  const broken = { name: "bad.png", size: 20, kind: "image", dataUrl: "data:image/png;base64,@@@" };
  const built = buildMessageContent("look", [broken], "openai");
  assert.deepEqual(built.skipped, ["bad.png"]);
  assert.equal(built.images, 0);
  assert.equal(typeof built.content, "string");
});

test("the image count matches the parts that were actually built", () => {
  const good = { name: "a.png", size: 2048, kind: "image", dataUrl: "data:image/png;base64,iVBORw0KGgo=" };
  const broken = { name: "b.png", size: 20, kind: "image", dataUrl: "data:image/png;base64,%%%" };
  const built = buildMessageContent("", [good, broken], "openai");
  const parts = built.content;
  assert.equal(built.images, parts.filter((part) => part.type === "image_url").length);
});

test("prompt plus file text keeps both", () => {
  const built = buildMessageContent("Summarise", [textFile], "anthropic");
  assert.ok(String(built.content).includes("Summarise"));
  assert.ok(String(built.content).includes("# note"));
});
