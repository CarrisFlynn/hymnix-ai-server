/** Real Electron check: test and load provider models before saving, with a local fake /v1/models endpoint. */
import { _electron as electron } from "@playwright/test";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const cwd = resolve(process.cwd());
const server = createServer((req, res) => {
  if (req.method === "GET" && req.url && req.url.startsWith("/v1/models")) {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ object: "list", data: [{ id: "probe-alpha", object: "model" }, { id: "probe-beta", object: "model" }] }));
    return;
  }
  res.writeHead(404, { "content-type": "application/json" });
  res.end(JSON.stringify({ error: { message: "not found" } }));
});
await new Promise((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
const address = server.address();
const port = typeof address === "object" && address ? address.port : 0;
const profile = mkdtempSync(resolve(tmpdir(), "hx-provider-onboard-"));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
const problems = [];
let observed = {};
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(document.querySelector(".side")), null, { timeout: 90000 });
  await win.evaluate(() => {
    localStorage.setItem("hymnix.welcome", "1");
    localStorage.setItem("hymnix.whatsNew", "99.99.99");
    localStorage.setItem("hymnix.lang", "zh");
    localStorage.setItem("hymnix.surface", "orbit");
  });
  await win.reload();
  await win.waitForFunction(() => Boolean(document.querySelector(".side-nav .side-row")), null, { timeout: 90000 });
  await win.locator(".side-nav .side-row").first().click();
  await win.waitForFunction(() => Boolean(document.querySelector(".page.models-page .section-tabs")), null, { timeout: 30000 });
  await win.locator(".section-tabs button").nth(1).click();
  await win.waitForTimeout(250);
  await win.locator(".models-section button.btn.primary").first().click();
  await win.waitForFunction(() => Boolean(document.querySelector(".provider-form")), null, { timeout: 15000 });
  const url = "http://127.0.0.1:" + port + "/v1";
  await win.evaluate((baseUrl) => {
    const rows = [...document.querySelectorAll(".provider-form .setting-row")];
    const input = rows[1]?.querySelector("input");
    if (!input) throw new Error("Base URL input missing");
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, baseUrl);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, url);
  await win.locator(".provider-connect-row .controls button").nth(1).click();
  await win.waitForFunction(() => {
    const status = document.querySelector(".provider-probe-result.ok")?.textContent || "";
    const chips = [...document.querySelectorAll(".provider-form .chip")].map((el) => el.textContent || "").join(" ");
    return status.includes("2") && chips.includes("probe-alpha") && chips.includes("probe-beta");
  }, null, { timeout: 20000 });
  observed = await win.evaluate(() => ({
    status: document.querySelector(".provider-probe-result.ok")?.textContent?.trim() || "",
    chips: [...document.querySelectorAll(".provider-form .chip")].map((el) => el.textContent?.replace("×", "").trim()),
    saveDisabled: (document.querySelector(".provider-form-actions .btn.primary"))?.disabled,
    fetchDisabledAfter: (document.querySelector(".provider-connect-row .controls button:nth-child(2)"))?.disabled,
  }));
  if (!String(observed.status).includes("2")) problems.push("fetch-models did not report 2 models");
  if (!observed.chips?.includes("probe-alpha") || !observed.chips?.includes("probe-beta")) problems.push("fetched models were not added to the form");
  if (observed.saveDisabled) problems.push("save provider button remained disabled after a successful fetch");
  await win.locator(".provider-connect-row .controls button").first().click();
  await win.waitForFunction(() => { const status = document.querySelector(".provider-probe-result.ok")?.textContent || ""; return status.includes("ms"); }, null, { timeout: 20000 });
  observed.testStatus = await win.locator(".provider-probe-result.ok").textContent();
  if (!String(observed.testStatus).includes("ms")) problems.push("test connection did not report latency");
  console.log((problems.length === 0 ? "PASS" : "FAIL") + ": provider onboarding before save " + JSON.stringify(observed));
  if (problems.length) { console.log("PROVIDER_ONBOARD_PROBLEMS " + JSON.stringify(problems)); process.exitCode = 1; }
} finally {
  try { await app.close(); } catch { /* already gone */ }
  await new Promise((resolveClose) => server.close(resolveClose));
  rmSync(profile, { recursive: true, force: true });
}
