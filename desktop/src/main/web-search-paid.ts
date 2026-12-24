/**
 * Paid search API adapters for Exa, Tavily, Firecrawl and Parallel.
 *
 * These providers are opt-in: their ids only run when explicitly requested as a
 * provider or listed in the configured engine list. API keys come from injected
 * options or environment variables, never from source defaults. Every adapter
 * returns the same title/url/snippet shape as the keyless engines so the
 * caller can apply one relevance gate, cooldown and retry policy to all of them.
 */

export type PaidSearchEngineId = "exa" | "tavily" | "firecrawl" | "parallel";

export const PAID_SEARCH_ENGINE_IDS: PaidSearchEngineId[] = ["exa", "tavily", "firecrawl", "parallel"];

export const PAID_SEARCH_ENV_KEYS: Record<PaidSearchEngineId, string> = {
  exa: "EXA_API_KEY",
  tavily: "TAVILY_API_KEY",
  firecrawl: "FIRECRAWL_API_KEY",
  parallel: "PARALLEL_API_KEY",
};

export type PaidSearchHit = { title: string; url: string; snippet: string };

export type PaidKeyOptions = {
  keys?: Record<string, unknown>;
  apiKeys?: Record<string, unknown>;
  env?: Record<string, string | undefined>;
  exaApiKey?: unknown;
  tavilyApiKey?: unknown;
  firecrawlApiKey?: unknown;
  parallelApiKey?: unknown;
};

export type PaidFetchInit = {
  method: string;
  headers: Record<string, string>;
  body?: string;
  signal: AbortSignal;
};

export type PaidFetchResponse = { ok?: boolean; status?: number; text: () => Promise<string> };

/** A fetch-like function; injected mocks may return a Response, its shape, or a body string. */
export type PaidFetchLike = (
  url: string,
  init: PaidFetchInit,
) => Promise<PaidFetchResponse | Response | string>;

export type PaidSearchRequest = {
  engine: PaidSearchEngineId;
  url: string;
  method: "POST";
  headers: Record<string, string>;
  body: string;
};

export function isPaidSearchEngineId(value: unknown): value is PaidSearchEngineId {
  return typeof value === "string" && (PAID_SEARCH_ENGINE_IDS as string[]).includes(value);
}

const FLAT_KEY_NAMES: Record<PaidSearchEngineId, keyof PaidKeyOptions> = {
  exa: "exaApiKey",
  tavily: "tavilyApiKey",
  firecrawl: "firecrawlApiKey",
  parallel: "parallelApiKey",
};

function cleanString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Resolve one provider's key: flat option, key map, then environment. An
 * explicit env map is authoritative, so callers/tests can isolate themselves
 * from the host process environment.
 */
export function resolvePaidSearchKey(engine: PaidSearchEngineId, options: PaidKeyOptions = {}): string {
  const flat = cleanString(options[FLAT_KEY_NAMES[engine]]);
  if (flat) return flat;
  const mapped = cleanString(options.keys?.[engine]) || cleanString(options.apiKeys?.[engine]);
  if (mapped) return mapped;
  const envKey = PAID_SEARCH_ENV_KEYS[engine];
  const env = options.env && typeof options.env === "object"
    ? options.env
    : (typeof process !== "undefined" && process.env ? process.env : {});
  return cleanString(env[envKey]);
}

const PAID_ENDPOINTS: Record<PaidSearchEngineId, string> = {
  exa: "https://api.exa.ai/search",
  tavily: "https://api.tavily.com/search",
  firecrawl: "https://api.firecrawl.dev/v2/search",
  parallel: "https://api.parallel.ai/v1/search",
};

