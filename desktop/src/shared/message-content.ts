/**
 * Turning attachments into message content.
 *
 * Claude and ChatGPT send an image as an image, and a model that cannot see it says
 * so instead of quietly receiving a filename. This module owns that decision: parts
 * for a provider that accepts them, an honest line for one that does not.
 */
export type PartAttachment = { name: string; size: number; kind: "text" | "image" | "file"; text?: string; dataUrl?: string };
export type ContentProtocol = "openai" | "anthropic" | "text";
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

function textBlock(item: PartAttachment): string {
  if (item.kind === "text" && item.text) return "[Attached: " + item.name + "]\n```\n" + item.text + "\n```";
  return `[Attached: ${item.name} · ${Math.max(1, Math.round(item.size / 1024))} KB]`;
}

const DATA_URL = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/]+={0,2})$/i;

/**
 * An image is only usable when the data URL is a real base64 payload: the prefix alone
 * would happily turn "data:image/png;base64,@@@" into an image part, and the provider
 * would reject the whole request instead of one attachment.
 */
function decodeImage(item: PartAttachment): { mediaType: string; base64: string } | null {
  if (item.kind !== "image" || typeof item.dataUrl !== "string" || item.size > MAX_IMAGE_BYTES) return null;
  const match = DATA_URL.exec(item.dataUrl);
  if (!match) return null;
  const base64 = match[2];
  if (base64.length % 4 !== 0 || base64.length < 8) return null;
  return { mediaType: match[1].toLowerCase(), base64 };
}

export type BuiltContent = { content: string | Array<Record<string, unknown>>; images: number; skipped: string[] };

export function buildMessageContent(prompt: string, attachments: PartAttachment[], protocol: ContentProtocol): BuiltContent {
  const decoded = new Map<PartAttachment, { mediaType: string; base64: string }>();
  for (const item of attachments) {
    const image = decodeImage(item);
    if (image) decoded.set(item, image);
  }
  const images = [...decoded.keys()];
  const skipped = attachments.filter((item) => item.kind === "image" && !decoded.has(item)).map((item) => item.name);
  const blocks = attachments.map(textBlock).join("\n\n");
  const text = blocks ? (prompt ? prompt + "\n\n" : "") + blocks : prompt;
  // A local text-only model gets a line that says what it is missing, so the reply
  // can explain it instead of guessing about a picture it never saw.
  const notice = images.length && protocol === "text"
    ? (text ? text + "\n\n" : "") + `[${images.length} image(s) attached, but the current model cannot see images]`
    : text;
  if (!images.length || protocol === "text") return { content: notice, images: 0, skipped };
  const parts: Array<Record<string, unknown>> = [];
  if (prompt.trim()) parts.push({ type: "text", text: prompt });
  for (const item of attachments) {
    const image = decoded.get(item);
    if (image) {
      if (protocol === "openai") parts.push({ type: "image_url", image_url: { url: item.dataUrl } });
      else parts.push({ type: "image", source: { type: "base64", media_type: image.mediaType, data: image.base64 } });
      continue;
    }
    const block = textBlock(item);
    if (block) parts.push({ type: "text", text: block });
  }
  return { content: parts, images: images.length, skipped };
}

/** One image in the shape the gateway and every provider adapter already accept. */
export type GatewayImage = { mime: string; data: string; name?: string };
/** Normalized attachments are at most about 1.15 MP; allow room for PNG screenshots. */
export const MAX_GATEWAY_IMAGE_BYTES = 4 * 1024 * 1024;

/**
 * Build one user turn for the gateway wire. The gateway adapters own the dialect
 * (OpenAI content parts, Anthropic image blocks, Ollama images); this function only
 * decides which attachments really are images and what text accompanies them.
 * Unlike the older instruction-layer builder above, the size check uses the decoded
 * payload rather than the original file size, because a large photo can be normalized
 * before it reaches the wire.
 */
export function buildGatewayTurn(prompt: string, attachments: PartAttachment[], acceptsImages: boolean): { content: string; images: GatewayImage[]; skipped: string[] } {
  const images: GatewayImage[] = [];
  const skipped: string[] = [];
  const blocks: string[] = [];
  let usableImages = 0;
  for (const item of attachments) {
    if (item.kind !== "image") { blocks.push(textBlock(item)); continue; }
    const match = typeof item.dataUrl === "string" ? DATA_URL.exec(item.dataUrl) : null;
    let usable = false;
    if (match) {
      const base64 = match[2];
      const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
      const bytes = base64.length / 4 * 3 - padding;
      if (bytes > 0 && bytes <= MAX_GATEWAY_IMAGE_BYTES) {
        usable = true;
        usableImages += 1;
        if (acceptsImages) {
          images.push({ mime: match[1].toLowerCase(), data: base64, name: item.name });
          blocks.push("[Image: " + item.name + "]");
        } else blocks.push(textBlock(item));
      }
    }
    if (!usable) { skipped.push(item.name); blocks.push(textBlock(item)); }
  }
  const lines = [prompt.trim(), ...blocks].filter(Boolean);
  if (!acceptsImages && usableImages) lines.push("[" + usableImages + " image(s) attached, but the current model cannot see images]");
  return { content: lines.join("\n\n"), images, skipped };
}
