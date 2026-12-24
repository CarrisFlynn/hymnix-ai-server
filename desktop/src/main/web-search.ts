/**
 * Web search with no API key and no gateway dependency.
 *
 * The model has web.fetch but needed a URL first, which is useless when it does
 * not know the address. Three findings shaped this module, all from live probes:
 *
 * - DuckDuckGo is unreachable from a mainland network, so it cannot be the default.
 * - Bing's HTML page answers a scripted request with unrelated results, so the
 *   RSS view (format=rss) is used instead: same index, 3 KB instead of 100 KB,
 *   and structured items rather than markup to scrape.
 * - Baidu's HTML does vary between layouts and rate limits, so it is the fallback
 *   and its parser tolerates both of the card shapes it has served.
 *
 * Because no engine is obliged to answer honestly, every provider's output passes
 * a relevance gate. A page of plausible-looking but unrelated links is reported
 * as a failure, not handed to the model as if it were an answer.
 */

import {
  PAID_SEARCH_ENGINE_IDS,
  isPaidSearchEngineId,
  resolvePaidSearchKey,
  runPaidSearch,
  type PaidFetchLike,
  type PaidFetchResponse,
  type PaidKeyOptions,
  type PaidSearchEngineId,
} from "./web-search-paid.ts";

export {
  PAID_SEARCH_ENV_KEYS,
  PAID_PARSERS,
  PAID_SEARCH_ENGINE_IDS,
  buildPaidSearchRequest,
  isPaidSearchEngineId,
  parseExaSearch,
  parseFirecrawlSearch,
  parseParallelSearch,
  parseTavilySearch,
  resolvePaidSearchKey,
  runPaidSearch,
} from "./web-search-paid.ts";
export type { PaidFetchLike, PaidKeyOptions, PaidSearchEngineId, PaidSearchHit, PaidSearchRequest } from "./web-search-paid.ts";

export type WebSearchHit = { title: string; url: string; snippet: string };

export type FreeSearchEngineId = "bing" | "baidu" | "ddg" | "so360" | "searxng";
export type SearchEngineId = FreeSearchEngineId | PaidSearchEngineId;
export type WebSearchProvider = "auto" | SearchEngineId;

export const FREE_SEARCH_ENGINE_IDS: FreeSearchEngineId[] = ["bing", "baidu", "ddg", "so360", "searxng"];
export const SEARCH_ENGINE_IDS: SearchEngineId[] = [...FREE_SEARCH_ENGINE_IDS, ...PAID_SEARCH_ENGINE_IDS];
export const DEFAULT_SEARCH_ENGINES: FreeSearchEngineId[] = ["bing", "baidu", "ddg", "so360"];

export type WebSearchFailureKind = "auth" | "payment" | "rate_limit" | "timeout" | "server" | "network" | "unconfigured" | "http" | "other";
export type WebSearchAttempt = { engine: string; ok?: boolean; ms: number; error?: string; hits?: number; kind?: WebSearchFailureKind | "cooldown" | "no_results" | "no_relevant_results" };

export type WebSearchResult = {
  ok: boolean;
  provider?: string;
  query?: string;
  hits: WebSearchHit[];
  error?: string;
  note?: string;
  attempts?: WebSearchAttempt[];
};

/** Injected search options. Paid keys can be flat (exaApiKey), in keys/apiKeys, or in env. */
export type SearchOptions = PaidKeyOptions & {
  engines?: unknown;
  searxUrl?: unknown;
  timeoutMs?: number;
  fetch?: PaidFetchLike;
  paidFetch?: PaidFetchLike;
  concurrency?: number;
  count?: number;
};

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", apos: "'",
  nbsp: " ", ensp: " ", emsp: " ", thinsp: " ", middot: "·", hellip: "…",
  ldquo: "“", rdquo: "”", lsquo: "‘", rsquo: "’", mdash: "—", ndash: "–",
};

/** Turn one fragment of markup into readable text. */
export function textOf(html: string): string {
  return String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (_whole, code: string) => {
      const key = String(code).toLowerCase();
      if (ENTITIES[key]) return ENTITIES[key];
      if (key.startsWith("#x")) return String.fromCodePoint(Number.parseInt(key.slice(2), 16) || 32);
      if (key.startsWith("#")) return String.fromCodePoint(Number.parseInt(key.slice(1), 10) || 32);
      return " ";
    })
    .replace(/\s+/g, " ")
    .trim();
}

