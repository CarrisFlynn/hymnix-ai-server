/** Image/video generation probe: Settings config + IPC + UI preview against a local mock provider. */
import { _electron as electron } from "@playwright/test";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, writeFileSync, unlinkSync, readdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const TINY_PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=";
const requests = [];
let lastEditBody = "";
let lastVideoBody = "";
const mock = createServer((req, res) => {
  let raw = "";
  req.on("data", (chunk) => { raw += chunk; });
  req.on("end", () => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    requests.push(req.method + " " + url.pathname);
    const send = (status, body) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
    if (req.method === "POST" && url.pathname === "/v1/images/edits") { lastEditBody = raw; return send(200, { created: 1, data: [{ b64_json: TINY_PNG }] }); }
    if (req.method === "POST" && url.pathname === "/v1/images/generations") return send(200, { created: 1, data: [{ b64_json: TINY_PNG }] });
    if (req.method === "POST" && url.pathname === "/v1/videos/generations") { lastVideoBody = raw; return send(200, { id: "job-1", status: "queued" }); }
    if (req.method === "GET" && url.pathname === "/v1/videos/generations/job-1") return send(200, { id: "job-1", status: "succeeded", video_url: "http://127.0.0.1:" + mock.address().port + "/video.mp4" });
    send(404, { error: { message: "not found" } });
  });
});
await new Promise((done) => mock.listen(0, "127.0.0.1", done));
const base = "http://127.0.0.1:" + mock.address().port;
const profile = mkdtempSync(resolve(tmpdir(), "hx-media-gen-probe-"));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd: resolve(process.cwd()), env });
const problems = [];
const genDir = resolve(process.cwd(), ".orbit", "generated");
const genBefore = new Set(existsSync(genDir) ? readdirSync(genDir) : []);
const savedByProbe = [];
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 90000 });
  await win.evaluate(() => { localStorage.setItem("hymnix.welcome", "1"); localStorage.setItem("hymnix.whatsNew", "99.99.99"); localStorage.setItem("hymnix.lang", "zh"); localStorage.setItem("hymnix.surface", "orbit"); });
  await win.reload(); await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 90000 }); await win.waitForTimeout(300);
  await win.locator(".side button.side-row").last().click(); await win.waitForTimeout(250);
  await win.locator(".settings-nav button").filter({ hasText: /^图像与视频$/ }).click(); await win.waitForTimeout(300);
  const settingsSearch = win.locator('input[aria-label="搜索设置"]');
  if ((await settingsSearch.count()) !== 1) problems.push("settings search input missing");
  else {
    await settingsSearch.fill("图像"); await win.waitForTimeout(180);
    const filteredCount = await win.locator(".settings-nav button").count();
    if (filteredCount !== 1) problems.push("settings search filtered button count=" + filteredCount);
    await settingsSearch.fill(""); await win.waitForTimeout(120);
  }
  const inputs = win.locator('input[aria-label="接口地址"]');
  if ((await inputs.count()) !== 2) problems.push("expected 2 base URL inputs, got " + await inputs.count());
  const imageProtocolOptions = await win.locator('select[aria-label="图片协议"] option').count();
  if (imageProtocolOptions < 5) problems.push("image protocol options=" + imageProtocolOptions);
  const videoProtocolOptions = await win.locator('select[aria-label="视频协议"] option').count();
  if (videoProtocolOptions < 4) problems.push("video protocol options=" + videoProtocolOptions);
  await inputs.nth(0).fill(base + "/v1"); await inputs.nth(0).press("Tab");
  await win.locator('input[aria-label="接口地址"]').nth(1).fill(base + "/v1"); await win.locator('input[aria-label="接口地址"]').nth(1).press("Tab");
  await win.locator('input[aria-label="API 密钥"]').nth(0).fill("image-key"); await win.locator('input[aria-label="API 密钥"]').nth(0).press("Tab");
  await win.locator('input[aria-label="API 密钥"]').nth(1).fill("video-key"); await win.locator('input[aria-label="API 密钥"]').nth(1).press("Tab");
  const models = win.locator('input[aria-label="模型"]');
  await models.nth(0).fill("mock-image"); await models.nth(0).press("Tab");
  await models.nth(1).fill("mock-video"); await models.nth(1).press("Tab");
  await win.waitForTimeout(350);
  await win.locator('input[aria-label="图片提示词"]').fill("a small cat");
  await win.locator("button").filter({ hasText: /^生成图片$/ }).click();
  await win.waitForSelector(".gen-gallery img", { timeout: 15000 }).catch(() => problems.push("image preview did not appear"));
  const imgSrc = await win.locator(".gen-gallery img").first().getAttribute("src").catch(() => "");
  if (!imgSrc || !imgSrc.startsWith("data:image/")) problems.push("image src is not a data URL: " + String(imgSrc).slice(0, 40));
  const imageOpen = win.locator(".gen-gallery .gen-image-open").first();
  if (!(await imageOpen.count())) problems.push("saved generated image has no open button");
  else { const title = await imageOpen.getAttribute("title").catch(() => ""); if (!String(title).includes(".orbit")) problems.push("generated image open title=" + title); }
  await win.waitForTimeout(250);
  const added = existsSync(genDir) ? readdirSync(genDir).filter((name) => !genBefore.has(name) && /^image-.*\.(png|jpg|webp)$/i.test(name)) : [];
  if (!added.length) problems.push("settings-generated image was not saved under .orbit/generated");
  for (const name of added) savedByProbe.push(resolve(genDir, name));
  const refPath = resolve(tmpdir(), "hx-media-ref-" + Date.now() + ".png");
  writeFileSync(refPath, Buffer.from(TINY_PNG, "base64"));
  try {
    await win.locator('input[type="file"][aria-label="参考图"]').setInputFiles(refPath);
    await win.waitForTimeout(300);
    if (!(await win.locator(".gen-ref-thumb").count()) || !(await win.locator(".gen-ref-thumb").first().isVisible())) problems.push("reference thumbnail missing");
    await win.locator('input[aria-label="图片提示词"]').fill("a cat in the snow");
    await win.locator("button").filter({ hasText: /^生成图片$/ }).click();
    for (let i = 0; i < 40 && !requests.includes("POST /v1/images/edits"); i += 1) await win.waitForTimeout(150);
    if (!requests.includes("POST /v1/images/edits")) problems.push("edit endpoint not called: " + requests.join(","));
    if (!lastEditBody.includes('name="image"') || !lastEditBody.includes("filename=")) problems.push("edit multipart missing image file");
    if (!lastEditBody.includes("a cat in the snow")) problems.push("edit multipart missing prompt");
    await win.locator(".gen-ref-item button").first().click();
    await win.waitForTimeout(120);
    const refPath2 = resolve(tmpdir(), "hx-media-ref2-" + Date.now() + ".png");
    writeFileSync(refPath2, Buffer.from(TINY_PNG, "base64"));
    try {
      await win.locator('input[type="file"][aria-label="参考图"]').setInputFiles([refPath, refPath2]);
      await win.waitForTimeout(350);
      const thumbs = await win.locator(".gen-ref-thumb").count();
      if (thumbs !== 2) problems.push("multi reference thumbnails=" + thumbs);
      await win.locator('input[aria-label="图片提示词"]').fill("two cats");
      await win.locator("button").filter({ hasText: /^生成图片$/ }).click();
      for (let i = 0; i < 40 && !lastEditBody.includes('name="image[]"'); i += 1) await win.waitForTimeout(150);
      if (!lastEditBody.includes('name="image[]"')) problems.push("multi edit multipart missing image[] field");
      const imageFieldCount = (lastEditBody.match(/name="image\[\]"/g) || []).length;
      if (imageFieldCount !== 2) problems.push("multi edit image[] count=" + imageFieldCount);
      if (!lastEditBody.includes("two cats")) problems.push("multi edit missing prompt");
    } finally { try { unlinkSync(refPath2); } catch {} }
  } finally { try { unlinkSync(refPath); } catch {} }
  const firstFramePath = resolve(tmpdir(), "hx-video-first-" + Date.now() + ".png");
  const lastFramePath = resolve(tmpdir(), "hx-video-last-" + Date.now() + ".png");
  writeFileSync(firstFramePath, Buffer.from(TINY_PNG, "base64"));
  writeFileSync(lastFramePath, Buffer.from(TINY_PNG, "base64"));
  try {
    await win.locator('input[type="file"][aria-label="首帧"]').setInputFiles(firstFramePath);
    await win.locator('input[type="file"][aria-label="尾帧"]').setInputFiles(lastFramePath);
    await win.waitForTimeout(250);
  } finally { try { unlinkSync(firstFramePath); unlinkSync(lastFramePath); } catch {} }
  await win.locator('input[aria-label="视频提示词"]').fill("a running horse");
  await win.locator('input[aria-label="时长（秒）"]').fill("4");
  await win.locator("button").filter({ hasText: /^生成视频$/ }).click();
  await win.waitForSelector(".gen-video video", { timeout: 20000 }).catch(() => problems.push("video preview did not appear"));
  const videoSrc = await win.locator(".gen-video video").first().getAttribute("src").catch(() => "");
  if (!videoSrc || !videoSrc.includes("/video.mp4")) problems.push("video src wrong: " + String(videoSrc));
  if (!lastVideoBody.includes('name="first_frame"') || !lastVideoBody.includes('name="last_frame"')) problems.push("video multipart missing first/last frame file fields");
  if (!lastVideoBody.includes("a running horse")) problems.push("video multipart missing prompt");
  if (!requests.includes("POST /v1/images/generations") || !requests.includes("POST /v1/videos/generations") || !requests.includes("GET /v1/videos/generations/job-1")) problems.push("expected generation endpoints not called: " + requests.join(","));
  await win.screenshot({ path: resolve(process.cwd(), "..", "docs", "redesign-1.7.0", "zh-pages", "25-图像视频生成.png") });
} finally { try { await app.close(); } catch {} await new Promise((done) => mock.close(done)); rmSync(profile, { recursive: true, force: true }); for (const file of savedByProbe) { try { unlinkSync(file); } catch {} } }
if (problems.length) { console.log("FAIL: media generation probe (" + problems.length + ")"); for (const p of problems) console.log("  " + p); process.exitCode = 1; }
else console.log("PASS: image/video settings persist and generation returns a preview through main IPC");
