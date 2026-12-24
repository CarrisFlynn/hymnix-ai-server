import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import {
  buildPaidSearchRequest,
  classifySearchError,
  isPaidSearchEngineId,
  mergeSearchHits,
  normalizeSearchEngines,
  normalizeSearchUrl,
  parseExaSearch,
  parseFirecrawlSearch,
  parseParallelSearch,
  parseTavilySearch,
  resetSearchCooldowns,
  resolvePaidSearchKey,
  searchWeb,
  searchWebMulti,
  testSearchEngines,
} from "../src/main/web-search.ts";

beforeEach(() => resetSearchCooldowns());

function jsonResult(payload, status = 200) {
  const body = typeof payload === "string" ? payload : JSON.stringify(payload);
  return { ok: status >= 200 && status < 300, status, text: async () => body };
}

const EXA_OK = {
  requestId: "req-1",
  results: [
    { title: "asyncio docs", url: "https://docs.python.org/3/library/asyncio.html", highlights: ["asyncio is a library to write concurrent code"] },
    { title: "broken", url: "ftp://example.com/nope", highlights: ["asyncio"] },
  ],
};
const TAVILY_OK = {
  query: "asyncio",
  results: [{ title: "asyncio guide", url: "https://example.com/tavily-asyncio", content: "Python asyncio tutorial" }],
};
const FIRECRAWL_OK = {
  success: true,
  data: { web: [{ title: "asyncio firecrawl", url: "https://example.com/firecrawl-asyncio", description: "Python asyncio description" }], news: [] },
};
const PARALLEL_OK = {
  search_id: "search-1",
  results: [
    { url: "https://example.com/parallel-asyncio", title: "asyncio parallel", excerpts: ["Python asyncio excerpts", "second excerpt"] },
    { url: "https://example.com/no-title-asyncio", title: null, excerpts: ["asyncio host fallback"] },
  ],
};

const BING_RSS = '<rss><channel><item><title>asyncio docs</title><link>https://example.com/bing-asyncio</link><description>Python asyncio</description></item></channel></rss>';
const BAIDU_HTML = '<div class="result c-container" mu="https://example.com/baidu-asyncio"><h3><a href="#">asyncio guide</a></h3><div class="c-abstract">Python asyncio</div></div>';
const DDG_HTML = '<div class="result results_links results_links_deep"><a class="result__a" href="https://example.com/ddg-asyncio">asyncio ddg</a><a class="result__snippet">Python asyncio</a></div>';
const SO360_HTML = '<li class="res-list"><h3><a href="https://example.com/so-asyncio" data-mdurl="https://example.com/so-asyncio">asyncio so</a></h3><p class="res-desc">Python asyncio</p></li>';
const SEARX_JSON = JSON.stringify({ results: [{ title: "asyncio searx", url: "https://example.com/searx-asyncio", content: "Python asyncio" }] });

test("paid parsers read real response shapes and drop unusable rows", () => {
  const exa = parseExaSearch(JSON.stringify(EXA_OK));
  assert.equal(exa.length, 1);
  assert.equal(exa[0].title, "asyncio docs");
  assert.ok(exa[0].snippet.includes("concurrent code"));
  const tavily = parseTavilySearch(JSON.stringify(TAVILY_OK));
  assert.deepEqual(tavily.map((hit) => hit.url), ["https://example.com/tavily-asyncio"]);
  assert.equal(tavily[0].snippet, "Python asyncio tutorial");
  const firecrawl = parseFirecrawlSearch(JSON.stringify(FIRECRAWL_OK));
  assert.equal(firecrawl[0].snippet, "Python asyncio description");
  const legacy = parseFirecrawlSearch(JSON.stringify({ success: true, data: [{ title: "asyncio legacy", url: "https://example.com/legacy", description: "asyncio" }] }));
  assert.equal(legacy.length, 1);
  const parallel = parseParallelSearch(JSON.stringify(PARALLEL_OK));
  assert.equal(parallel.length, 2);
  assert.ok(parallel[0].snippet.includes("excerpts"));
  assert.equal(parallel[1].title, "example.com", "nullable Parallel title falls back to hostname");
  assert.deepEqual(parseExaSearch("<html>not json</html>"), []);
  assert.deepEqual(parseTavilySearch(JSON.stringify({ results: "nope" })), []);
  assert.deepEqual(parseFirecrawlSearch(JSON.stringify({ success: false, data: { web: [] } })), []);
  assert.deepEqual(parseParallelSearch("{}"), []);
});

