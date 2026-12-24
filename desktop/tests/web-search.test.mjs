import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { dedupe, isRelevant, normalizeSearchEngines, normalizeSearxUrl, parseBaidu, parseBingRss, parseDuckDuckGo, parseSearxng, parseSo360, queryTokens, resetSearchCooldowns, searchWeb, testSearchEngines, textOf } from "../src/main/web-search.ts";

beforeEach(() => resetSearchCooldowns());

/** Markup copied from the shapes the live endpoints actually serve. */
const BING_RSS = [
  '<?xml version="1.0"?><rss><channel>',
  "<item><title>Python asyncio 模块 - 菜鸟教程</title>",
  "<link>https://www.runoob.com/python3/python-asyncio.html</link>",
  "<description>asyncio 是 Python 标准库中的一个模块 &amp; 更多</description></item>",
  "<item><title>asyncio — Asynchronous I/O</title>",
  "<link>https://docs.python.org/3/library/asyncio.html</link>",
  "<description>asyncio is a library to write concurrent code</description></item>",
  "<item><title>No link</title></item>",
  "</channel></rss>",
].join("");

const BAIDU = [
  '<div class="result c-container xpath-log new-pmd" mu="https://docs.python.org/zh-cn/3/library/asyncio.html" id="3">',
  '<h3 class="t"><a href="http://www.baidu.com/link?url=abc">asyncio 文档</a></h3>',
  '<div class="c-abstract">异步 I/O 标准库</div></div>',
  '<div class="result c-container" mu="https://example.com/zh2">',
  '<h3 class="t"><a href="#">另一个 asyncio 页面</a></h3>',
  '<span class="content-right_8Zs40">另一段摘要</span></div>',
].join("");

test("parseBingRss reads items and decodes entities", () => {
  const hits = parseBingRss(BING_RSS);
  assert.equal(hits.length, 2, "an item without a link is dropped");
  assert.equal(hits[0].title, "Python asyncio 模块 - 菜鸟教程");
  assert.equal(hits[0].url, "https://www.runoob.com/python3/python-asyncio.html");
  assert.ok(hits[0].snippet.includes("asyncio 是 Python"));
  assert.ok(hits[0].snippet.includes("&"), "&amp; is decoded");
});

test("parseBaidu reads the real URL from mu=, not the redirect", () => {
  const hits = parseBaidu(BAIDU);
  assert.equal(hits.length, 2);
  assert.equal(hits[0].url, "https://docs.python.org/zh-cn/3/library/asyncio.html");
  assert.equal(hits[0].title, "asyncio 文档");
  assert.equal(hits[0].snippet, "异步 I/O 标准库");
  assert.equal(hits[1].snippet, "另一段摘要");
});

test("textOf strips tags and decodes named and numeric entities", () => {
  assert.equal(textOf("<b>a</b> &amp; <i>b</i>"), "a & b");
  assert.equal(textOf("x&#39;y&#x27;z"), "x'y'z");
  assert.equal(textOf("<script>bad()</script>ok"), "ok");
});

test("dedupe collapses one page reached by two URLs", () => {
  const hits = [
    { title: "a", url: "https://example.com/x?utm=1", snippet: "" },
    { title: "b", url: "https://example.com/x", snippet: "" },
    { title: "c", url: "https://example.com/y", snippet: "" },
  ];
  assert.deepEqual(dedupe(hits, 10).map((hit) => hit.title), ["a", "c"]);
  assert.equal(dedupe(hits, 1).length, 1);
});

test("the relevance gate refuses a fallback page of unrelated links", () => {
  const unrelated = [{ title: "微博", url: "https://weibo.com/login.php", snippet: "" }];
  assert.equal(isRelevant(unrelated, "hymnix orbit electron"), false);
  assert.equal(isRelevant([{ title: "Hymnix Orbit 下载", url: "https://x.test/a", snippet: "" }], "hymnix orbit electron"), true);
  assert.deepEqual(queryTokens("python asyncio"), ["python", "asyncio"]);
  assert.ok(queryTokens("深度求索 模型").includes("深度求索"));
});

