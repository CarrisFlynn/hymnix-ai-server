import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { once } from "node:events";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { GatewayLifecycle } from "../src/main/gateway-lifecycle.ts";

const shipped = readFileSync(join(process.cwd(), "..", "VERSION"), "utf8").trim();
const fixturePath = fileURLToPath(new URL("./fixtures/gateway-child.cjs", import.meta.url));
const cwd = fileURLToPath(new URL("..", import.meta.url));

/** A tiny owned backend that becomes ready, then crashes after a short delay. */
function crashChild(version, exitAfterMs) {
  return [
    "const fs=require('node:fs'), path=require('node:path'), http=require('node:http');",
    "const dir=process.env.HYMNIX_DESKTOP_CONTROL_DIR;",
    "const server=http.createServer((_,res)=>res.end(JSON.stringify({ok:true,gateway:" + JSON.stringify(version) + "})));",
    "let stopping=false;",
    "server.listen(0,'127.0.0.1',()=>{const tmp=path.join(dir,'ready.tmp');fs.writeFileSync(tmp,JSON.stringify({port:server.address().port,version:" + JSON.stringify(version) + "}));fs.renameSync(tmp,path.join(dir,'ready.json'));});",
    "const stopTimer=setInterval(()=>{if(fs.existsSync(path.join(dir,'stop'))&&!stopping){stopping=true;clearInterval(stopTimer);clearTimeout(crashTimer);process.stdout.write('clean shutdown\\n',()=>server.close());}},10);",
    "const crashTimer=setTimeout(()=>{if(stopping)return;try{server.close();}catch{}process.exit(23);}," + String(exitAfterMs) + ");",
  ].join("\n");
}

test("an owned gateway that exits is respawned with bounded backoff and reports the last error", async (t) => {
  const logs = [];
  const gateway = new GatewayLifecycle({
    command: process.execPath,
    args: ["-e", crashChild(shipped, 400)],
    requiredPath: fixturePath,
    cwd,
    log: (line) => logs.push(line),
    defaultPort: 0,
    startupTimeoutMs: 2000,
    shutdownTimeoutMs: 250,
    recoveryBaseDelayMs: 15,
    recoveryMaxDelayMs: 40,
    recoveryMaxAttempts: 2,
    recoveryStableMs: 10000,
  });
  t.after(() => gateway.stop());
  const started = await gateway.start();
  assert.equal(started.ready, true, started.error);
  const deadline = Date.now() + 7000;
  while (Date.now() < deadline) {
    const snap = gateway.snapshot();
    if (snap.state === "failed" && /restart limit reached/.test(snap.error || "")) break;
    await delay(40);
  }
  const final = gateway.snapshot();
  assert.equal(final.state, "failed");
  assert.match(final.error, /restart limit reached after 2 attempts/);
  assert.match(final.lastError, /exited/);
  const readyLogs = logs.filter((line) => line.startsWith("gateway ready port="));
  assert.equal(readyLogs.length, 3, "initial launch plus two bounded respawns");
  assert.equal(logs.filter((line) => line.startsWith("gateway restart #")).length, 2);
  const restartLines = logs.filter((line) => line.startsWith("gateway restart #"));
  assert.match(restartLines[0], /in 15ms/);
  assert.match(restartLines[1], /in 30ms/);
  await delay(200);
  assert.equal(logs.filter((line) => line.startsWith("gateway ready port=")).length, 3, "no respawn after the cap");
});

test("an external gateway that stops answering health checks falls back to an owned gateway", async (t) => {
  let healthy = true;
  const external = createServer((request, response) => {
    if (healthy && request.url === "/health") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ ok: true, gateway: shipped }));
      return;
    }
    response.writeHead(503, { "content-type": "application/json" });
    response.end(JSON.stringify({ ok: false }));
  });
  external.listen(0, "127.0.0.1");
  await once(external, "listening");
  t.after(() => external.close());
  const port = external.address().port;
  const logs = [];
  const gateway = new GatewayLifecycle({
    command: process.execPath,
    args: [fixturePath, "ready", shipped],
    requiredPath: fixturePath,
    cwd,
    log: (line) => logs.push(line),
    defaultPort: port,
    startupTimeoutMs: 2000,
    shutdownTimeoutMs: 500,
    externalHealthIntervalMs: 40,
    recoveryBaseDelayMs: 20,
  });
  t.after(() => gateway.stop());
  const started = await gateway.start();
  assert.equal(started.ready, true, started.error);
  assert.equal(started.external, true);
  assert.equal(started.port, port);
  healthy = false;
  const deadline = Date.now() + 4000;
  while (Date.now() < deadline) {
    const snap = gateway.snapshot();
    if (snap.ready && !snap.external) break;
    await delay(30);
  }
  const fellBack = gateway.snapshot();
  assert.equal(fellBack.ready, true, fellBack.error);
  assert.equal(fellBack.external, false);
  assert.notEqual(fellBack.port, port);
  assert.ok(logs.some((line) => line.includes("falling back to owned gateway")));
  const live = await fetch(fellBack.base + "/health");
  assert.equal(live.status, 200);
  assert.equal((await live.json()).ok, true);
});
