#!/usr/bin/env node
/*
 * Drives tools/raster-bench/index.html in headless Chrome and prints one JSON
 * result per configuration.
 *
 * Usage:
 *   node tools/raster-bench/bench.mjs
 *   node tools/raster-bench/bench.mjs '{"grid":4096,"tex":4096,"w":2560,"h":1440}'
 *   node tools/raster-bench/bench.mjs '[{"grid":2048,...},{"grid":4096,...}]'
 *
 * Config keys: grid, tex, w, h, tile, msaa, shadow, frames. Missing keys use
 * the page defaults (4096, 4096, 2560, 1440, 64, 1, true, 30).
 */
import { spawn } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const chrome = process.env.CHROME ||
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const port = 9241 + Math.floor(Math.random() * 400);
const userData = join(tmpdir(), `gputracer-raster-${process.pid}`);
const pagePath = resolve("tools/raster-bench/index.html");
const pageUrl = `file://${pagePath}`;

const defaultConfigs = [
  { grid: 2048, tex: 4096, w: 2560, h: 1440, tile: 64, msaa: 1 },
  { grid: 4096, tex: 4096, w: 2560, h: 1440, tile: 64, msaa: 1 },
  { grid: 4096, tex: 4096, w: 2560, h: 1440, tile: 64, msaa: 4 },
  { grid: 4096, tex: 4096, w: 3840, h: 2160, tile: 64, msaa: 1 },
  { grid: 4096, tex: 8192, w: 2560, h: 1440, tile: 64, msaa: 1 },
  { grid: 8192, tex: 8192, w: 2560, h: 1440, tile: 64, msaa: 1 },
  { grid: 8192, tex: 8192, w: 2560, h: 1440, tile: 128, msaa: 1 },
  { grid: 2048, tex: 4096, w: 2560, h: 1440, tile: 64, msaa: 4 }
];

let configs = defaultConfigs;
if (process.argv[2]) {
  const parsed = JSON.parse(process.argv[2]);
  configs = Array.isArray(parsed) ? parsed : [parsed];
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = spawn(chrome, [
  "--headless=new",
  "--no-sandbox",
  "--disable-gpu-sandbox",
  "--enable-unsafe-webgpu",
  "--enable-features=WebGPU",
  "--remote-debugging-port=" + port,
  "--user-data-dir=" + userData,
  "--window-size=1400,900",
  "about:blank"
], { stdio: "ignore" });

async function targets() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      const page = list.find((t) => t.type === "page");
      if (page) return page;
    } catch {}
    await sleep(150);
  }
  throw new Error("Chrome did not open a DevTools target");
}

let ws;
try {
  const page = await targets();
  ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      pending.get(message.id)(message);
      pending.delete(message.id);
    }
  };
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  const send = (method, params = {}) => new Promise((res) => {
    const n = ++id;
    pending.set(n, res);
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  const evaluate = async (expression) => {
    const out = await send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true
    });
    if (out.error) throw new Error(JSON.stringify(out.error));
    const result = out.result || {};
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.text || "Page evaluation failed");
    }
    return result.result ? result.result.value : undefined;
  };

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1400, height: 900, deviceScaleFactor: 1, mobile: false
  });

  for (const cfg of configs) {
    const qs = new URLSearchParams({
      grid: String(cfg.grid ?? 4096),
      tex: String(cfg.tex ?? 4096),
      w: String(cfg.w ?? 2560),
      h: String(cfg.h ?? 1440),
      tile: String(cfg.tile ?? 64),
      msaa: String(cfg.msaa ?? 1),
      shadow: cfg.shadow === false ? "0" : "1",
      frames: String(cfg.frames ?? 30)
    });
    const url = `${pageUrl}?${qs.toString()}`;
    await send("Page.navigate", { url });
    await sleep(300);

    let result = null;
    let lastError = null;
    const started = Date.now();
    while (Date.now() - started < 300000) {
      try {
        result = await evaluate("window.__bench || null");
      } catch (err) {
        lastError = err;
      }
      if (result) break;
      await sleep(500);
    }
    if (!result) {
      throw new Error(`Timed out waiting for ${url}` +
        (lastError ? `: ${lastError.message}` : ""));
    }
    console.log(JSON.stringify(result));
    if (!result.ok) {
      throw new Error(`Page reported: ${result.error}`);
    }
    if (process.env.SHOT) {
      const shot = await send("Page.captureScreenshot", { format: "png" });
      writeFileSync(process.env.SHOT, Buffer.from(shot.result.data, "base64"));
      console.error(`wrote ${process.env.SHOT}`);
    }
  }

  ws.close();
} finally {
  try { browser.kill(); } catch {}
  await sleep(200);
  try { rmSync(userData, { recursive: true, force: true }); } catch {}
}
