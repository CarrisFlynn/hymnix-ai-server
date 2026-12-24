import { test } from "node:test";
import assert from "node:assert/strict";
import { buildGatewayTurn, buildMessageContent, MAX_IMAGE_BYTES, MAX_GATEWAY_IMAGE_BYTES } from "../src/shared/message-content.ts";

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


test("gateway turn carries real pixels plus the prompt and file text", () => {
  const built = buildGatewayTurn("What is wrong in this screenshot?", [image, textFile], true);
  assert.equal(built.images.length, 1);
  assert.deepEqual({ ...built.images[0], name: undefined }, { mime: "image/png", data: "iVBORw0KGgo=", name: undefined });
  assert.ok(built.content.includes("What is wrong in this screenshot?"));
  assert.ok(built.content.includes("[Image: shot.png]"));
  assert.ok(built.content.includes("# note"));
  assert.deepEqual(built.skipped, []);
});

test("a text-only model receives no image payload and is told it cannot see", () => {
  const built = buildGatewayTurn("look", [image, textFile], false);
  assert.deepEqual(built.images, []);
  assert.ok(built.content.includes("[Attached: shot.png"));
  assert.ok(built.content.includes("[1 image(s) attached, but the current model cannot see images]"));
  assert.ok(built.content.includes("# note"));
});

test("a normalized large photo stays eligible even when the original file was over the old cap", () => {
  const bytes = Math.ceil(((MAX_IMAGE_BYTES + 1) * 4) / 3 / 4) * 4;
  const dataUrl = "data:image/jpeg;base64," + "A".repeat(Math.ceil(bytes / 4) * 4);
  const normalized = { name: "photo.jpg", size: 9_000_000, kind: "image", dataUrl };
  const built = buildGatewayTurn("describe", [normalized], true);
  assert.equal(built.images.length, 1);
  assert.equal(built.images[0].mime, "image/jpeg");
  assert.ok(built.images[0].data.length > MAX_IMAGE_BYTES);
  assert.ok(built.images[0].data.length <= Math.ceil(MAX_GATEWAY_IMAGE_BYTES / 3) * 4 + 4);
});

test("malformed or oversized normalized payloads are skipped, while good ones still travel", () => {
  const bad = { name: "bad.webp", size: 10, kind: "image", dataUrl: "data:image/webp;base64,@@@" };
  const huge = { name: "huge.png", size: 10, kind: "image", dataUrl: "data:image/png;base64," + "A".repeat(Math.ceil((MAX_GATEWAY_IMAGE_BYTES + 3) / 3) * 4) };
  const built = buildGatewayTurn("look", [image, bad, huge], true);
  assert.equal(built.images.length, 1);
  assert.deepEqual(built.skipped, ["bad.webp", "huge.png"]);
  assert.ok(built.content.includes("bad.webp"));
  assert.ok(built.content.includes("huge.png"));
});

test("gateway turn with no prompt and one picture still has a name marker", () => {
  const built = buildGatewayTurn("", [image], true);
  assert.equal(built.images.length, 1);
  assert.equal(built.content, "[Image: shot.png]");
});
