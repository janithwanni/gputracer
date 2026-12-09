#!/usr/bin/env node
/*
 * End-to-end WebGPU frame benchmark for the demo.
 *
 * Usage:
 *   node tools/benchmark.mjs [performance|balanced|high] [frames]
 *
 * Build demo/index.html first (demo/render.sh). Requires a local Chrome
 * with WebGPU enabled. Set CHROME to override the macOS Chrome path.
 */
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const quality = process.argv[2] || "balanced";
if (!["performance", "balanced", "high"].includes(quality)) {
  console.error("quality must be performance, balanced, or high");
  process.exit(2);
}
const frames = Math.max(1, Number(process.argv[3]) || 30);
const chrome = process.env.CHROME ||
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const port = 9231;
const userData = join(tmpdir(), `gputracer-bench-${process.pid}`);
const pageUrl = `file://${resolve("demo/index.html")}?profile=1&quality=${quality}`;
const sizes = [[1280, 720], [1920, 1080], [2560, 1440]];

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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function targets() {
  for (let i = 0; i < 40; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      const page = list.find((t) => t.type === "page");
      if (page) return page;
    } catch {}
    await sleep(150);
  }
  throw new Error("Chrome did not open a DevTools target");
}

try {
  const page = await targets();
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      pending.get(message.id)(message.result);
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
    if (out.exceptionDetails) {
      throw new Error(out.exceptionDetails.text || "Page evaluation failed");
    }
    return out.result.value;
  };

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1400, height: 900, deviceScaleFactor: 1, mobile: false
  });
  await send("Page.navigate", { url: pageUrl });
  await sleep(8000);

  const init = await evaluate(`(() => {
    const r = window.__gputracers && window.__gputracers[0];
    return r ? { renderW: r.renderW, renderH: r.renderH, preset: r.preset } : null;
  })()`);
  if (!init) throw new Error("No renderer found; is the demo built and WebGPU available?");
  console.log(JSON.stringify({ quality, init }));

  for (const [w, h] of sizes) {
    const result = await evaluate(`(async () => {
      const r = window.__gputracers[0];
      r.resize(${w}, ${h});
      const still = await r.benchmark(${frames}, false);
      const animated = await r.benchmark(${frames}, true);
      return { css: [${w}, ${h}], still, animated };
    })()`);
    console.log(JSON.stringify(result));
  }
  ws.close();
} finally {
  browser.kill();
  await sleep(200);
  try { rmSync(userData, { recursive: true, force: true }); } catch {}
}