/** Build the documented POST request for one paid provider. */
export function buildPaidSearchRequest(
  engine: PaidSearchEngineId,
  query: string,
  count: number,
  apiKey: string,
): PaidSearchRequest {
  const text = String(query ?? "").trim().slice(0, 400);
  const rawCount = Number(count);
  const limit = Math.min(Math.max(Number.isFinite(rawCount) ? Math.floor(rawCount) : 8, 1), 20);
  let headers: Record<string, string>;
  let payload: Record<string, unknown>;
  switch (engine) {
    case "exa":
      headers = { "Content-Type": "application/json", "x-api-key": apiKey };
      payload = { query: text, type: "auto", numResults: limit, contents: { highlights: true } };
      break;
    case "tavily":
      headers = { "Content-Type": "application/json", Authorization: "Bearer " + apiKey };
      payload = { query: text, max_results: limit, search_depth: "basic", topic: "general", include_answer: false };
      break;
    case "firecrawl":
      headers = { "Content-Type": "application/json", Authorization: "Bearer " + apiKey };
      payload = { query: text, limit };
      break;
    case "parallel":
      headers = { "Content-Type": "application/json", "x-api-key": apiKey };
      payload = {
        objective: "Find the most relevant and authoritative web pages answering: " + text,
        search_queries: [text],
        mode: "basic",
        max_chars_total: 8000,
        advanced_settings: { max_results: limit },
      };
      break;
    default:
      throw new Error("unknown_engine");
  }
  return { engine, url: PAID_ENDPOINTS[engine], method: "POST", headers, body: JSON.stringify(payload) };
}

const ENTITY_MAP: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", apos: "'", nbsp: " ", ensp: " ", emsp: " ", thinsp: " ",
  middot: "·", hellip: "…", ldquo: "“", rdquo: "”", lsquo: "‘", rsquo: "’", mdash: "—", ndash: "–",
};

function cleanText(value: unknown, max = 320): string {
  if (typeof value !== "string") return "";
  const text = value
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (_whole, code: string) => {
      const key = String(code).toLowerCase();
      if (ENTITY_MAP[key]) return ENTITY_MAP[key];
      if (key.startsWith("#x")) return String.fromCodePoint(Number.parseInt(key.slice(2), 16) || 32);
      if (key.startsWith("#")) return String.fromCodePoint(Number.parseInt(key.slice(1), 10) || 32);
      return " ";
    })
    .replace(/\s+/g, " ")
    .trim();
  return text.length > max ? text.slice(0, max) : text;
}

function recordOf(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function parseJson(body: string): unknown {
  try { return JSON.parse(String(body)); } catch { return null; }
}

function firstString(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value;
  }
  return "";
}

function httpUrl(value: unknown): string {
  const url = typeof value === "string" ? value.trim() : "";
  return /^https?:\/\//i.test(url) ? url : "";
}

function titleFromHost(url: string): string {
  try { return new URL(url).hostname; } catch { return url; }
}

/** Exa POST /search -> { results: [{ title, url, highlights?, summary?, text? }] }. */
export function parseExaSearch(body: string): PaidSearchHit[] {
  const payload = recordOf(parseJson(body));
  const rows = Array.isArray(payload.results) ? payload.results : [];
  const hits: PaidSearchHit[] = [];
  for (const item of rows) {
    const row = recordOf(item);
    const url = httpUrl(row.url);
    const title = cleanText(row.title, 300);
    if (!url || !title) continue;
    const highlights = Array.isArray(row.highlights)
      ? row.highlights.filter((part): part is string => typeof part === "string").join(" ")
      : "";
    const snippet = firstString(highlights, row.summary, row.text);
    hits.push({ title, url, snippet: cleanText(snippet) });
  }
  return hits;
}

/** Tavily POST /search -> { results: [{ title, url, content }] }. */
export function parseTavilySearch(body: string): PaidSearchHit[] {
  const payload = recordOf(parseJson(body));
  const rows = Array.isArray(payload.results) ? payload.results : [];
  const hits: PaidSearchHit[] = [];
  for (const item of rows) {
    const row = recordOf(item);
    const url = httpUrl(row.url);
    const title = cleanText(row.title, 300);
    if (!url || !title) continue;
    const snippet = firstString(row.content, row.snippet, row.raw_content);
    hits.push({ title, url, snippet: cleanText(snippet) });
  }
  return hits;
}

/**
 * Firecrawl POST /v2/search -> { success, data: { web: [{ title, url,
 * description }] } }. Legacy array-shaped data is accepted too.
 */