/** Bing RSS: one <item> per organic result. */
export function parseBingRss(xml: string): WebSearchHit[] {
  const hits: WebSearchHit[] = [];
  for (const match of String(xml).matchAll(/<item>([\s\S]*?)<\/item>/gi)) {
    const body = match[1];
    const link = (body.match(/<link>([\s\S]*?)<\/link>/i) || [])[1] || "";
    const title = textOf((body.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || "");
    const snippet = textOf((body.match(/<description>([\s\S]*?)<\/description>/i) || [])[1] || "");
    const url = textOf(link).replace(/&amp;/g, "&");
    if (!/^https?:\/\//i.test(url) || !title) continue;
    hits.push({ title, url, snippet });
  }
  return hits;
}

/** Baidu: <div class="result c-container"> carries the real URL in mu="". */
export function parseBaidu(html: string): WebSearchHit[] {
  const hits: WebSearchHit[] = [];
  for (const part of String(html).split(/<div class="result(?:-op)? c-container/i).slice(1)) {
    const link = part.match(/\bmu="([^"]+)"/);
    const head = part.match(/<h3[^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i);
    if (!link || !head) continue;
    const url = textOf(link[1]).replace(/&amp;/g, "&");
    if (!/^https?:\/\//i.test(url)) continue;
    const title = textOf(head[1]);
    if (!title) continue;
    const abstract = part.match(/<div class="c-abstract[^"]*">([\s\S]*?)<\/div>/i)
      || part.match(/<span class="content-right[^"]*">([\s\S]*?)<\/span>/i);
    hits.push({ title, url, snippet: abstract ? textOf(abstract[1]).slice(0, 300) : "" });
  }
  return hits;
}

/**
 * True for a search engine's own result chrome rather than a page: image or
 * video tabs, "did you mean" links, and the row Baidu renders with the query as
 * its title. Those echo the query back and would otherwise defeat the relevance
 * gate — the first live probe returned "… - 百度图片" as a hit for a phrase that
 * has no results at all.
 */
export function isEngineEcho(hit: WebSearchHit, query: string): boolean {
  const url = hit.url.toLowerCase();
  if (/^https?:\/\/(?:image|img|v|video|m)\.(?:baidu|sogou|so)\.com\//.test(url)) return true;
  if (/^https?:\/\/www\.baidu\.com\/s\?/.test(url)) return true;
  if (/^https?:\/\/(?:www\.)?bing\.com\/(?:search|images|videos)\b/.test(url)) return true;
  if (/\/(?:link|l)\?url=/.test(url)) return true;
  const normalize = (value: string) => value.toLowerCase().replace(/[\s\-—_·|]+/g, "");
  return normalize(hit.title) === normalize(query);
}

/** Stable de-duplication: the same site often appears twice on one page. */
export function dedupe(hits: WebSearchHit[], limit: number): WebSearchHit[] {
  const seen = new Set<string>();
  const out: WebSearchHit[] = [];
  for (const hit of hits) {
    const key = hit.url.replace(/[#?].*$/, "").toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(hit);
    if (out.length >= limit) break;
  }
  return out;
}

/** Query tokens worth matching: Latin words of 3+, or the whole CJK phrase. */
export function queryTokens(query: string): string[] {
  const latin = (query.toLowerCase().match(/[a-z0-9]{3,}/g) || []);
  const cjk = (query.match(/[\u4e00-\u9fff]{2,}/g) || []);
  return [...new Set([...latin, ...cjk])];
}

/**
 * True when at least one hit actually mentions the query. This is the guard that
 * stops a fallback page of unrelated links from being reported as results.
 */
export function isRelevant(hits: WebSearchHit[], query: string): boolean {
  const tokens = queryTokens(query);
  if (!tokens.length) return hits.length > 0;
  return hits.some((hit) => {
    const haystack = (hit.title + " " + hit.snippet + " " + hit.url).toLowerCase();
    return tokens.some((token) => haystack.includes(token));
  });
}


/** DuckDuckGo HTML and Lite share result links, but wrap targets in /l/?uddg=. */
export function decodeDuckUrl(raw: string): string | null {
  let href = textOf(raw);
  if (!href) return null;
  if (href.startsWith("//")) href = "https:" + href;
  try {
    const parsed = new URL(href);
    if (parsed.hostname.endsWith("duckduckgo.com") && parsed.pathname.startsWith("/l/")) {
      const target = parsed.searchParams.get("uddg");
      return target && /^https?:\/\//i.test(target) ? target : null;
    }
    return /^https?:\/\//i.test(parsed.toString()) ? parsed.toString() : null;
  } catch { return null; }
}

export function parseDuckDuckGo(html: string): WebSearchHit[] {
  const hits: WebSearchHit[] = [];
  const body = String(html);
  for (const block of body.split(/<div[^>]*class="[^"]*result[^"]*results_links[^"]*"[^>]*>/i).slice(1)) {
    const anchor = block.match(/<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i)
      || block.match(/<a[^>]*href="([^"]+)"[^>]*class="[^"]*result__a[^"]*"[^>]*>([\s\S]*?)<\/a>/i);
    if (!anchor) continue;
    const url = decodeDuckUrl(anchor[1]);
    const title = textOf(anchor[2]);
    if (!url || !title) continue;
    const snippet = block.match(/class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|div|span)>/i);
    hits.push({ title, url, snippet: snippet ? textOf(snippet[1]).slice(0, 320) : "" });
  }
  if (hits.length) return hits;
  // Lite layout: result-link anchors followed by a result-snippet cell.
  const parts = body.split(/(?=<a\b[^>]*class=['"][^'"]*result-link[^'"]*['"])/i);
  for (const part of parts) {
    const anchor = part.match(/<a\b[^>]*href=['"]([^'"]+)['"][^>]*>([\s\S]*?)<\/a>/i);
    if (!anchor) continue;
    const url = decodeDuckUrl(anchor[1]);
    const title = textOf(anchor[2]);
    if (!url || !title) continue;
    const snippet = part.match(/<td[^>]*class=['"][^'"]*result-snippet[^'"]*['"][^>]*>([\s\S]*?)<\/td>/i);
    hits.push({ title, url, snippet: snippet ? textOf(snippet[1]).slice(0, 320) : "" });
  }
  return hits;
}

/** 360 Search: prefer the real URL attribute when present, not the click redirect. */
export function parseSo360(html: string): WebSearchHit[] {
  const hits: WebSearchHit[] = [];
  for (const block of String(html).split(/<li[^>]*class="[^"]*(?:res-list|result)[^"]*"[^>]*>/i).slice(1)) {
    const heading = block.match(/<h3[^>]*>[\s\S]*?<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!heading) continue;
    const real = block.match(/\bdata-(?:mdurl|url)="([^"]+)"/i);
    let href = (real && textOf(real[1])) || textOf(heading[1]);
    if (href.startsWith("//")) href = "https:" + href;
    let url = "";
    try { url = new URL(href).toString(); } catch { continue; }
    if (!/^https?:\/\//i.test(url)) continue;
    const title = textOf(heading[2]);
    if (!title) continue;
    const snippet = block.match(/<p[^>]*class="[^"]*(?:res-desc|g-ellipsis)[^"]*"[^>]*>([\s\S]*?)<\/p>/i)
      || block.match(/<div[^>]*class="[^"]*res-rich[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    hits.push({ title, url, snippet: snippet ? textOf(snippet[1]).slice(0, 320) : "" });
  }
  return hits;
}

export function parseSearxng(body: string): WebSearchHit[] {
  try {
    const data = JSON.parse(String(body));
    const rows = Array.isArray(data?.results) ? data.results : [];
    const hits: WebSearchHit[] = [];
    for (const row of rows) {
      if (!row || typeof row !== "object") continue;
      const url = typeof row.url === "string" ? row.url.trim() : "";
      const title = typeof row.title === "string" ? textOf(row.title) : "";
      if (!/^https?:\/\//i.test(url) || !title) continue;
      hits.push({ title, url, snippet: typeof row.content === "string" ? textOf(row.content).slice(0, 320) : "" });
    }
    return hits;
  } catch { return []; }
}

const ENDPOINTS: Record<FreeSearchEngineId, (query: string) => string> = {
  bing: (query) => "https://www.bing.com/search?q=" + encodeURIComponent(query) + "&format=rss&count=20",
  baidu: (query) => "https://www.baidu.com/s?wd=" + encodeURIComponent(query) + "&rn=20",
  ddg: (query) => "https://html.duckduckgo.com/html/?q=" + encodeURIComponent(query),
  so360: (query) => "https://www.so.com/s?q=" + encodeURIComponent(query),
  searxng: (query) => "https://searx.invalid/search?q=" + encodeURIComponent(query) + "&format=json",
};

const PARSERS: Record<FreeSearchEngineId, (body: string) => WebSearchHit[]> = {
  bing: parseBingRss, baidu: parseBaidu, ddg: parseDuckDuckGo, so360: parseSo360, searxng: parseSearxng,
};

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

async function fetchPage(url: string, timeoutMs: number): Promise<string> {
  const response = await fetch(url, {
    headers: { "User-Agent": UA, "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8", Accept: "application/rss+xml,text/xml,application/json,text/html;q=0.9,*/*;q=0.8" },
    redirect: "follow",
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error("search_http_" + response.status);
  // A result page is a few hundred KB at most. Read with a budget so a runaway
  // or hostile upstream cannot fill memory before we parse anything.
  const MAX_BYTES = 2 * 1024 * 1024;
  const reader = response.body?.getReader();
  if (!reader) return await response.text();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    const room = MAX_BYTES - received;
    if (value.byteLength > room) { chunks.push(value.subarray(0, room)); received = MAX_BYTES; await reader.cancel(); break; }
    chunks.push(value);
    received += value.byteLength;
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString("utf8");
}

export function isFreeSearchEngineId(value: unknown): value is FreeSearchEngineId {
  return typeof value === "string" && (FREE_SEARCH_ENGINE_IDS as string[]).includes(value);
}

export function isSearchEngineId(value: unknown): value is SearchEngineId {
  return isFreeSearchEngineId(value) || isPaidSearchEngineId(value);
}

/** Undefined keeps the defaults; an explicit empty list means the user disabled every engine. */
export function normalizeSearchEngines(value: unknown): SearchEngineId[] {
  if (value === undefined || value === null) return DEFAULT_SEARCH_ENGINES.slice();
  if (!Array.isArray(value)) return DEFAULT_SEARCH_ENGINES.slice();
  const out: SearchEngineId[] = [];
  for (const item of value) {
    if (isSearchEngineId(item) && !out.includes(item)) out.push(item);
  }
  return out;
}

export function normalizeSearxUrl(value: unknown): string {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return "";
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
    return parsed.toString().replace(/\/+$/, "");
  } catch { return ""; }
}

function endpointFor(engine: FreeSearchEngineId, query: string, searxUrl: string): string | null {
  if (engine !== "searxng") return ENDPOINTS[engine](query);
  if (!searxUrl) return null;
  return searxUrl + "/search?q=" + encodeURIComponent(query) + "&format=json";
}

const cooldowns = new Map<string, number>();

/** Tests and explicit retries can clear in-memory engine cooldowns. */
export function resetSearchCooldowns(): void { cooldowns.clear(); }

/** Which failures should cool the engine down, and which deserve one retry. */
export function classifySearchError(message: string): { cooldownMs: number; retryable: boolean; kind: WebSearchFailureKind } {
  const status = Number((message.match(/search_http_(\d{3})/) || [])[1] || 0);
  if (status === 401 || status === 407) return { cooldownMs: 10 * 60_000, retryable: false, kind: "auth" };
  if (status === 402) return { cooldownMs: 10 * 60_000, retryable: false, kind: "payment" };
  if (status === 403) return { cooldownMs: 60_000, retryable: false, kind: "auth" };
  if (status === 429) return { cooldownMs: 60_000, retryable: false, kind: "rate_limit" };
  if (status >= 500) return { cooldownMs: 0, retryable: true, kind: "server" };
  if (/timeout|timed out|aborted/i.test(message)) return { cooldownMs: 0, retryable: true, kind: "timeout" };
  if (message === "provider_unconfigured") return { cooldownMs: 0, retryable: false, kind: "unconfigured" };
  if (message === "search_network_error") return { cooldownMs: 0, retryable: true, kind: "network" };
  if (status >= 400) return { cooldownMs: 0, retryable: false, kind: "http" };
  return { cooldownMs: 0, retryable: false, kind: "other" };
}

function cooldownKey(engine: SearchEngineId, searxUrl: string): string {
  return engine + "|" + (engine === "searxng" ? searxUrl : "");
}

type SimpleFetch = (url: string, timeoutMs: number) => Promise<string>;

type EngineRunOptions = {
  searxUrl: string;
  timeoutMs: number;
  keyOptions: PaidKeyOptions;
  paidFetch?: PaidFetchLike;
};

type EngineRun = { ok: boolean; hits: WebSearchHit[]; error?: string; hadResults?: boolean };

function keyOptionsFrom(source: PaidKeyOptions): PaidKeyOptions {
  return {
    keys: source.keys,
    apiKeys: source.apiKeys,
    env: source.env,
    exaApiKey: source.exaApiKey,
    tavilyApiKey: source.tavilyApiKey,
    firecrawlApiKey: source.firecrawlApiKey,
    parallelApiKey: source.parallelApiKey,
  };
}

function normalizeSimpleFetchError(reason: unknown): Error {
  const record = reason && typeof reason === "object" ? reason as { name?: unknown; message?: unknown } : {};
  const name = typeof record.name === "string" ? record.name : "";
  const message = reason instanceof Error ? reason.message : String(reason || "");
  if (name === "TimeoutError" || name === "AbortError" || /timeout|timed out|aborted/i.test(message)) return new Error("search_timeout");
  if (/^search_http_\d{3}$/.test(message)) return new Error(message);
  return reason instanceof Error ? reason : new Error(message || "search_unavailable");
}

/** Adapt an injected fetch-like function to the keyless engines' body-string interface. */
function simpleFetchFromGeneric(generic: PaidFetchLike): SimpleFetch {
  return async (url, timeoutMs) => {
    let response: PaidFetchResponse | Response | string;
    try {
      response = await generic(url, {
        method: "GET",
        headers: { "User-Agent": UA, "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8", Accept: "application/rss+xml,text/xml,application/json,text/html;q=0.9,*/*;q=0.8" },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (reason) { throw normalizeSimpleFetchError(reason); }
    if (typeof response === "string") return response;
    if (!response || typeof response !== "object" || typeof (response as PaidFetchResponse).text !== "function") throw new Error("search_invalid_response");
    const result = response as PaidFetchResponse;
    const status = typeof result.status === "number" ? result.status : 0;
    const ok = typeof result.ok === "boolean" ? result.ok : (status >= 200 && status < 300);
    if (!ok) throw new Error("search_http_" + (status || 0));
    try { return await result.text(); } catch (reason) { throw normalizeSimpleFetchError(reason); }
  };
}

function paidFetchFromSimple(simple: SimpleFetch, timeoutMs: number): PaidFetchLike {
  return async (url) => {
    const body = await simple(url, timeoutMs);
    return { ok: true, status: 200, text: async () => body };
  };
}

function resolveFreeFetch(options: SearchOptions, fallback?: SimpleFetch): SimpleFetch {
  if (fallback) return fallback;
  if (typeof options.fetch === "function") return simpleFetchFromGeneric(options.fetch);
  return fetchPage;
}

function resolvePaidFetch(options: SearchOptions, fallback: SimpleFetch | undefined, timeoutMs: number): PaidFetchLike | undefined {
  if (typeof options.paidFetch === "function") return options.paidFetch;
  if (typeof options.fetch === "function") return options.fetch;
  if (fallback) return paidFetchFromSimple(fallback, timeoutMs);
  return undefined;
}

async function runEngine(
  engine: SearchEngineId,
  query: string,
  count: number,
  options: EngineRunOptions,
  fetchImpl: SimpleFetch,
  attempts: WebSearchAttempt[],
  bypassCooldown = false,
): Promise<EngineRun> {
  const key = cooldownKey(engine, options.searxUrl);
  const until = cooldowns.get(key) || 0;
  if (!bypassCooldown && until > Date.now()) {
    attempts.push({ engine, ms: 0, error: "cooldown", kind: "cooldown" });
    return { ok: false, hits: [], error: "cooldown" };
  }
  let endpoint: string | null = null;
  let paidKey = "";
  if (isFreeSearchEngineId(engine)) {
    endpoint = endpointFor(engine, query, options.searxUrl);
    if (!endpoint) {
      const error = engine === "searxng" ? "searx_url_missing" : "unknown_engine";
      attempts.push({ engine, ms: 0, error, kind: "other" });
      return { ok: false, hits: [], error };
    }
  } else {
    paidKey = resolvePaidSearchKey(engine, options.keyOptions);
    if (!paidKey) {
      attempts.push({ engine, ms: 0, error: "provider_unconfigured", kind: "unconfigured" });
      return { ok: false, hits: [], error: "provider_unconfigured" };
    }
  }
  let lastError = "search_unavailable";
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const started = Date.now();
    try {
      let parsed: WebSearchHit[];
      if (isFreeSearchEngineId(engine)) {
        const body = await fetchImpl(endpoint as string, options.timeoutMs);
        parsed = PARSERS[engine](body);
      } else {
        parsed = await runPaidSearch(engine, query, count, paidKey, { timeoutMs: options.timeoutMs, fetch: options.paidFetch });
      }
      const hits = dedupe(parsed, count).filter((hit) => !isEngineEcho(hit, query));
      if (!hits.length) {
        attempts.push({ engine, ms: Date.now() - started, error: "no_results", kind: "no_results" });
        return { ok: false, hits: [], error: "no_results" };
      }
      if (!isRelevant(hits, query)) {
        attempts.push({ engine, ms: Date.now() - started, error: "no_relevant_results", hits: hits.length, kind: "no_relevant_results" });
        return { ok: false, hits: [], error: "no_relevant_results", hadResults: true };
      }
      attempts.push({ engine, ok: true, ms: Date.now() - started, hits: hits.length });
      cooldowns.delete(key);
      return { ok: true, hits };
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason || "search_unavailable");
      lastError = message;
      const verdict = classifySearchError(message);
      attempts.push({ engine, ms: Date.now() - started, error: message, kind: verdict.kind });
      if (verdict.cooldownMs > 0) cooldowns.set(key, Date.now() + verdict.cooldownMs);
      if (verdict.retryable && attempt === 0) continue;
      break;
    }
  }
  return { ok: false, hits: [], error: lastError };
}

/**
 * One search, in the requested engine or in the enabled engines' order. Each
 * engine in turn is checked; failures cool down, transient errors retry once,
 * and nothing is reported unless the hits actually mention the query.
 */
export async function searchWeb(
  input: { query?: unknown; count?: unknown; provider?: unknown },
  optionsOrFetch: SearchOptions | SimpleFetch = {},
  explicitFetch?: SimpleFetch,
): Promise<WebSearchResult> {
  const query = String(input.query ?? "").trim().slice(0, 400);
  if (!query) return { ok: false, error: "query_required", hits: [] };
  const rawCount = Number(input.count);
  const count = Math.min(Math.max(Number.isFinite(rawCount) ? Math.floor(rawCount) : 8, 1), 20);
  const options: SearchOptions = typeof optionsOrFetch === "function" ? {} : (optionsOrFetch || {});
  const fallbackSimple = typeof optionsOrFetch === "function" ? optionsOrFetch : explicitFetch;
  const timeoutMs = Math.max(1000, Number(options.timeoutMs) || 12_000);
  const fetchImpl = resolveFreeFetch(options, fallbackSimple);
  const paidFetch = resolvePaidFetch(options, fallbackSimple, timeoutMs);
  const requested = String(input.provider ?? "auto");
  let order: SearchEngineId[];
  if (isSearchEngineId(requested)) order = [requested];
  else order = normalizeSearchEngines(options.engines);
  if (!order.length) return { ok: false, error: "no_search_engine_enabled", query, hits: [] };
  const engineOptions: EngineRunOptions = {
    searxUrl: normalizeSearxUrl(options.searxUrl),
    timeoutMs,
    keyOptions: keyOptionsFrom(options),
    paidFetch,
  };
  const attempts: WebSearchAttempt[] = [];
  let sawResults = false;
  for (const engine of order) {
    const result = await runEngine(engine, query, count, engineOptions, fetchImpl, attempts);
    if (result.hadResults) sawResults = true;
    if (result.ok) {
      const failures = attempts.filter((row) => !row.ok);
      const note = failures.length
        ? "Note: " + failures.map((row) => row.engine + " " + (row.error || "failed")).join(", ") + "; using " + engine + "."
        : undefined;
      return { ok: true, provider: engine, query, hits: result.hits, ...(failures.length ? { note, attempts } : {}) };
    }
  }
  const failureErrors = attempts.filter((row) => !row.ok).map((row) => row.error || "");
  const allUnconfigured = failureErrors.length > 0 && failureErrors.every((err) => err === "provider_unconfigured");
  return {
    ok: false,
    error: allUnconfigured ? "provider_unconfigured" : sawResults ? "no_relevant_results" : "search_unavailable",
    query,
    hits: [],
    ...(attempts.length ? { attempts } : {}),
  };
}

export const MAX_MULTI_CONCURRENCY = 3;

export type MultiSearchInput = { query?: unknown; count?: unknown; provider?: unknown; engines?: unknown };
export type MultiSearchHit = WebSearchHit & { engines: SearchEngineId[] };
export type MultiSearchEngineResult = {
  engine: SearchEngineId;
  ok: boolean;
  ms: number;
  hits: number;
  error?: string;
  attempts: WebSearchAttempt[];
};
export type MultiSearchResult = {
  ok: boolean;
  query?: string;
  engines?: SearchEngineId[];
  hits: MultiSearchHit[];
  results: MultiSearchEngineResult[];
  attempts?: WebSearchAttempt[];
  error?: string;
  note?: string;
};

const TRACKING_PARAMS = new Set(["gclid", "fbclid", "msclkid", "mc_cid", "mc_eid", "igshid", "ref", "ref_src", "source", "_hsenc", "_hsmi"]);

/** URL identity for cross-engine merging: ignore fragments, tracking params and trailing slashes. */
export function normalizeSearchUrl(raw: string): string {
  const value = String(raw ?? "").trim();
  if (!value) return "";
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return value.toLowerCase();
    parsed.hash = "";
    parsed.hostname = parsed.hostname.toLowerCase();
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (/^utm_/i.test(key) || TRACKING_PARAMS.has(key.toLowerCase())) parsed.searchParams.delete(key);
    }
    parsed.searchParams.sort();
    parsed.pathname = parsed.pathname.replace(/\/+$/, "") || "/";
    const path = parsed.pathname === "/" ? "" : parsed.pathname;
    const query = parsed.searchParams.toString();
    return parsed.origin + path + (query ? "?" + query : "");
  } catch {
    return value.replace(/[#?].*$/, "").toLowerCase();
  }
}

/** Round-robin merge across engines, collapsing duplicate URLs and keeping every source engine. */
export function mergeSearchHits(groups: { engine: SearchEngineId; hits: WebSearchHit[] }[], limit = 20): MultiSearchHit[] {
  const rawLimit = Number(limit);
  const max = Math.min(Math.max(Number.isFinite(rawLimit) ? Math.floor(rawLimit) : 20, 1), 20);
  const merged: MultiSearchHit[] = [];
  const byKey = new Map<string, MultiSearchHit>();
  const positions = groups.map(() => 0);
  let added = true;
  while (merged.length < max && added) {
    added = false;
    for (let index = 0; index < groups.length && merged.length < max; index += 1) {
      const group = groups[index];
      while (positions[index] < group.hits.length) {
        const next = group.hits[positions[index]];
        positions[index] += 1;
        const key = normalizeSearchUrl(next.url);
        if (!key) continue;
        const existing = byKey.get(key);
        if (existing) {
          if (!existing.engines.includes(group.engine)) existing.engines.push(group.engine);
          if (!existing.snippet && next.snippet) existing.snippet = next.snippet;
          if (!existing.title && next.title) existing.title = next.title;
          continue;
        }
        const entry: MultiSearchHit = { title: next.title, url: next.url, snippet: next.snippet, engines: [group.engine] };
        byKey.set(key, entry);
        merged.push(entry);
        added = true;
        break;
      }
    }
  }
  return merged;
}

async function mapWithConcurrency<T, R>(items: T[], limit: number, worker: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const width = Math.min(Math.max(1, limit), items.length);
  const runners = Array.from({ length: width }, async () => {
    for (;;) {
      const index = next;
      next += 1;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

/**
 * Query several engines concurrently (at most three in flight, bounded retries)
 * and merge the results round-robin by normalized URL. Partial failures stay
 * visible per engine while hits from healthy engines are still returned.
 */
export async function searchWebMulti(
  queryOrInput: string | MultiSearchInput,
  countOrOptions?: number | SearchOptions,
  maybeOptions?: SearchOptions,
  explicitFetch?: SimpleFetch,
): Promise<MultiSearchResult> {
  let input: MultiSearchInput;
  let countRaw: unknown;
  let options: SearchOptions;
  if (typeof queryOrInput === "string") {
    input = { query: queryOrInput };
    if (typeof countOrOptions === "number") {
      countRaw = countOrOptions;
      options = maybeOptions || {};
    } else {
      options = countOrOptions && typeof countOrOptions === "object" ? countOrOptions as SearchOptions : (maybeOptions || {});
      countRaw = options.count;
    }
  } else {
    input = queryOrInput && typeof queryOrInput === "object" ? queryOrInput : {};
    if (typeof countOrOptions === "number") {
      countRaw = countOrOptions;
      options = maybeOptions || {};
    } else if (countOrOptions && typeof countOrOptions === "object") {
      options = countOrOptions as SearchOptions;
      countRaw = input.count ?? options.count;
    } else {
      options = maybeOptions || {};
      countRaw = input.count ?? options.count;
    }
  }
  const query = String(input.query ?? "").trim().slice(0, 400);
  if (!query) return { ok: false, error: "query_required", hits: [], results: [], engines: [] };
  const rawCount = Number(countRaw);
  const count = Math.min(Math.max(Number.isFinite(rawCount) ? Math.floor(rawCount) : 8, 1), 20);
  const requested = String(input.provider ?? "auto");
  let engines: SearchEngineId[];
  if (isSearchEngineId(requested)) engines = [requested];
  else engines = normalizeSearchEngines(input.engines !== undefined ? input.engines : options.engines);
  if (!engines.length) return { ok: false, error: "no_search_engine_enabled", query, engines: [], hits: [], results: [] };
  const timeoutMs = Math.max(1000, Number(options.timeoutMs) || 12_000);
  const freeFetch = resolveFreeFetch(options, explicitFetch);
  const paidFetch = resolvePaidFetch(options, explicitFetch, timeoutMs);
  const runtime: EngineRunOptions = {
    searxUrl: normalizeSearxUrl(options.searxUrl),
    timeoutMs,
    keyOptions: keyOptionsFrom(options),
    paidFetch,
  };
  const requestedConcurrency = Number(options.concurrency);
  const concurrency = Math.min(
    MAX_MULTI_CONCURRENCY,
    Math.max(1, Number.isFinite(requestedConcurrency) && requestedConcurrency > 0 ? Math.floor(requestedConcurrency) : MAX_MULTI_CONCURRENCY),
  );
  const outcomes = await mapWithConcurrency(engines, concurrency, async (engine) => {
    const engineAttempts: WebSearchAttempt[] = [];
    const started = Date.now();
    const run = await runEngine(engine, query, count, runtime, freeFetch, engineAttempts);
    return { engine, ok: run.ok, ms: Date.now() - started, hits: run.hits, error: run.error, hadResults: !!run.hadResults, attempts: engineAttempts };
  });
  const results: MultiSearchEngineResult[] = outcomes.map((outcome) => ({
    engine: outcome.engine,
    ok: outcome.ok,
    ms: outcome.ms,
    hits: outcome.hits.length,
    ...(outcome.error ? { error: outcome.error } : {}),
    attempts: outcome.attempts,
  }));
  const attempts = results.flatMap((result) => result.attempts);
  const ok = outcomes.some((outcome) => outcome.ok);
  if (!ok) {
    const failureErrors = outcomes.map((outcome) => outcome.error || "");
    const allUnconfigured = failureErrors.length > 0 && failureErrors.every((err) => err === "provider_unconfigured");
    const sawResults = outcomes.some((outcome) => outcome.hadResults);
    return {
      ok: false,
      error: allUnconfigured ? "provider_unconfigured" : sawResults ? "no_relevant_results" : "search_unavailable",
      query,
      engines,
      hits: [],
      results,
      attempts,
    };
  }
  const groups = outcomes.filter((outcome) => outcome.ok && outcome.hits.length > 0).map((outcome) => ({ engine: outcome.engine, hits: outcome.hits }));
  const hits = mergeSearchHits(groups, count);
  const failed = results.filter((result) => !result.ok);
  const note = failed.length ? "Partial: " + failed.map((result) => result.engine + " " + (result.error || "failed")).join(", ") + "." : undefined;
  return { ok: true, query, engines, hits, results, attempts, ...(note ? { note } : {}) };
}

export const multiSearch = searchWebMulti;
export const multi_search = searchWebMulti;

export type SearchEngineTest = { engine: string; ok: boolean; ms: number; hits: number; error?: string };

/** Test each listed engine directly, without fallback chains or cooldowns. */
export async function testSearchEngines(
  input: { engines?: unknown; query?: unknown; searxUrl?: unknown } & PaidKeyOptions & { timeoutMs?: number } = {},
  fetchImpl?: SimpleFetch,
  options: SearchOptions = {},
): Promise<{ ok: boolean; results: SearchEngineTest[] }> {
  const query = String(input.query ?? "OpenAI").trim().slice(0, 120) || "OpenAI";
  const engines = normalizeSearchEngines(input.engines);
  const searxUrl = normalizeSearxUrl(input.searxUrl ?? options.searxUrl);
  const merged: SearchOptions = {
    ...options,
    keys: options.keys ?? input.keys,
    apiKeys: options.apiKeys ?? input.apiKeys,
    env: options.env ?? input.env,
    exaApiKey: options.exaApiKey ?? input.exaApiKey,
    tavilyApiKey: options.tavilyApiKey ?? input.tavilyApiKey,
    firecrawlApiKey: options.firecrawlApiKey ?? input.firecrawlApiKey,
    parallelApiKey: options.parallelApiKey ?? input.parallelApiKey,
  };
  const timeoutMs = Math.max(1000, Number(options.timeoutMs ?? input.timeoutMs) || 8_000);
  const freeFetch = resolveFreeFetch(merged, fetchImpl);
  const paidFetch = resolvePaidFetch(merged, fetchImpl, timeoutMs);
  const runtime: EngineRunOptions = { searxUrl, timeoutMs, keyOptions: keyOptionsFrom(merged), paidFetch };
  const results: SearchEngineTest[] = [];
  for (const engine of engines) {
    const attempts: WebSearchAttempt[] = [];
    const started = Date.now();
    const result = await runEngine(engine, query, 5, runtime, freeFetch, attempts, true);
    results.push({ engine, ok: result.ok, ms: Date.now() - started, hits: result.hits.length, ...(result.error ? { error: result.error } : {}) });
  }
  return { ok: true, results };
}
