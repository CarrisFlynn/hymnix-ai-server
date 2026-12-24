/**
 * How large a model's context window actually is.
 *
 * Ollama knows: /api/show returns model_info, where the architecture key carries
 * context_length. Hymnix used to fold conversations at a fixed 8000 tokens because
 * nothing asked, which folded a 128k model's conversation for no reason and left a
 * 4k model overflowing. Asking costs one local request, cached per model.
 */

/** The context length hidden in an /api/show payload, or null when it is not there. */
export function readContextLength(payload: unknown): number | null {
  if (!payload || typeof payload !== "object") return null;
  const info = (payload as { model_info?: unknown }).model_info;
  if (!info || typeof info !== "object" || Array.isArray(info)) return null;
  // Keys are "<architecture>.context_length"; a few builds also write num_ctx.
  const rows = Object.entries(info as Record<string, unknown>);
  for (const [key, value] of rows) {
    if (!/\.context_length$/.test(key)) continue;
    const length = Number(value);
    if (Number.isInteger(length) && length > 0 && length <= 1_048_576) return length;
  }
  for (const key of ["context_length", "num_ctx"]) {
    const length = Number((info as Record<string, unknown>)[key]);
    if (Number.isInteger(length) && length > 0 && length <= 1_048_576) return length;
  }
  return null;
}

export type ContextLookup = { ok: true; model: string; contextLength: number } | { ok: false; error: string; message?: string };

/**
 * Ask one Ollama for a model's window. A slow or missing server must never hold a
 * turn, so it is one request with a deadline, and an answer is null when the server
 * does not know.
 */
export async function fetchContextLength(baseUrl: string | URL, model: string, options: { timeoutMs?: number; fetchImpl?: typeof fetch } = {}): Promise<ContextLookup> {
  const name = String(model || "").trim();
  if (!name) return { ok: false, error: "model_required" };
  const doFetch = options.fetchImpl || fetch;
  const timeoutMs = Math.max(500, Number(options.timeoutMs) || 5000);
  let lastDetail = "";
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await doFetch(new URL("/api/show", baseUrl).toString(), {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ model: name }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) return { ok: false, error: "ollama_http_" + response.status, message: "Ollama returned HTTP " + response.status };
      const body: unknown = await response.json().catch(() => null);
      const contextLength = readContextLength(body);
      if (!contextLength) return { ok: false, error: "context_unknown", message: "This model does not report a context length." };
      return { ok: true, model: name, contextLength };
    } catch (error) {
      lastDetail = error instanceof Error ? error.message : String(error);
      const transient = attempt === 0 && !/abort|timeout/i.test(lastDetail);
      if (transient) { await new Promise((resolve) => setTimeout(resolve, 50)); continue; }
      break;
    }
  }
  return { ok: false, error: "context_unavailable", message: lastDetail.slice(0, 200) };
}

/** One answer per model is enough: a window does not change while the app runs. */
export class ContextCache {
  private rows = new Map<string, { at: number; row: ContextLookup }>();
  private readonly ttlMs: number;
  private readonly clock: () => number;

  constructor(ttlMs = 10 * 60_000, clock: () => number = Date.now) {
    this.ttlMs = ttlMs;
    this.clock = clock;
  }

  get(model: string): ContextLookup | null {
    const row = this.rows.get(String(model || ""));
    if (!row) return null;
    if (this.clock() - row.at > this.ttlMs) { this.rows.delete(String(model || "")); return null; }
    return row.row;
  }

  set(model: string, row: ContextLookup): void {
    const key = String(model || "");
    if (!key) return;
    if (this.rows.size > 200) this.rows.clear();
    this.rows.set(key, { at: this.clock(), row });
  }

  clear(): void { this.rows.clear(); }
}