test("paid requests use documented endpoints, auth headers and payloads", () => {
  const exa = buildPaidSearchRequest("exa", "asyncio", 5, "exa-key");
  assert.equal(exa.url, "https://api.exa.ai/search");
  assert.equal(exa.method, "POST");
  assert.equal(exa.headers["x-api-key"], "exa-key");
  const exaBody = JSON.parse(exa.body);
  assert.equal(exaBody.query, "asyncio");
  assert.equal(exaBody.type, "auto");
  assert.equal(exaBody.numResults, 5);
  assert.deepEqual(exaBody.contents, { highlights: true });

  const tavily = buildPaidSearchRequest("tavily", "asyncio", 4, "tvly-key");
  assert.equal(tavily.url, "https://api.tavily.com/search");
  assert.equal(tavily.headers.Authorization, "Bearer tvly-key");
  assert.equal(JSON.parse(tavily.body).max_results, 4);
  assert.equal(JSON.parse(tavily.body).search_depth, "basic");

  const firecrawl = buildPaidSearchRequest("firecrawl", "asyncio", 3, "fc-key");
  assert.equal(firecrawl.url, "https://api.firecrawl.dev/v2/search");
  assert.equal(firecrawl.headers.Authorization, "Bearer fc-key");
  assert.deepEqual(JSON.parse(firecrawl.body), { query: "asyncio", limit: 3 });

  const parallel = buildPaidSearchRequest("parallel", "asyncio", 6, "par-key");
  assert.equal(parallel.url, "https://api.parallel.ai/v1/search");
  assert.equal(parallel.headers["x-api-key"], "par-key");
  const parallelBody = JSON.parse(parallel.body);
  assert.deepEqual(parallelBody.search_queries, ["asyncio"]);
  assert.equal(parallelBody.mode, "basic");
  assert.equal(parallelBody.advanced_settings.max_results, 6);
});

test("keys resolve from options or env and explicit env map is authoritative", () => {
  assert.equal(resolvePaidSearchKey("exa", { env: { EXA_API_KEY: "env-exa" } }), "env-exa");
  assert.equal(resolvePaidSearchKey("exa", { env: { EXA_API_KEY: "env-exa" }, keys: { exa: "opt-exa" } }), "opt-exa");
  assert.equal(resolvePaidSearchKey("tavily", { env: {}, tavilyApiKey: "flat-tvly" }), "flat-tvly");
  assert.equal(resolvePaidSearchKey("firecrawl", { env: {} }), "");
  assert.equal(resolvePaidSearchKey("parallel", { apiKeys: { parallel: "api-map-par" }, env: {} }), "api-map-par");
  assert.equal(resolvePaidSearchKey("exa", { env: {} }), "");
  assert.equal(isPaidSearchEngineId("exa"), true);
  assert.equal(isPaidSearchEngineId("bing"), false);
});

test("searchWeb runs every paid adapter with injected fetch", async () => {
  const cases = [
    { provider: "exa", fixture: EXA_OK, url: "https://api.exa.ai/search", header: ["x-api-key", "exa-key"], hits: 1 },
    { provider: "tavily", fixture: TAVILY_OK, url: "https://api.tavily.com/search", header: ["Authorization", "Bearer tavily-key"], hits: 1 },
    { provider: "firecrawl", fixture: FIRECRAWL_OK, url: "https://api.firecrawl.dev/v2/search", header: ["Authorization", "Bearer firecrawl-key"], hits: 1 },
    { provider: "parallel", fixture: PARALLEL_OK, url: "https://api.parallel.ai/v1/search", header: ["x-api-key", "parallel-key"], hits: 2 },
  ];
  for (const item of cases) {
    resetSearchCooldowns();
    let seen;
    const result = await searchWeb({ query: "asyncio", provider: item.provider }, {
      env: {},
      keys: { [item.provider]: item.header[1].replace(/^Bearer /, "") },
      fetch: async (url, init) => {
        seen = { url, init };
        return jsonResult(item.fixture);
      },
    });
    assert.equal(result.ok, true, item.provider + " should parse and pass relevance");
    assert.equal(result.provider, item.provider);
    assert.equal(result.hits.length, item.hits);
    assert.equal(seen.url, item.url);
    assert.equal(seen.init.method, "POST");
    assert.equal(seen.init.headers[item.header[0]], item.header[1]);
    assert.equal(JSON.parse(seen.init.body).query ?? JSON.parse(seen.init.body).search_queries[0], "asyncio");
  }
});

