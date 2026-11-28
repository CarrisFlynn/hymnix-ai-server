import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { rmSync } from "node:fs";
import { createServer } from "node:http";

// Behaviour probe for model-aware context folding: a stub Ollama answers
// /api/show with two different windows, and the same sized conversation must be
// left alone under the wide one and folded under the narrow one.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-context-window" + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
const SESSION_KEY = "hymnix.chat.sessions.v2";
const WINDOWS = { "ctx-big": 32768, "ctx-small": 8192 };
const asked = [];

const stub = createServer((request, response) => {
  const send = (body, status = 200) => { response.writeHead(status, { "Content-Type": "application/json" }); response.end(JSON.stringify(body)); };
  if (request.url === "/api/tags") return send({ models: [] });
  if (request.url === "/api/version") return send({ version: "0.0.0-stub" });
  if (request.url === "/api/show") {
    let body = "";
    request.on("data", (chunk) => { body += chunk; });
    request.on("end", () => {
      let model = "";
      try { model = JSON.parse(body).model || ""; } catch { /* malformed */ }
      asked.push(model);
      const length = WINDOWS[model];
      if (!length) return send({ error: "model not found" }, 404);
      return send({ model_info: { "stub.context_length": length } });
    });
    return;
  }
  return send({ ok: true });
});
await new Promise((done) => stub.listen(0, "127.0.0.1", done));
const stubPort = stub.address().port;

try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* still held */ }
const env = { ...process.env, OLLAMA_HOST: "127.0.0.1:" + stubPort };
delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
const win = await app.firstWindow();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
await win.evaluate(() => { localStorage.setItem("hymnix.welcome", "1"); localStorage.setItem("hymnix.whatsNew", "9.9.9"); localStorage.setItem("hymnix.lang", "en"); });

// Ten user/assistant pairs of 600 CJK glyphs: about 12k tokens — over the 8k default
// and over the narrow window's budget, under the wide window's budget.
const seeded = await win.evaluate(({ key }) => {
  const now = new Date(1_700_000_000_000).toISOString();
  const make = (id, name, model, marker) => {
    const messages = [];
    for (let index = 0; index < 10; index += 1) {
      messages.push({ role: "user", content: marker + " 请求" + index + "：" + "夜".repeat(600), at: now });
      messages.push({ role: "assistant", content: "回答" + index + "：" + "夜".repeat(600), at: now });
    }
    return { id, name, createdAt: now, updatedAt: now, count: messages.length, model, draft: "", pinned: false, messages };
  };
  localStorage.setItem(key, JSON.stringify([make("ctx-big-session", "Wide window", "ctx-big", "宽"), make("ctx-small-session", "Narrow window", "ctx-small", "窄")]));
  return JSON.parse(localStorage.getItem(key)).map((row) => row.id);
}, { key: SESSION_KEY });
await win.reload();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
await win.evaluate(() => window.__hymnixDev.dismissOverlays());
await win.waitForTimeout(4000);

const survived = await win.evaluate((key) => (JSON.parse(localStorage.getItem(key) || "[]") || []).map((row) => ({ id: row.id, model: row.model, count: row.messages.length })), SESSION_KEY);
console.log("SESSIONS " + JSON.stringify({ seeded, survived }));

async function snapshot() {
  await win.evaluate(() => window.__hymnixDev.setChatTab("chat"));
  await win.waitForTimeout(300);
  const chat = await win.evaluate(() => {
    const bubbles = [...document.querySelectorAll(".bubble")];
    return {
      bubbles: bubbles.length,
      folded: document.querySelectorAll(".bubble.folded").length,
      first: (bubbles[0]?.innerText || "").replace(/\s+/g, " ").slice(0, 60),
      cardIsFirst: Boolean(bubbles[0]?.classList.contains("folded")),
    };
  });
  await win.evaluate(() => window.__hymnixDev.setChatTab("context"));
  await win.waitForTimeout(300);
  const budget = await win.evaluate(() => {
    const row = [...document.querySelectorAll(".panel-row")].find((item) => (item.querySelector("span")?.textContent || "").trim() === "Context budget");
    return row ? (row.querySelector("strong")?.textContent || "").trim() : "";
  });
  return { ...chat, budget };
}

// The context lookup is one local request; give it a beat, then read.
let wide = await snapshot();
for (let attempt = 0; attempt < 10 && wide.budget === "~8000"; attempt += 1) {
  await win.waitForTimeout(500);
  wide = await snapshot();
}
console.log("WIDE " + JSON.stringify(wide));

await win.evaluate(() => window.__hymnixDev.setChatTab("chat"));
await win.waitForTimeout(200);
await win.evaluate(() => { const row = [...document.querySelectorAll(".side-session")].find((el) => (el.textContent || "").includes("Narrow window")); row?.click(); });
await win.waitForTimeout(1500);
let narrow = await snapshot();
for (let attempt = 0; attempt < 10 && narrow.budget === "~8000"; attempt += 1) {
  await win.waitForTimeout(500);
  narrow = await snapshot();
}
console.log("NARROW " + JSON.stringify(narrow));
console.log("ASKED " + JSON.stringify(asked));

await win.screenshot({ path: resolve(process.env.TEMP || cwd, "hymnix-context-window.png") });
await app.close();
stub.close();