test("searchWeb reports no_relevant_results instead of serving junk", async () => {
  const junk = BING_RSS.replace(/Python asyncio|asyncio/g, "unrelated");
  const result = await searchWeb({ query: "hymnix orbit electron" }, async (url) => (url.includes("bing") ? junk : junk));
  assert.equal(result.ok, false);
  assert.equal(result.error, "no_relevant_results");
  assert.deepEqual(result.hits, []);
});

test("searchWeb falls back to Baidu when Bing answers with nothing", async () => {
  const seen = [];
  const result = await searchWeb({ query: "asyncio" }, async (url) => {
    seen.push(url);
    return url.includes("bing.com") ? "<rss><channel></channel></rss>" : BAIDU;
  });
  assert.equal(result.ok, true);
  assert.equal(result.provider, "baidu");
  assert.equal(seen.length, 2);
  assert.ok(result.hits.length > 0);
});

test("searchWeb reports failure when every provider errors", async () => {
  const failed = await searchWeb({ query: "x" }, async () => { throw new Error("search_http_403"); });
  assert.equal(failed.ok, false);
  assert.equal(failed.error, "search_unavailable");
  assert.deepEqual(failed.hits, []);
});

test("searchWeb refuses an empty query, clamps the count, honours a provider", async () => {
  assert.equal((await searchWeb({ query: "  " }, async () => BING_RSS)).error, "query_required");
  const one = await searchWeb({ query: "asyncio", count: 1 }, async () => BING_RSS);
  assert.equal(one.hits.length, 1);
  const seen = [];
  const forced = await searchWeb({ query: "asyncio", provider: "baidu" }, async (url) => { seen.push(url); return BAIDU; });
  assert.equal(forced.provider, "baidu");
  assert.equal(seen.length, 1);
  assert.ok(seen[0].includes("baidu.com"));
});

const DDG_HTML = [
  '<div class="result results_links results_links_deep web-result">',
  '<a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fasyncio&amp;rut=abc">asyncio guide</a>',
  '<a class="result__snippet" href="#">Python asyncio tutorial</a>',
  '</div>',
].join("");
const DDG_LITE = [
  "<a rel='nofollow' href='//duckduckgo.com/l/?uddg=https%3A%2F%2Fdocs.python.org%2F3%2Flibrary%2Fasyncio.html' class='result-link'>asyncio docs</a>",
  "<td class='result-snippet'>Asynchronous I/O</td>",
].join("");
const SO360 = [
  '<li class="res-list"><h3 class="res-title"><a href="https://www.so.com/link?m=abc" data-mdurl="https://example.com/asyncio-360">asyncio 360 guide</a></h3>',
  '<p class="res-desc">Python asyncio on 360</p></li>',
].join("");

test("DuckDuckGo HTML and Lite results decode the real target URL", () => {
  const html = parseDuckDuckGo(DDG_HTML);
  assert.equal(html.length, 1);
  assert.equal(html[0].url, "https://example.com/asyncio");
  assert.equal(html[0].title, "asyncio guide");
  assert.ok(html[0].snippet.includes("Python asyncio"));
  const lite = parseDuckDuckGo(DDG_LITE);
  assert.equal(lite.length, 1);
  assert.equal(lite[0].url, "https://docs.python.org/3/library/asyncio.html");
  assert.equal(lite[0].title, "asyncio docs");
});

test("360 and SearXNG parsers keep only real result rows", () => {
  const so = parseSo360(SO360);
  assert.equal(so.length, 1);
  assert.equal(so[0].url, "https://example.com/asyncio-360");
  assert.equal(so[0].title, "asyncio 360 guide");
  const sx = parseSearxng(JSON.stringify({ results: [
    { title: "asyncio docs", url: "https://example.com/sx", content: "Python asyncio" },
    { title: "no url", url: "", content: "skip" },
  ] }));
  assert.deepEqual(sx.map((hit) => hit.url), ["https://example.com/sx"]);
  assert.deepEqual(parseSearxng("<html>not json</html>"), []);
});