test("env-provided key reaches the provider without options keys", async () => {
  let captured = "";
  const result = await searchWeb({ query: "asyncio", provider: "exa" }, {
    env: { EXA_API_KEY: "env-exa-key" },
    fetch: async (_url, init) => { captured = init.headers["x-api-key"]; return jsonResult(EXA_OK); },
  });
  assert.equal(result.ok, true);
  assert.equal(captured, "env-exa-key");
});

test("missing keys fail clearly with provider_unconfigured and no fetch", async () => {
  let calls = 0;
  const single = await searchWeb({ query: "asyncio", provider: "exa" }, {
    env: {},
    fetch: async () => { calls += 1; return jsonResult(EXA_OK); },
  });
  assert.equal(single.ok, false);
  assert.equal(single.error, "provider_unconfigured");
  assert.equal(single.attempts[0].error, "provider_unconfigured");
  assert.equal(single.attempts[0].kind, "unconfigured");
  assert.equal(calls, 0);

  const multi = await searchWebMulti("asyncio", 5, {
    engines: ["exa", "tavily"],
    env: {},
    fetch: async () => { calls += 1; return jsonResult(EXA_OK); },
  });
  assert.equal(multi.ok, false);
  assert.equal(multi.error, "provider_unconfigured");
  assert.deepEqual(multi.hits, []);
  assert.equal(multi.results.length, 2);
  assert.ok(multi.results.every((row) => !row.ok && row.error === "provider_unconfigured"));
  assert.equal(calls, 0);
  assert.deepEqual(normalizeSearchEngines(undefined), ["bing", "baidu", "ddg", "so360"]);
  assert.ok(normalizeSearchEngines(undefined).every((id) => !isPaidSearchEngineId(id)), "defaults stay keyless");
});

test("paid auth and rate-limit failures classify, cool down and skip later requests", async () => {
  assert.deepEqual(classifySearchError("search_http_401"), { cooldownMs: 600_000, retryable: false, kind: "auth" });
  assert.equal(classifySearchError("search_http_429").kind, "rate_limit");
  assert.equal(classifySearchError("search_timeout").kind, "timeout");
  assert.equal(classifySearchError("provider_unconfigured").kind, "unconfigured");

  let authCalls = 0;
  const authOptions = {
    env: {},
    keys: { exa: "bad-key" },
    fetch: async () => { authCalls += 1; return jsonResult({ error: "unauthorized" }, 401); },
  };
  const authFirst = await searchWeb({ query: "asyncio", provider: "exa" }, authOptions);
  assert.equal(authFirst.ok, false);
  assert.equal(authFirst.attempts[0].error, "search_http_401");
  assert.equal(authFirst.attempts[0].kind, "auth");
  assert.equal(authCalls, 1, "auth is not retried");
  const authSecond = await searchWeb({ query: "asyncio", provider: "exa" }, authOptions);
  assert.equal(authSecond.ok, false);
  assert.equal(authSecond.attempts[0].error, "cooldown");
  assert.equal(authCalls, 1, "cooled engine is not called again");

  resetSearchCooldowns();
  let rateCalls = 0;
  const rateOptions = {
    env: {},
    keys: { tavily: "rate-key" },
    fetch: async () => { rateCalls += 1; return jsonResult({ error: "slow down" }, 429); },
  };
  const rateFirst = await searchWeb({ query: "asyncio", provider: "tavily" }, rateOptions);
  assert.equal(rateFirst.attempts[0].error, "search_http_429");
  assert.equal(rateFirst.attempts[0].kind, "rate_limit");
  assert.equal(rateCalls, 1);
  const rateSecond = await searchWeb({ query: "asyncio", provider: "tavily" }, rateOptions);
  assert.equal(rateSecond.attempts[0].error, "cooldown");
  assert.equal(rateCalls, 1);
});