export function parseFirecrawlSearch(body: string): PaidSearchHit[] {
  const payload = recordOf(parseJson(body));
  if (payload.success === false) return [];
  const data = payload.data;
  let rows: unknown[] = [];
  if (Array.isArray(data)) {
    rows = data;
  } else {
    const grouped = recordOf(data);
    if (Array.isArray(grouped.web)) rows = rows.concat(grouped.web);
    if (Array.isArray(grouped.news)) rows = rows.concat(grouped.news);
  }
  const hits: PaidSearchHit[] = [];
  for (const item of rows) {
    const row = recordOf(item);
    const url = httpUrl(row.url);
    const title = cleanText(row.title, 300);
    if (!url || !title) continue;
    const snippet = firstString(row.description, row.snippet, row.markdown, row.content);
    hits.push({ title, url, snippet: cleanText(snippet) });
  }
  return hits;
}

/** Parallel POST /v1/search -> { results: [{ url, title, excerpts: [] }] }. */
export function parseParallelSearch(body: string): PaidSearchHit[] {
  const payload = recordOf(parseJson(body));
  const rows = Array.isArray(payload.results) ? payload.results : [];
  const hits: PaidSearchHit[] = [];
  for (const item of rows) {
    const row = recordOf(item);
    const url = httpUrl(row.url);
    if (!url) continue;
    const title = cleanText(row.title, 300) || cleanText(titleFromHost(url), 300);
    if (!title) continue;
    const excerpts = Array.isArray(row.excerpts)
      ? row.excerpts.filter((part): part is string => typeof part === "string").join(" ")
      : "";
    const snippet = firstString(excerpts, row.summary, row.content);
    hits.push({ title, url, snippet: cleanText(snippet) });
  }
  return hits;
}

export const PAID_PARSERS: Record<PaidSearchEngineId, (body: string) => PaidSearchHit[]> = {
  exa: parseExaSearch,
  tavily: parseTavilySearch,
  firecrawl: parseFirecrawlSearch,
  parallel: parseParallelSearch,
};

function isTimeoutFailure(name: string, message: string): boolean {
  return name === "TimeoutError" || name === "AbortError" || /timeout|timed out|aborted/i.test(message);
}

function normalizeFetchError(reason: unknown): Error {
  const record = reason && typeof reason === "object" ? reason as { name?: unknown; message?: unknown } : {};
  const name = typeof record.name === "string" ? record.name : "";
  const message = reason instanceof Error ? reason.message : String(reason || "");
  if (isTimeoutFailure(name, message)) return new Error("search_timeout");
  if (/^search_(?:http_\d{3}|timeout|network_error)$/.test(message) || message === "provider_unconfigured") {
    return new Error(message);
  }
  return new Error("search_network_error");
}

/**
 * Run one paid search with a single abortable HTTP request. Errors use the same
 * search_http_<status>, search_timeout and provider_unconfigured vocabulary as
 * the keyless engines so classifySearchError/cooldowns/retry apply unchanged.
 */
export async function runPaidSearch(
  engine: PaidSearchEngineId,
  query: string,
  count: number,
  apiKey: string,
  options: { timeoutMs?: number; fetch?: PaidFetchLike } = {},
): Promise<PaidSearchHit[]> {
  const key = cleanString(apiKey);
  if (!key) throw new Error("provider_unconfigured");
  const request = buildPaidSearchRequest(engine, query, count, key);
  const timeoutMs = Math.max(50, Number(options.timeoutMs) || 12_000);
  const fetchImpl = options.fetch || (globalThis.fetch as unknown as PaidFetchLike);
  if (typeof fetchImpl !== "function") throw new Error("search_network_error");
  const init: PaidFetchInit = {
    method: request.method,
    headers: request.headers,
    body: request.body,
    signal: AbortSignal.timeout(timeoutMs),
  };
  let response: PaidFetchResponse | Response | string;
  try {
    response = await fetchImpl(request.url, init);
  } catch (reason) {
    throw normalizeFetchError(reason);
  }
  let status = 200;
  let ok = true;
  let body = "";
  if (typeof response === "string") {
    body = response;
  } else if (response && typeof response === "object") {
    const result = response as PaidFetchResponse;
    status = typeof result.status === "number" ? result.status : 0;
    ok = typeof result.ok === "boolean" ? result.ok : (status >= 200 && status < 300);
    try {
      body = typeof result.text === "function" ? await result.text() : "";
    } catch (reason) {
      throw normalizeFetchError(reason);
    }
  } else {
    throw new Error("search_network_error");
  }
  if (!ok) throw new Error("search_http_" + (status || 0));
  return PAID_PARSERS[engine](String(body ?? ""));
}
