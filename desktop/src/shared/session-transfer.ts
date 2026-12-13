/**
 * A conversation as a file that another machine can open.
 *
 * Claude resumes a session across devices through its own account; Orbit has no
 * account, so the honest version of "carry this conversation over" is a JSON file:
 * the same messages, the same name, the same model, nothing that only makes sense on
 * one machine (ids, pins, fingerprints) required.
 *
 * The parser is deliberately strict about shape and generous about versions: a file
 * from a newer build is refused by name, not by crashing on an unknown field.
 */
export const SESSION_FILE_FORMAT = "hymnix-session";
export const SESSION_FILE_VERSION = 1;
export const MAX_SESSION_BYTES = 8 * 1024 * 1024;
export const MAX_SESSION_MESSAGES = 5000;

export type TransferMessage = { role: "user" | "assistant"; content: string; at?: string; reasoning?: string };
export type TransferSession = {
  format: typeof SESSION_FILE_FORMAT;
  version: number;
  name: string;
  model?: string;
  createdAt?: string;
  exportedAt: string;
  messages: TransferMessage[];
};

/** Only the fields that mean something on the other machine. */
export function toTransferSession(input: { name: string; model?: string; createdAt?: string; messages: ReadonlyArray<{ role: string; content: string; at?: string; reasoning?: string }> }, now: Date = new Date()): TransferSession {
  const messages = input.messages
    .filter((message) => (message.role === "user" || message.role === "assistant") && typeof message.content === "string")
    .slice(0, MAX_SESSION_MESSAGES)
    .map((message) => ({
      role: message.role as "user" | "assistant",
      content: message.content,
      ...(message.at ? { at: message.at } : {}),
      ...(message.role === "assistant" && message.reasoning ? { reasoning: message.reasoning.slice(0, 20000) } : {}),
    }));
  return {
    format: SESSION_FILE_FORMAT,
    version: SESSION_FILE_VERSION,
    name: String(input.name || "Untitled session").slice(0, 200),
    ...(input.model ? { model: input.model } : {}),
    ...(input.createdAt ? { createdAt: input.createdAt } : {}),
    exportedAt: now.toISOString(),
    messages,
  };
}

export type ParseResult = { ok: true; session: TransferSession } | { ok: false; error: string };

/** Parse and validate; every failure is a reason a person can act on. */
export function parseTransferSession(text: string): ParseResult {
  if (typeof text !== "string" || !text.trim()) return { ok: false, error: "empty_file" };
  if (text.length > MAX_SESSION_BYTES) return { ok: false, error: "file_too_large" };
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { return { ok: false, error: "not_json" }; }
  if (!parsed || typeof parsed !== "object") return { ok: false, error: "not_a_session" };
  const candidate = parsed as Partial<TransferSession>;
  if (candidate.format !== SESSION_FILE_FORMAT) return { ok: false, error: "not_a_session" };
  if (typeof candidate.version !== "number" || candidate.version > SESSION_FILE_VERSION) return { ok: false, error: "newer_version" };
  if (!Array.isArray(candidate.messages)) return { ok: false, error: "not_a_session" };
  if (candidate.messages.length === 0) return { ok: false, error: "no_messages" };
  if (candidate.messages.length > MAX_SESSION_MESSAGES) return { ok: false, error: "too_many_messages" };
  const messages: TransferMessage[] = [];
  for (const item of candidate.messages) {
    if (!item || typeof item !== "object") return { ok: false, error: "not_a_session" };
    const message = item as Partial<TransferMessage>;
    if ((message.role !== "user" && message.role !== "assistant") || typeof message.content !== "string") return { ok: false, error: "not_a_session" };
    messages.push({ role: message.role, content: message.content, ...(message.at ? { at: String(message.at) } : {}), ...(message.reasoning ? { reasoning: String(message.reasoning) } : {}) });
  }
  return {
    ok: true,
    session: {
      format: SESSION_FILE_FORMAT,
      version: candidate.version,
      name: String(candidate.name || "Imported session").slice(0, 200),
      ...(candidate.model ? { model: String(candidate.model) } : {}),
      ...(candidate.createdAt ? { createdAt: String(candidate.createdAt) } : {}),
      exportedAt: String(candidate.exportedAt || ""),
      messages,
    },
  };
}