test("timeouts retry once without cooldown; 5xx retries once then succeeds", async () => {
  let timeoutCalls = 0;
  const timeoutOptions = {
    env: {},
    keys: { firecrawl: "timeout-key" },
    fetch: async () => {
      timeoutCalls += 1;
      const error = new Error("The operation was aborted due to timeout");
      error.name = "TimeoutError";
      throw error;
    },
  };
  const timedOut = await searchWeb({ query: "asyncio", provider: "firecrawl" }, timeoutOptions);
  assert.equal(timedOut.ok, false);
  assert.equal(timeoutCalls, 2, "transient timeout retries once");
  assert.equal(timedOut.attempts.length, 2);
  assert.ok(timedOut.attempts.every((row) => row.error === "search_timeout" && row.kind === "timeout"));
  await searchWeb({ query: "asyncio", provider: "firecrawl" }, timeoutOptions);
  assert.equal(timeoutCalls, 4, "timeout has zero cooldown so the next search runs");

  resetSearchCooldowns();
  let calls = 0;
  const flaky = await searchWeb({ query: "asyncio", provider: "parallel" }, {
    env: {},
    keys: { parallel: "parallel-key" },
    fetch: async () => {
      calls += 1;
      return calls === 1 ? jsonResult({ error: "busy" }, 503) : jsonResult(PARALLEL_OK);
    },
  });
  assert.equal(flaky.ok, true);
  assert.equal(flaky.provider, "parallel");
  assert.equal(calls, 2);
  assert.equal(flaky.attempts[0].error, "search_http_503");
  assert.equal(flaky.attempts[0].kind, "server");
  assert.equal(flaky.attempts[1].ok, true);
});

test("multi search caps concurrency at three and bounds engine requests", async () => {
  let active = 0;
  let maxActive = 0;
  const calls = [];
  const engines = ["bing", "baidu", "ddg", "so360", "searxng", "exa"];
  const fetchMock = async (url) => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    calls.push(url);
    await new Promise((resolve) => setTimeout(resolve, 20));
    active -= 1;
    if (url.includes("bing.com")) return BING_RSS;
    if (url.includes("baidu.com")) return BAIDU_HTML;
    if (url.includes("duckduckgo.com")) return DDG_HTML;
    if (url.includes("so.com")) return SO360_HTML;
    if (url.includes("searx.test")) return SEARX_JSON;
    if (url.includes("api.exa.ai")) return jsonResult(EXA_OK);
    throw new Error("unexpected_url " + url);
  };
  const result = await searchWebMulti("asyncio", 10, {
    engines,
    searxUrl: "https://searx.test",
    keys: { exa: "exa-key" },
    env: {},
    concurrency: 10,
    fetch: fetchMock,
  });
  assert.equal(result.ok, true);
  assert.equal(result.results.length, 6);
  assert.ok(result.results.every((row) => row.ok), "every engine answered");
  assert.equal(calls.length, 6, "one request per engine, no hidden fanout");
  assert.equal(maxActive, 3, "concurrency is capped at three even when asked for ten");
  assert.ok(result.hits.length <= 10);
  assert.equal(result.hits.length, 6);
});

test("mergeSearchHits dedupes normalized URLs, keeps source engines and interleaves fairly", () => {
  const groups = [
    { engine: "bing", hits: [
      { title: "A bing", url: "https://example.com/a?utm_source=bing#frag", snippet: "asyncio A" },
      { title: "B bing", url: "https://example.com/b", snippet: "asyncio B" },
    ] },
    { engine: "baidu", hits: [
      { title: "A baidu", url: "https://Example.com/a/", snippet: "asyncio A duplicate" },
      { title: "C baidu", url: "https://example.com/c?b=2&a=1", snippet: "asyncio C" },
    ] },
  ];
  const merged = mergeSearchHits(groups, 10);
  assert.deepEqual(merged.map((hit) => hit.url), [
    "https://example.com/a?utm_source=bing#frag",
    "https://example.com/c?b=2&a=1",
    "https://example.com/b",
  ]);
  assert.deepEqual(merged[0].engines, ["bing", "baidu"]);
  assert.deepEqual(merged[1].engines, ["baidu"]);
  assert.deepEqual(merged[2].engines, ["bing"]);
  assert.equal(normalizeSearchUrl("https://EXAMPLE.com:443/x/?utm_campaign=1&b=2&a=1#top"), normalizeSearchUrl("https://example.com/x?a=1&b=2"));

  const many = [
    { engine: "bing", hits: Array.from({ length: 30 }, (_value, index) => ({ title: "b" + index, url: "https://b.test/" + index, snippet: "" })) },
    { engine: "baidu", hits: Array.from({ length: 30 }, (_value, index) => ({ title: "d" + index, url: "https://d.test/" + index, snippet: "" })) },
  ];
  assert.equal(mergeSearchHits(many, 100).length, 20, "merged hits never exceed 20");
});