test("engine order falls back with note, retries 5xx once, and bypasses retries for explicit engines", async () => {
  const calls = [];
  const result = await searchWeb({ query: "asyncio" }, { engines: ["bing", "baidu", "searxng"], searxUrl: "https://searx.test/" }, async (url) => {
    calls.push(url);
    if (url.includes("bing.com")) return "<rss><channel></channel></rss>";
    if (url.includes("baidu.com")) throw new Error("search_http_500");
    return JSON.stringify({ results: [{ title: "asyncio guide", url: "https://example.com/asyncio", content: "Python asyncio" }] });
  });
  assert.equal(result.ok, true);
  assert.equal(result.provider, "searxng");
  assert.ok(result.note.includes("using searxng"));
  assert.equal(calls.filter((url) => url.includes("baidu.com")).length, 2, "5xx retries once");
  assert.equal(calls.filter((url) => url.includes("searx.test")).length, 1);
  assert.equal(result.attempts.filter((row) => row.engine === "bing").length, 1);
  const forcedSeen = [];
  const forced = await searchWeb({ query: "asyncio", provider: "ddg" }, { engines: ["bing"] }, async (url) => { forcedSeen.push(url); return DDG_HTML; });
  assert.equal(forced.provider, "ddg");
  assert.equal(forcedSeen.length, 1);
  assert.ok(forcedSeen[0].includes("html.duckduckgo.com"));
});

test("auth failures cool an engine down for later searches", async () => {
  let bingCalls = 0;
  const opts = { engines: ["bing", "searxng"], searxUrl: "https://searx.test" };
  const fetchImpl = async (url) => {
    if (url.includes("bing.com")) { bingCalls += 1; throw new Error("search_http_401"); }
    return JSON.stringify({ results: [{ title: "asyncio docs", url: "https://example.com/asyncio", content: "asyncio" }] });
  };
  const first = await searchWeb({ query: "asyncio" }, opts, fetchImpl);
  assert.equal(first.provider, "searxng");
  assert.equal(bingCalls, 1);
  const second = await searchWeb({ query: "asyncio" }, opts, fetchImpl);
  assert.equal(second.ok, true);
  assert.equal(bingCalls, 1, "cooled engine is skipped");
  assert.ok(second.attempts.some((row) => row.engine === "bing" && row.error === "cooldown"));
});

test("engine settings normalize, reject empty lists, and test engines directly", async () => {
  assert.deepEqual(normalizeSearchEngines(undefined), ["bing", "baidu", "ddg", "so360"]);
  assert.deepEqual(normalizeSearchEngines(["ddg", "nope", "ddg"]), ["ddg"]);
  assert.deepEqual(normalizeSearchEngines([]), []);
  assert.equal(normalizeSearxUrl(" https://searx.example/ "), "https://searx.example");
  assert.equal(normalizeSearxUrl("file:///tmp/searx"), "");
  const empty = await searchWeb({ query: "asyncio" }, { engines: [] }, async () => BING_RSS);
  assert.equal(empty.error, "no_search_engine_enabled");
  const tested = await testSearchEngines({ engines: ["bing", "searxng"], query: "asyncio", searxUrl: "https://searx.test" }, async (url) => {
    if (url.includes("bing.com")) throw new Error("search_http_401");
    return JSON.stringify({ results: [{ title: "asyncio docs", url: "https://example.com/asyncio", content: "asyncio" }] });
  });
  assert.equal(tested.ok, true);
  assert.equal(tested.results.length, 2);
  assert.equal(tested.results[0].ok, false);
  assert.equal(tested.results[0].error, "search_http_401");
  assert.equal(tested.results[1].ok, true);
  assert.equal(tested.results[1].hits, 1);
});
