import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
const profile = mkdtempSync(resolve(tmpdir(), 'hx-dnd3-'));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd: process.cwd(), env });
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
  for (let i = 0; i < 60; i += 1) { const b = await win.evaluate(() => window.hymnix.bootstrap()); if (b.ready) break; await win.waitForTimeout(400); }
  const info = await win.evaluate(() => {
    const seen = [];
    window.addEventListener("dragenter", (e) => seen.push({ kinds: Array.from(e.dataTransfer?.types || []), files: e.dataTransfer?.files?.length ?? -1 }));
    const dt = new DataTransfer();
    dt.items.add(new File(["x"], "notes.md", { type: "text/markdown" }));
    seen.push({ constructed: Array.from(dt.types), files: dt.files.length });
    window.dispatchEvent(new DragEvent("dragenter", { dataTransfer: dt, bubbles: true }));
    return seen;
  });
  console.log(JSON.stringify(info));
} finally {
  await app.close();
  rmSync(profile, { recursive: true, force: true });
}