test("multi search merges duplicate URLs across engines into one hit", async () => {
  const bingDup = '<rss><channel><item><title>asyncio shared</title><link>https://example.com/shared-asyncio?utm_source=bing</link><description>Python asyncio</description></item></channel></rss>';
  const baiduDup = '<div class="result c-container" mu="https://example.com/shared-asyncio/?utm_source=baidu"><h3><a href="#">asyncio shared</a></h3><div class="c-abstract">Python asyncio</div></div>';
  const result = await searchWebMulti("asyncio", 5, {
    engines: ["bing", "baidu"],
    env: {},
    fetch: async (url) => (url.includes("bing.com") ? bingDup : baiduDup),
  });
  assert.equal(result.ok, true);
  assert.equal(result.hits.length, 1);
  assert.deepEqual(result.hits[0].engines, ["bing", "baidu"]);
  assert.equal(result.hits[0].title, "asyncio shared");
});

test("multi search reports partial failures per engine and still returns healthy hits", async () => {
  const calls = [];
  const result = await searchWebMulti("asyncio", 8, {
    engines: ["bing", "baidu", "exa", "tavily"],
    keys: { exa: "bad-key" },
    env: {},
    fetch: async (url) => {
      calls.push(url);
      if (url.includes("bing.com")) return BING_RSS;
      if (url.includes("baidu.com")) return jsonResult({ error: "down" }, 500);
      if (url.includes("api.exa.ai")) return jsonResult({ error: "unauthorized" }, 401);
      throw new Error("unexpected_url " + url);
    },
  });
  assert.equal(result.ok, true);
  assert.equal(result.hits.length, 1);
  assert.deepEqual(result.hits[0].engines, ["bing"]);
  const byEngine = Object.fromEntries(result.results.map((row) => [row.engine, row]));
  assert.equal(byEngine.bing.ok, true);
  assert.equal(byEngine.bing.hits, 1);
  assert.equal(byEngine.baidu.ok, false);
  assert.equal(byEngine.baidu.error, "search_http_500");
  assert.equal(byEngine.baidu.attempts.length, 2, "5xx retried once");
  assert.equal(byEngine.exa.ok, false);
  assert.equal(byEngine.exa.error, "search_http_401");
  assert.equal(byEngine.exa.attempts[0].kind, "auth");
  assert.equal(byEngine.tavily.ok, false);
  assert.equal(byEngine.tavily.error, "provider_unconfigured");
  assert.equal(calls.filter((url) => url.includes("baidu.com")).length, 2);
  assert.equal(calls.filter((url) => url.includes("api.exa.ai")).length, 1);
  assert.ok(result.note.includes("Partial"));
  assert.ok(result.attempts.some((row) => row.engine === "tavily" && row.error === "provider_unconfigured"));
});

test("testSearchEngines supports paid engines with injected fetch and keys", async () => {
  const tested = await testSearchEngines(
    { engines: ["exa", "tavily"], query: "asyncio", keys: { exa: "exa-key" }, env: {} },
    undefined,
    { fetch: async (url) => (url.includes("api.exa.ai") ? jsonResult(EXA_OK) : jsonResult(TAVILY_OK)) },
  );
  assert.equal(tested.ok, true);
  assert.equal(tested.results[0].ok, true);
  assert.equal(tested.results[0].hits, 1);
  assert.equal(tested.results[1].ok, false);
  assert.equal(tested.results[1].error, "provider_unconfigured");
});
