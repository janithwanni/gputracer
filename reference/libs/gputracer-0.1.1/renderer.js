/* WebGPU height-field renderer. The terrain is a tiled, instanced raster
 * mesh; each tile samples the full-resolution height texture and chooses a
 * level of detail from its projected screen size. The shadow map is still
 * ray-marched in a compute pass, which is cheap when the sun is fixed. */
(function (global) {
  "use strict";

  var QUALITY = {
    performance: { scale: 0.50, dpr: 1.0, steps: 64, shadowRes: 256, shadowSteps: 32 },
    balanced: { scale: 0.65, dpr: 1.25, steps: 96, shadowRes: 512, shadowSteps: 48 },
    high: { scale: 1.00, dpr: 2.0, steps: 144, shadowRes: 1024, shadowSteps: 64, maxEdge: 8192 }
  };

  var TILE = 128;
  var MAX_LOD = 3;

  function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }
  function len3(v) { return Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]); }
  function norm3(v) {
    var l = len3(v) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  }
  function cross3(a, b) {
    return [a[1] * b[2] - a[2] * b[1],
            a[2] * b[0] - a[0] * b[2],
            a[0] * b[1] - a[1] * b[0]];
  }
  function sub3(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function add3(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function mul3(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
  function dot3(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function align(n, a) { return Math.ceil(n / a) * a; }

  function base64Bytes(data) {
    var bin = atob(data);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function fetchBytes(url, onProgress) {
    var response = await fetch(url);
    if (!response.ok) {
      throw new Error("Could not load the height grid: HTTP " + response.status);
    }
    var total = Number(response.headers.get("content-length")) || 0;
    if (!response.body || !response.body.getReader) {
      var buf = new Uint8Array(await response.arrayBuffer());
      if (onProgress) onProgress(buf.byteLength, total || buf.byteLength);
      return buf;
    }
    var reader = response.body.getReader();
    var chunks = [];
    var loaded = 0;
    for (;;) {
      var step = await reader.read();
      if (step.done) break;
      chunks.push(step.value);
      loaded += step.value.byteLength;
      if (onProgress) onProgress(loaded, total);
    }
    var out = new Uint8Array(loaded);
    var at = 0;
    for (var i = 0; i < chunks.length; i++) {
      out.set(chunks[i], at);
      at += chunks[i].byteLength;
    }
    return out;
  }

  function gunzipMain(bytes) {
    if (typeof DecompressionStream === "undefined") {
      return Promise.reject(new Error("This browser cannot decompress the height grid"));
    }
    var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    return new Response(stream).arrayBuffer().then(function (buf) {
      return new Uint8Array(buf);
    });
  }

  function gunzipWorker(bytes) {
    if (typeof Worker === "undefined" || typeof Blob === "undefined" ||
        typeof URL === "undefined" || !URL.createObjectURL) {
      return gunzipMain(bytes);
    }
    var source = [
      "self.onmessage = async function (event) {",
      "  try {",
      "    var stream = new Blob([event.data]).stream()",
      "      .pipeThrough(new DecompressionStream('gzip'));",
      "    var buf = await new Response(stream).arrayBuffer();",
      "    self.postMessage({ buffer: buf }, [buf]);",
      "  } catch (error) {",
      "    self.postMessage({ error: String(error && error.message || error) });",
      "  }",
      "};"
    ].join("\n");
    var url;
    try {
      url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
    } catch (error) {
      void error;
      return gunzipMain(bytes);
    }
    return new Promise(function (resolve, reject) {
      var worker;
      try {
        worker = new Worker(url);
      } catch (error) {
        void error;
        URL.revokeObjectURL(url);
        resolve(gunzipMain(bytes));
        return;
      }
      var settled = false;
      function clean() {
        if (settled) return;
        settled = true;
        worker.terminate();
        URL.revokeObjectURL(url);
      }
      worker.onmessage = function (event) {
        clean();
        if (event.data && event.data.error) reject(new Error(event.data.error));
        else resolve(new Uint8Array(event.data.buffer));
      };
      worker.onerror = function () {
        clean();
        gunzipMain(bytes).then(resolve, reject);
      };
      // Keep the caller's buffer intact so the main-thread path can still be
      // used if a restrictive CSP blocks the blob worker.
      worker.postMessage(bytes.slice().buffer);
    });
  }

  function gunzip(bytes) {
    return gunzipWorker(bytes);
  }

  function halfToFloat(h) {
    var s = (h & 0x8000) ? -1 : 1;
    var e = (h >> 10) & 0x1f;
    var f = h & 0x3ff;
    if (e === 0) return s * Math.pow(2, -14) * (f / 1024);
    if (e === 31) return f ? NaN : s * Infinity;
    return s * Math.pow(2, e - 15) * (1 + f / 1024);
  }

  function hexColor(s) {
    var m = /^#?([0-9a-f]{6})$/i.exec(String(s || "#0b1020"));
    var n = m ? parseInt(m[1], 16) : 0x0b1020;
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  function mat4Multiply(a, b) {
    var out = new Float32Array(16);
    for (var c = 0; c < 4; c++) {
      for (var r = 0; r < 4; r++) {
        out[c * 4 + r] =
          a[r] * b[c * 4] +
          a[4 + r] * b[c * 4 + 1] +
          a[8 + r] * b[c * 4 + 2] +
          a[12 + r] * b[c * 4 + 3];
      }
    }
    return out;
  }

  function mat4Perspective(fovY, aspect, near, far) {
    var f = 1 / Math.tan(fovY * 0.5);
    var nf = 1 / (near - far);
    return new Float32Array([
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      0, 0, far * nf, -1,
      0, 0, near * far * nf, 0
    ]);
  }

  function mat4View(eye, right, up, fwd) {
    return new Float32Array([
      right[0], up[0], -fwd[0], 0,
      right[1], up[1], -fwd[1], 0,
      right[2], up[2], -fwd[2], 0,
      -dot3(right, eye), -dot3(up, eye), dot3(fwd, eye), 1
    ]);
  }

  function Renderer(canvas, spec, callbacks) {
    this.canvas = canvas;
    this.spec = spec || {};
    this.callbacks = callbacks || {};
    var q = this.spec.quality || "balanced";
    this.preset = QUALITY[q] || QUALITY.balanced;
    this.dynamicScale = 1;
    this.autoQuality = !(this.spec && this.spec.autoQuality === false);
    this.frameSamples = [];
    this.lastRenderStamp = 0;
    this.qualityCooldown = 0;
    this.camera = Object.assign({
      yaw: 0, pitch: 20, distance: 1.9, target: [0.5, 0.05, 0.5]
    }, this.spec.camera || {});
    this.camera.target = this.camera.target.slice();
    this.initialCamera = {
      yaw: this.camera.yaw,
      pitch: this.camera.pitch,
      distance: this.camera.distance,
      target: this.camera.target.slice()
    };
    this.aspect = Number(this.spec.aspect) || 1;
    this.heightScale = Number(this.spec.heightScale) || 0.15;
    this.exposure = Number(this.spec.exposure) || 1;
    this.water = this.spec.water || { enabled: false };
    this.waterEnabled = !!this.water.enabled;
    var wl = this.water.levelNorm;
    if (!Number.isFinite(Number(wl))) wl = this.water.level;
    this.waterY = this.waterEnabled && Number.isFinite(Number(wl)) ? Number(wl) : 0.45;
    this.overlayMode = (this.spec.overlay && this.spec.overlay.mode === "texture") ? "texture" : "palette";
    this.background = hexColor(this.spec.background || "#0b1020");
    this.debug = !!this.spec.debug;
    this.sunTime = Number(this.spec.sun && this.spec.sun.time) || 18;
    this.playing = !!(this.spec.sun && this.spec.sun.playing);
    this.sunElevation = 30;
    this.sunDir = [0.45, 0.55, 0.35];
    this.shadowDirty = true;
    this.needsRender = true;
    this.renderW = 0;
    this.renderH = 0;
    this.requestedWidth = 0;
    this.requestedHeight = 0;
    this.fps = 0;
    this.raf = 0;
    this.destroyed = false;
    this.heightRaw = null;
    this.cpuWidth = 0;
    this.cpuHeight = 0;
    this.cpuHeights = null;
    this.tilesX = 0;
    this.tilesY = 0;
    this.maxTiles = 0;
    this.instanceCounts = [0, 0, 0, 0];
    this.tickBound = this.tick.bind(this);
    (global.__gputracers = global.__gputracers || []).push(this);
  }

  Renderer.prototype.init = async function () {
    this.stage = "adapter";
    if (!global.navigator || !navigator.gpu) {
      throw new Error("WebGPU is not available in this browser");
    }
    var adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
    if (!adapter) throw new Error("No WebGPU adapter found");
    this.maxTextureEdge = Math.min(
      8192, Number(adapter.limits && adapter.limits.maxTextureDimension2D) || 8192
    );
    this.device = await adapter.requestDevice();
    var self = this;
    this.device.lost.then(function (info) {
      // destroy() (Shiny re-render, page teardown) also resolves `lost`; that
      // is not an error worth showing.
      if (self.destroyed || (info && info.reason === "destroyed")) return;
      if (self.callbacks.onError) {
        self.callbacks.onError("WebGPU device lost: " + (info && info.message ? info.message : "unknown reason") +
          ". Reload the page to restart the view.");
      }
    });
    this.context = this.canvas.getContext("webgpu");
    if (!this.context) throw new Error("Could not create a WebGPU canvas context");
    this.format = navigator.gpu.getPreferredCanvasFormat();
    this.context.configure({ device: this.device, format: this.format, alphaMode: "opaque" });

    this.stage = "decode";
    await this.decodeData();
    this.stage = "pipelines";
    await this.buildPipelines();
    this.createHeightTexture();
    await this.createOverlayTexture();
    this.createShadowTexture();
    this.createDummyTextures();
    this.stage = "mesh";
    this.createMeshData();
    this.shadowBindGroup = this.device.createBindGroup({
      layout: this.shadowLayout,
      entries: [
        { binding: 0, resource: { buffer: this.uniformBuffer } },
        { binding: 1, resource: this.heightView },
        { binding: 2, resource: this.dummyShadowView },
        { binding: 3, resource: this.dummyOverlayView },
        { binding: 4, resource: this.sampler },
        { binding: 5, resource: this.shadowView }
      ]
    });
    this.resize(this.requestedWidth || this.canvas.clientWidth || 960,
                this.requestedHeight || this.canvas.clientHeight || 540);
    this.attachInteraction();
    this.stage = "ready";
    this.invalidate();
    this.tick();
  };

  Renderer.prototype.decodeData = async function () {
    var s = this.spec;
    var hb = s.height || {};
    var self = this;
    function progress(stage, loaded, total) {
      if (self.callbacks.onProgress) self.callbacks.onProgress(stage, loaded || 0, total || 0);
    }
    var raw;
    if (hb.url) {
      progress("fetch", 0, 0);
      raw = await fetchBytes(hb.url, function (loaded, total) {
        progress("fetch", loaded, total);
      });
      if (hb.gzip) {
        progress("gunzip", 0, 0);
        raw = await gunzip(raw);
      }
    } else {
      progress("decode", 0, 0);
      raw = base64Bytes(hb.data || "");
      if ((hb.encoding || "f16") === "f16") raw = await gunzip(raw);
    }
    var w = Number(hb.ncol || s.width) || 0;
    var h = Number(hb.nrow) || 0;
    if (!w || !h) throw new Error("The height grid is empty");
    if (this.maxTextureEdge && (w > this.maxTextureEdge || h > this.maxTextureEdge)) {
      throw new Error("The height grid is " + w + "x" + h +
        " but this GPU supports at most " + this.maxTextureEdge + " px per texture");
    }
    if (raw.byteLength !== w * h * 2) {
      // A wrong size means the payload and the declared grid disagree (for
      // example an asset written at another max_resolution); drawing it would
      // use the wrong row stride and garble the terrain.
      throw new Error("The height grid has " + raw.byteLength + " bytes but a " + w + "x" + h +
        " f16 grid needs " + (w * h * 2) + ". Rewrite the height asset at this resolution " +
        "(write_height_asset(..., max_resolution = " + Math.max(w, h) + ")) or pass the matching max_resolution.");
    }
    this.cpuWidth = w;
    this.cpuHeight = h;
    this.heightRaw = raw;
    this.cpuHeights = null;
    this.aspect = Number(s.aspect) || (w / h);
    this.heightScale = Number(s.heightScale) || 0.15;
    this.waterEnabled = !!(s.water && s.water.enabled);
    var wl = s.water && s.water.levelNorm;
    if (!Number.isFinite(Number(wl))) wl = s.water && s.water.level;
    this.waterY = this.waterEnabled && Number.isFinite(Number(wl)) ? Number(wl) : 0.45;
    this.overlayMode = (s.overlay && s.overlay.mode === "texture") ? "texture" : "palette";
    if (s.overlay && s.overlay.data) {
      var res = await fetch(s.overlay.data);
      var blob = await res.blob();
      this.overlayBitmap = await createImageBitmap(blob);
    }
    this.updateSun(this.sunTime, false);
  };

  Renderer.prototype.buildPipelines = async function () {
    var device = this.device;
    this.uniformBuffer = device.createBuffer({
      size: 272,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });
    this.compositeParams = device.createBuffer({
      size: 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });

    var shaders = global.GputracerShaders;
    var modules = {};
    var labels = ["shadow", "rasterTerrain", "rasterSky", "rasterWater", "overlayMip", "composite"];
    for (var i = 0; i < labels.length; i++) {
      var label = labels[i];
      modules[label] = device.createShaderModule({ code: shaders[label], label: label });
    }
    for (var j = 0; j < labels.length; j++) {
      var info = await modules[labels[j]].getCompilationInfo();
      var errors = (info.messages || []).filter(function (m) { return m.type === "error"; });
      if (errors.length) {
        throw new Error(labels[j] + " shader: " + errors.map(function (m) {
          return m.lineNum + ":" + m.linePos + " " + m.message;
        }).join("; "));
      }
    }

    this.terrainLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
          buffer: { type: "uniform" } },
        { binding: 1, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
          texture: { sampleType: "float", viewDimension: "2d" } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT,
          texture: { sampleType: "unfilterable-float", viewDimension: "2d" } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT,
          texture: { sampleType: "float", viewDimension: "2d" } },
        { binding: 4, visibility: GPUShaderStage.FRAGMENT,
          sampler: { type: "filtering" } }
      ]
    });

    this.skyLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
          buffer: { type: "uniform" } }
      ]
    });

    this.shadowLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE,
          texture: { sampleType: "float", viewDimension: "2d" } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE,
          texture: { sampleType: "unfilterable-float", viewDimension: "2d" } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE,
          texture: { sampleType: "float", viewDimension: "2d" } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE,
          sampler: { type: "filtering" } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE,
          storageTexture: { access: "write-only", format: "r32float" } }
      ]
    });

    this.overlayLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE,
          texture: { sampleType: "float", viewDimension: "2d" } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE,
          storageTexture: { access: "write-only", format: "rgba8unorm" } }
      ]
    });

    this.compositeLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT,
          texture: { sampleType: "float", viewDimension: "2d" } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT,
          buffer: { type: "uniform" } }
      ]
    });

    this.skyBindGroup = device.createBindGroup({
      layout: this.skyLayout,
      entries: [{ binding: 0, resource: { buffer: this.uniformBuffer } }]
    });

    var terrainPipelineLayout = device.createPipelineLayout({
      bindGroupLayouts: [this.terrainLayout]
    });
    var skyPipelineLayout = device.createPipelineLayout({
      bindGroupLayouts: [this.skyLayout]
    });

    this.shadowPipeline = device.createComputePipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [this.shadowLayout] }),
      compute: { module: modules.shadow, entryPoint: "shadowPass" }
    });
    this.overlayMipPipeline = device.createComputePipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [this.overlayLayout] }),
      compute: { module: modules.overlayMip, entryPoint: "main" }
    });

    this.terrainPipeline = device.createRenderPipeline({
      layout: terrainPipelineLayout,
      vertex: {
        module: modules.rasterTerrain,
        entryPoint: "vs",
        buffers: [
          {
            arrayStride: 12,
            stepMode: "vertex",
            attributes: [
              { shaderLocation: 0, offset: 0, format: "float32x2" },
              { shaderLocation: 1, offset: 8, format: "float32" }
            ]
          },
          {
            arrayStride: 32,
            stepMode: "instance",
            attributes: [
              { shaderLocation: 2, offset: 0, format: "float32x2" },
              { shaderLocation: 3, offset: 8, format: "float32x2" },
              { shaderLocation: 4, offset: 16, format: "float32x4" }
            ]
          }
        ]
      },
      fragment: {
        module: modules.rasterTerrain,
        entryPoint: "fs",
        targets: [{ format: "rgba16float" }]
      },
      primitive: { topology: "triangle-list", cullMode: "none" },
      depthStencil: {
        format: "depth24plus",
        depthWriteEnabled: true,
        depthCompare: "less"
      },
      multisample: { count: 1 }
    });

    this.skyPipeline = device.createRenderPipeline({
      layout: skyPipelineLayout,
      vertex: { module: modules.rasterSky, entryPoint: "vs" },
      fragment: {
        module: modules.rasterSky,
        entryPoint: "fs",
        targets: [{ format: "rgba16float" }]
      },
      primitive: { topology: "triangle-list" },
      depthStencil: {
        format: "depth24plus",
        depthWriteEnabled: false,
        depthCompare: "always"
      },
      multisample: { count: 1 }
    });

    this.waterPipeline = device.createRenderPipeline({
      layout: terrainPipelineLayout,
      vertex: {
        module: modules.rasterWater,
        entryPoint: "vs",
        buffers: [{
          arrayStride: 8,
          stepMode: "vertex",
          attributes: [{ shaderLocation: 0, offset: 0, format: "float32x2" }]
        }]
      },
      fragment: {
        module: modules.rasterWater,
        entryPoint: "fs",
        targets: [{ format: "rgba16float" }]
      },
      primitive: { topology: "triangle-list", cullMode: "none" },
      depthStencil: {
        format: "depth24plus",
        depthWriteEnabled: false,
        depthCompare: "less"
      },
      multisample: { count: 1 }
    });

    this.compositePipeline = device.createRenderPipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [this.compositeLayout] }),
      vertex: { module: modules.composite, entryPoint: "vs" },
      fragment: {
        module: modules.composite,
        entryPoint: "fs",
        targets: [{ format: this.format }]
      },
      primitive: { topology: "triangle-list" }
    });

    this.sampler = device.createSampler({
      magFilter: "linear",
      minFilter: "linear",
      mipmapFilter: "linear",
      addressModeU: "clamp-to-edge",
      addressModeV: "clamp-to-edge"
    });
  };

  Renderer.prototype.createHeightTexture = function () {
    var w = this.cpuWidth;
    var h = this.cpuHeight;
    var raw = this.heightRaw;
    var rowStride = align(w * 2, 256);
    var data = raw;
    if (rowStride !== w * 2) {
      data = new Uint8Array(rowStride * h);
      for (var y = 0; y < h; y++) {
        data.set(raw.subarray(y * w * 2, (y + 1) * w * 2), y * rowStride);
      }
    }
    this.heightTexture = this.device.createTexture({
      size: [w, h],
      format: "r16float",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
    });
    this.device.queue.writeTexture(
      { texture: this.heightTexture, mipLevel: 0, origin: { x: 0, y: 0, z: 0 } },
      data,
      { offset: 0, bytesPerRow: rowStride, rowsPerImage: h },
      { width: w, height: h, depthOrArrayLayers: 1 }
    );
    this.heightView = this.heightTexture.createView();
  };

  Renderer.prototype.createOverlayTexture = async function () {
    var device = this.device;
    if (!this.overlayBitmap) {
      this.overlayTexture = device.createTexture({
        size: [1, 1],
        format: "rgba8unorm",
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
      });
      device.queue.writeTexture(
        { texture: this.overlayTexture, mipLevel: 0, origin: { x: 0, y: 0, z: 0 } },
        new Uint8Array([128, 128, 128, 255]),
        { offset: 0, bytesPerRow: 4, rowsPerImage: 1 },
        { width: 1, height: 1, depthOrArrayLayers: 1 }
      );
      this.overlayViews = [this.overlayTexture.createView()];
      return;
    }
    var bmp = this.overlayBitmap;
    var w = bmp.width;
    var h = bmp.height;
    var c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    var ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(bmp, 0, 0);
    var img = ctx.getImageData(0, 0, w, h);
    var px = img.data;
    // The palette image is authored in sRGB; the shader wants linear light.
    for (var i = 0; i < px.length; i += 4) {
      px[i] = Math.round(Math.pow(px[i] / 255, 2.2) * 255);
      px[i + 1] = Math.round(Math.pow(px[i + 1] / 255, 2.2) * 255);
      px[i + 2] = Math.round(Math.pow(px[i + 2] / 255, 2.2) * 255);
    }
    var rowStride = align(w * 4, 256);
    var data = new Uint8Array(rowStride * h);
    for (var y = 0; y < h; y++) {
      data.set(px.subarray(y * w * 4, (y + 1) * w * 4), y * rowStride);
    }
    var mipCount = Math.floor(Math.log2(Math.max(w, h))) + 1;
    this.overlayTexture = device.createTexture({
      size: [w, h],
      format: "rgba8unorm",
      mipLevelCount: mipCount,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST |
             GPUTextureUsage.STORAGE_BINDING
    });
    device.queue.writeTexture(
      { texture: this.overlayTexture, mipLevel: 0, origin: { x: 0, y: 0, z: 0 } },
      data,
      { offset: 0, bytesPerRow: rowStride, rowsPerImage: h },
      { width: w, height: h, depthOrArrayLayers: 1 }
    );
    var views = [this.overlayTexture.createView({ baseMipLevel: 0, mipLevelCount: 1 })];
    for (var level = 1; level < mipCount; level++) {
      var src = this.overlayTexture.createView({ baseMipLevel: level - 1, mipLevelCount: 1 });
      var dst = this.overlayTexture.createView({ baseMipLevel: level, mipLevelCount: 1 });
      var bg = device.createBindGroup({
        layout: this.overlayLayout,
        entries: [
          { binding: 0, resource: src },
          { binding: 1, resource: dst }
        ]
      });
      var enc = device.createCommandEncoder();
      var pass = enc.beginComputePass();
      pass.setPipeline(this.overlayMipPipeline);
      pass.setBindGroup(0, bg);
      var mw = Math.max(1, w >> level);
      var mh = Math.max(1, h >> level);
      pass.dispatchWorkgroups(Math.ceil(mw / 8), Math.ceil(mh / 8), 1);
      pass.end();
      device.queue.submit([enc.finish()]);
      views.push(dst);
    }
    this.overlayViews = views;
  };

  Renderer.prototype.createShadowTexture = function () {
    var res = this.preset.shadowRes;
    this.shadowRes = res;
    this.shadowTexture = this.device.createTexture({
      size: [res, res],
      format: "r32float",
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING
    });
    this.shadowView = this.shadowTexture.createView();
  };

  Renderer.prototype.createDummyTextures = function () {
    var device = this.device;
    this.dummyShadowTexture = device.createTexture({
      size: [1, 1],
      format: "r32float",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
    });
    device.queue.writeTexture(
      { texture: this.dummyShadowTexture, mipLevel: 0, origin: { x: 0, y: 0, z: 0 } },
      new Float32Array([1]),
      { offset: 0, bytesPerRow: 4, rowsPerImage: 1 },
      { width: 1, height: 1, depthOrArrayLayers: 1 }
    );
    this.dummyShadowView = this.dummyShadowTexture.createView();

    this.dummyOverlayTexture = device.createTexture({
      size: [1, 1],
      format: "rgba8unorm",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
    });
    device.queue.writeTexture(
      { texture: this.dummyOverlayTexture, mipLevel: 0, origin: { x: 0, y: 0, z: 0 } },
      new Uint8Array([128, 128, 128, 255]),
      { offset: 0, bytesPerRow: 4, rowsPerImage: 1 },
      { width: 1, height: 1, depthOrArrayLayers: 1 }
    );
    this.dummyOverlayView = this.dummyOverlayTexture.createView();
  };

  Renderer.prototype.createMeshData = function () {
    var N = TILE;
    var topCount = (N + 1) * (N + 1);
    var sideCount = N + 1;
    var verts = new Float32Array((topCount + 4 * sideCount) * 3);
    var o = 0;
    for (var j = 0; j <= N; j++) {
      for (var i = 0; i <= N; i++) {
        verts[o++] = i / N;
        verts[o++] = j / N;
        verts[o++] = 0;
      }
    }
    for (var s = 0; s < 4; s++) {
      for (var k = 0; k <= N; k++) {
        var x = 0;
        var z = 0;
        if (s === 0) { x = k / N; z = 0; }
        else if (s === 1) { x = 1; z = k / N; }
        else if (s === 2) { x = k / N; z = 1; }
        else { x = 0; z = k / N; }
        verts[o++] = x;
        verts[o++] = z;
        verts[o++] = 1;
      }
    }

    this.meshVertexBuffer = this.device.createBuffer({
      size: verts.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST
    });
    this.device.queue.writeBuffer(this.meshVertexBuffer, 0, verts);

    function top(ix, jy) { return jy * (N + 1) + ix; }
    function bottom(side, kk) { return topCount + side * (N + 1) + kk; }

    this.meshIndexBuffers = [];
    this.meshIndexCounts = [];
    for (var lod = 0; lod <= MAX_LOD; lod++) {
      var quads = N >> lod;
      var step = N / quads;
      var indices = [];
      for (var jj = 0; jj < quads; jj++) {
        for (var ii = 0; ii < quads; ii++) {
          var a = top(ii * step, jj * step);
          var b = top((ii + 1) * step, jj * step);
          var c = top(ii * step, (jj + 1) * step);
          var d = top((ii + 1) * step, (jj + 1) * step);
          indices.push(a, b, c, b, d, c);
        }
      }
      for (var q = 0; q < quads; q++) {
        var kk = q * step;
        indices.push(top(kk, 0), bottom(0, kk), top(kk + step, 0),
                     top(kk + step, 0), bottom(0, kk), bottom(0, kk + step));
        indices.push(top(N, kk), bottom(1, kk), top(N, kk + step),
                     top(N, kk + step), bottom(1, kk), bottom(1, kk + step));
        indices.push(top(kk, N), bottom(2, kk), top(kk + step, N),
                     top(kk + step, N), bottom(2, kk), bottom(2, kk + step));
        indices.push(top(0, kk), bottom(3, kk), top(0, kk + step),
                     top(0, kk + step), bottom(3, kk), bottom(3, kk + step));
      }
      var arr = new Uint16Array(indices);
      var ib = this.device.createBuffer({
        size: arr.byteLength,
        usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST
      });
      this.device.queue.writeBuffer(ib, 0, arr);
      this.meshIndexBuffers.push(ib);
      this.meshIndexCounts.push(indices.length);
    }

    this.tilesX = Math.ceil(this.cpuWidth / TILE);
    this.tilesY = Math.ceil(this.cpuHeight / TILE);
    this.maxTiles = this.tilesX * this.tilesY;
    this.instanceData = [];
    this.instanceBuffers = [];
    for (var l = 0; l <= MAX_LOD; l++) {
      this.instanceData.push(new Float32Array(this.maxTiles * 8));
      this.instanceBuffers.push(this.device.createBuffer({
        size: Math.max(32, this.maxTiles * 32),
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST
      }));
    }
    this.lodGrid = new Int8Array(this.maxTiles);
    this.lodScores = new Float32Array(this.maxTiles);
    this.lodScores.fill(NaN);
    this.globalLod = null;

    var waterVerts = new Float32Array([
      0, 0,
      this.aspect, 0,
      0, 1,
      this.aspect, 1
    ]);
    this.waterVertexBuffer = this.device.createBuffer({
      size: waterVerts.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST
    });
    this.device.queue.writeBuffer(this.waterVertexBuffer, 0, waterVerts);
    this.waterIndexBuffer = this.device.createBuffer({
      size: 12,
      usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST
    });
    this.device.queue.writeBuffer(this.waterIndexBuffer, 0, new Uint16Array([0, 1, 2, 2, 1, 3]));
  };

  Renderer.prototype.createOutput = function () {
    if (!this.device || !this.heightView || !this.overlayViews ||
        !this.shadowView || !this.terrainLayout) {
      return;
    }
    if (this.hdrTexture) this.hdrTexture.destroy();
    if (this.depthTexture) this.depthTexture.destroy();
    this.hdrTexture = this.device.createTexture({
      size: [this.renderW, this.renderH],
      format: "rgba16float",
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
    });
    this.hdrView = this.hdrTexture.createView();
    this.depthTexture = this.device.createTexture({
      size: [this.renderW, this.renderH],
      format: "depth24plus",
      usage: GPUTextureUsage.RENDER_ATTACHMENT
    });
    this.depthView = this.depthTexture.createView();
    this.terrainBindGroup = this.device.createBindGroup({
      layout: this.terrainLayout,
      entries: [
        { binding: 0, resource: { buffer: this.uniformBuffer } },
        { binding: 1, resource: this.heightView },
        { binding: 2, resource: this.shadowView },
        { binding: 3, resource: this.overlayViews[0] },
        { binding: 4, resource: this.sampler }
      ]
    });
    this.compositeBindGroup = this.device.createBindGroup({
      layout: this.compositeLayout,
      entries: [
        { binding: 0, resource: this.hdrView },
        { binding: 1, resource: { buffer: this.compositeParams } }
      ]
    });
  };

  Renderer.prototype.resize = function (cssWidth, cssHeight) {
    var w = Math.max(2, Math.round(Number(cssWidth) || 0));
    var h = Math.max(2, Math.round(Number(cssHeight) || 0));
    this.requestedWidth = w;
    this.requestedHeight = h;
    if (!this.device || !this.context || !this.heightView) return;
    var dpr = Math.min(global.devicePixelRatio || 1, this.preset.dpr || 1);
    var scale = (this.preset.scale || 1) * (this.dynamicScale || 1);
    var rw = Math.max(2, Math.round(w * scale * dpr));
    var rh = Math.max(2, Math.round(h * scale * dpr));
    var maxEdge = Math.min(this.preset.maxEdge || 8192, this.maxTextureEdge || 8192);
    var cap = maxEdge / Math.max(rw, rh);
    if (cap < 1) {
      rw = Math.max(2, Math.round(rw * cap));
      rh = Math.max(2, Math.round(rh * cap));
    }
    if (rw === this.renderW && rh === this.renderH) return;
    this.renderW = rw;
    this.renderH = rh;
    this.canvas.width = rw;
    this.canvas.height = rh;
    this.createOutput();
    this.invalidate();
  };

  Renderer.prototype.updateSun = function (time, dirty) {
    var info;
    if (global.GputracerSun) {
      info = global.GputracerSun.solarAt(this.spec, time);
      this.sunDir = global.GputracerSun.direction(info.azimuth, info.elevation);
    } else {
      info = { elevation: 30 };
      this.sunDir = [0.45, 0.55, 0.35];
    }
    this.sunElevation = info.elevation;
    this.sunTime = time;
    var d = norm3(this.sunDir);
    var right = norm3(cross3(d, [0, 1, 0]));
    if (!isFinite(right[0])) right = [1, 0, 0];
    var up = norm3(cross3(right, d));
    this.shadowRight = right;
    this.shadowUp = up;
    this.shadowFwd = d;
    this.shadowCenter = [this.aspect * 0.5, this.heightScale * 0.5, 0.5];
    this.shadowRadius = Math.sqrt(
      Math.pow(this.aspect * 0.5, 2) + 0.25 + Math.pow(this.heightScale * 0.5, 2)
    ) * 1.35;
    this.shadowBias = 0.012;
    if (dirty) {
      this.shadowDirty = true;
      this.invalidate();
    }
  };

  Renderer.prototype.setSunTime = function (time) {
    this.sunTime = Number(time) || 0;
    this.updateSun(this.sunTime, true);
    if (this.callbacks.onTime) this.callbacks.onTime(this.sunTime);
  };

  Renderer.prototype.setPlaying = function (playing) {
    this.playing = !!playing;
    this.invalidate();
  };

  Renderer.prototype.invalidate = function () {
    this.needsRender = true;
  };

  Renderer.prototype.tick = function () {
    if (this.destroyed) return;
    var now = performance.now();
    var dt = this.lastTickTime ? Math.min((now - this.lastTickTime) / 1000, 0.1) : 1 / 60;
    this.lastTickTime = now;
    if (this.playing) {
      var daylight = (this.spec.sun && this.spec.sun.daylight) || [6, 20];
      this.sunTime += 0.35 * dt;
      if (this.sunTime > daylight[1]) this.sunTime = daylight[0];
      // Recompute the light every frame, but only refresh the expensive shadow
      // map at ~10 Hz. A slowly moving sun does not need 60 shadow passes/s.
      this.updateSun(this.sunTime, false);
      this.shadowClock = (this.shadowClock || 0) + dt;
      if (this.shadowClock >= 0.1) {
        this.shadowDirty = true;
        this.shadowClock = 0;
      }
      this.invalidate();
      if (this.callbacks.onTime) this.callbacks.onTime(this.sunTime);
    }
    if (this.needsRender && this.terrainBindGroup) {
      var t0 = performance.now();
      this.render();
      var ms = Math.max(performance.now() - t0, 0.1);
      var inst = 1000 / ms;
      this.fps = this.fps ? this.fps * 0.9 + inst * 0.1 : inst;
      if (this.callbacks.onFrame) {
        this.callbacks.onFrame(this.fps, this.renderW, this.renderH);
      }
      this.needsRender = false;
      this.adaptQuality(now);
    } else {
      this.lastRenderStamp = 0;
    }
    this.raf = requestAnimationFrame(this.tickBound);
  };

  Renderer.prototype.adaptQuality = function (now) {
    if (!this.autoQuality || this.measuring || this.qualityCooldown > 0) {
      if (this.qualityCooldown > 0) this.qualityCooldown -= 1;
      return;
    }
    if (this.lastRenderStamp) {
      var frameMs = now - this.lastRenderStamp;
      if (frameMs > 1 && frameMs < 500) this.frameSamples.push(frameMs);
      if (this.frameSamples.length > 90) this.frameSamples.shift();
    }
    this.lastRenderStamp = now;
    if (this.frameSamples.length < 20) return;
    var sum = 0;
    for (var i = 0; i < this.frameSamples.length; i++) sum += this.frameSamples[i];
    var avg = sum / this.frameSamples.length;
    var changed = false;
    if (avg > 40 && this.dynamicScale > 0.6) {
      this.dynamicScale = Math.max(0.6, this.dynamicScale * 0.9);
      changed = true;
    } else if (avg < 17.5 && this.dynamicScale < 1 && this.frameSamples.length >= 60) {
      this.dynamicScale = Math.min(1, this.dynamicScale * 1.05);
      changed = true;
    }
    if (changed) {
      this.frameSamples = [];
      this.qualityCooldown = 45;
      this.resize(this.requestedWidth || this.canvas.clientWidth || 960,
                  this.requestedHeight || this.canvas.clientHeight || 540);
    }
  };

  Renderer.prototype.updateUniforms = function () {
    if (!this.device) return;
    var yaw = this.camera.yaw * Math.PI / 180;
    var pitch = this.camera.pitch * Math.PI / 180;
    var cp = Math.cos(pitch);
    var pos = [
      this.camera.target[0] + Math.sin(yaw) * cp * this.camera.distance,
      this.camera.target[1] + Math.sin(pitch) * this.camera.distance,
      this.camera.target[2] + Math.cos(yaw) * cp * this.camera.distance
    ];
    var fwd = norm3(sub3(this.camera.target, pos));
    var right = norm3(cross3(fwd, [0, 1, 0]));
    var up = norm3(cross3(right, fwd));
    this.camPos = pos;
    this.camFwd = fwd;
    this.camRight = right;
    this.camUp = up;

    var screenAspect = this.renderW / Math.max(this.renderH, 1);
    var view = mat4View(pos, right, up, fwd);
    var proj = mat4Perspective(45 * Math.PI / 180, screenAspect, 0.01, 10);
    this.viewProj = mat4Multiply(proj, view);

    var u = new Float32Array(68);
    u[0] = pos[0]; u[1] = pos[1]; u[2] = pos[2]; u[3] = 1;
    u[4] = right[0]; u[5] = right[1]; u[6] = right[2]; u[7] = 0;
    u[8] = up[0]; u[9] = up[1]; u[10] = up[2]; u[11] = 0;
    u[12] = fwd[0]; u[13] = fwd[1]; u[14] = fwd[2]; u[15] = 0;
    u[16] = this.sunDir[0]; u[17] = this.sunDir[1]; u[18] = this.sunDir[2]; u[19] = 0;
    u[20] = this.renderW; u[21] = this.renderH; u[22] = this.aspect; u[23] = this.heightScale;
    u[24] = this.waterY; u[25] = this.waterEnabled ? 1 : 0; u[26] = this.exposure; u[27] = this.sunTime;
    u[28] = this.shadowRight[0]; u[29] = this.shadowRight[1]; u[30] = this.shadowRight[2]; u[31] = this.shadowRadius;
    u[32] = this.shadowUp[0]; u[33] = this.shadowUp[1]; u[34] = this.shadowUp[2]; u[35] = this.shadowRes;
    u[36] = this.shadowFwd[0]; u[37] = this.shadowFwd[1]; u[38] = this.shadowFwd[2]; u[39] = this.shadowBias;
    u[40] = this.shadowCenter[0]; u[41] = this.shadowCenter[1]; u[42] = this.shadowCenter[2]; u[43] = this.preset.shadowSteps;
    u[44] = this.background[0]; u[45] = this.background[1]; u[46] = this.background[2]; u[47] = this.debug ? 1 : 0;
    u[48] = this.sunElevation; u[49] = this.preset.steps; u[50] = this.overlayMode === "texture" ? 1 : 0;
    u[51] = this.preset.shadowSteps;
    for (var i = 0; i < 16; i++) u[52 + i] = this.viewProj[i];
    this.device.queue.writeBuffer(this.uniformBuffer, 0, u);
    this.device.queue.writeBuffer(this.compositeParams, 0, new Float32Array([this.exposure, 0, 0, 0]));
  };

  Renderer.prototype.tileVisible = function (m, x0, x1, y0, y1, z0, z1) {
    var corners = [
      [x0, y0, z0], [x1, y0, z0], [x0, y0, z1], [x1, y0, z1],
      [x0, y1, z0], [x1, y1, z0], [x0, y1, z1], [x1, y1, z1]
    ];
    var outL = true, outR = true, outB = true, outT = true, outN = true, outF = true;
    var behind = true;
    for (var i = 0; i < 8; i++) {
      var p = corners[i];
      var cx = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12];
      var cy = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
      var cz = m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14];
      var cw = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
      if (cw > 0) behind = false;
      if (cx >= -cw) outL = false;
      if (cx <= cw) outR = false;
      if (cy >= -cw) outB = false;
      if (cy <= cw) outT = false;
      if (cz >= 0) outN = false;
      if (cz <= cw) outF = false;
    }
    if (behind || outL || outR || outB || outT || outN || outF) return false;
    return true;
  };

  Renderer.prototype.updateInstances = function () {
    if (!this.instanceData || !this.viewProj) return;
    var w = this.cpuWidth;
    var h = this.cpuHeight;
    var tilesX = this.tilesX;
    var tilesY = this.tilesY;
    var counts = [0, 0, 0, 0];
    var data = this.instanceData;
    var m = this.viewProj;
    var cam = this.camPos;
    var tanHalf = Math.tan(45 * Math.PI / 360);
    var maxY = this.heightScale * 1.35;
    var targetPx = 2.0;
    var lodGrid = this.lodGrid;
    lodGrid.fill(-1);

    for (var ty = 0; ty < tilesY; ty++) {
      var oy = ty * TILE;
      var sy = Math.min(TILE, h - oy);
      for (var tx = 0; tx < tilesX; tx++) {
        var ox = tx * TILE;
        var sx = Math.min(TILE, w - ox);
        var ou = ox / w;
        var ov = oy / h;
        var su = sx / w;
        var sv = sy / h;
        var x0 = ou * this.aspect;
        var x1 = (ou + su) * this.aspect;
        var z0 = ov;
        var z1 = ov + sv;
        if (!this.tileVisible(m, x0, x1, 0, maxY, z0, z1)) continue;
        var cx = (x0 + x1) * 0.5;
        var cz = (z0 + z1) * 0.5;
        var dx = cam[0] - cx;
        var dy = cam[1] - this.heightScale * 0.5;
        var dz = cam[2] - cz;
        var dist = Math.max(Math.sqrt(dx * dx + dy * dy + dz * dz), 0.0001);
        var worldSize = Math.max(x1 - x0, z1 - z0);
        var projected = worldSize / (2 * dist * tanHalf) * this.renderH;
        var score = Math.log2((TILE * targetPx) / Math.max(projected, 0.0001));
        var idx = ty * tilesX + tx;
        if (this.globalLod != null) {
          score = this.globalLod;
        } else {
          var previous = this.lodScores[idx];
          if (Number.isFinite(previous) && Math.abs(score - previous) < 0.28) {
            score = previous;
          }
          this.lodScores[idx] = score;
        }
        lodGrid[idx] = clamp(Math.round(score), 0, MAX_LOD);
      }
    }

    for (var ty2 = 0; ty2 < tilesY; ty2++) {
      var oy2 = ty2 * TILE;
      var sy2 = Math.min(TILE, h - oy2);
      for (var tx2 = 0; tx2 < tilesX; tx2++) {
        var idx = ty2 * tilesX + tx2;
        var lod2 = lodGrid[idx];
        if (lod2 < 0) continue;
        var ox2 = tx2 * TILE;
        var sx2 = Math.min(TILE, w - ox2);
        var ou2 = ox2 / w;
        var ov2 = oy2 / h;
        var su2 = sx2 / w;
        var sv2 = sy2 / h;
        var left = tx2 > 0 ? lodGrid[idx - 1] : -1;
        var right = tx2 + 1 < tilesX ? lodGrid[idx + 1] : -1;
        var up = ty2 > 0 ? lodGrid[idx - tilesX] : -1;
        var down = ty2 + 1 < tilesY ? lodGrid[idx + tilesX] : -1;
        var edge = [
          Math.max(lod2, left < 0 ? lod2 : left),
          Math.max(lod2, right < 0 ? lod2 : right),
          Math.max(lod2, up < 0 ? lod2 : up),
          Math.max(lod2, down < 0 ? lod2 : down)
        ];
        var count = counts[lod2];
        var a = data[lod2];
        var off = count * 8;
        a[off] = ou2;
        a[off + 1] = ov2;
        a[off + 2] = su2;
        a[off + 3] = sv2;
        a[off + 4] = edge[0];
        a[off + 5] = edge[1];
        a[off + 6] = edge[2];
        a[off + 7] = edge[3];
        counts[lod2] = count + 1;
      }
    }

    this.instanceCounts = counts;
    for (var l = 0; l <= MAX_LOD; l++) {
      if (counts[l] > 0) {
        this.device.queue.writeBuffer(
          this.instanceBuffers[l], 0, data[l], 0, counts[l] * 8
        );
      }
    }
  };

  Renderer.prototype.render = function () {
    if (!this.terrainBindGroup) return;
    this.updateUniforms();
    this.updateInstances();
    var enc = this.device.createCommandEncoder();

    if (this.shadowDirty) {
      var cp = enc.beginComputePass();
      cp.setPipeline(this.shadowPipeline);
      cp.setBindGroup(0, this.shadowBindGroup);
      var n = Math.ceil(this.shadowRes / 8);
      cp.dispatchWorkgroups(n, n, 1);
      cp.end();
      this.shadowDirty = false;
    }

    var pass = enc.beginRenderPass({
      colorAttachments: [{
        view: this.hdrView,
        clearValue: { r: 0.02, g: 0.03, b: 0.05, a: 1 },
        loadOp: "clear",
        storeOp: "store"
      }],
      depthStencilAttachment: {
        view: this.depthView,
        depthClearValue: 1,
        depthLoadOp: "clear",
        depthStoreOp: "store"
      }
    });
    pass.setPipeline(this.skyPipeline);
    pass.setBindGroup(0, this.skyBindGroup);
    pass.draw(3);

    pass.setPipeline(this.terrainPipeline);
    pass.setBindGroup(0, this.terrainBindGroup);
    pass.setVertexBuffer(0, this.meshVertexBuffer);
    for (var lod = 0; lod <= MAX_LOD; lod++) {
      var count = this.instanceCounts[lod];
      if (!count) continue;
      pass.setVertexBuffer(1, this.instanceBuffers[lod]);
      pass.setIndexBuffer(this.meshIndexBuffers[lod], "uint16");
      pass.drawIndexed(this.meshIndexCounts[lod], count, 0, 0, 0);
    }

    if (this.waterEnabled) {
      pass.setPipeline(this.waterPipeline);
      pass.setBindGroup(0, this.terrainBindGroup);
      pass.setVertexBuffer(0, this.waterVertexBuffer);
      pass.setIndexBuffer(this.waterIndexBuffer, "uint16");
      pass.drawIndexed(6, 1, 0, 0, 0);
    }
    pass.end();

    var cpass = enc.beginRenderPass({
      colorAttachments: [{
        view: this.context.getCurrentTexture().createView(),
        clearValue: { r: 0, g: 0, b: 0, a: 1 },
        loadOp: "clear",
        storeOp: "store"
      }]
    });
    cpass.setPipeline(this.compositePipeline);
    cpass.setBindGroup(0, this.compositeBindGroup);
    cpass.draw(3);
    cpass.end();
    this.device.queue.submit([enc.finish()]);
  };

  Renderer.prototype.benchmark = async function (frames, animateSun) {
    var n = Math.max(1, Number(frames) || 30);
    this.playing = false;
    this.measuring = true;
    for (var i = 0; i < 3; i++) {
      this.render();
      await this.device.queue.onSubmittedWorkDone();
    }
    var t0 = performance.now();
    for (var f = 0; f < n; f++) {
      if (animateSun) this.updateSun(this.sunTime + f * 0.05, true);
      this.render();
      await this.device.queue.onSubmittedWorkDone();
    }
    var ms = (performance.now() - t0) / n;
    this.measuring = false;
    return {
      msPerFrame: ms,
      fps: 1000 / Math.max(ms, 0.001),
      renderW: this.renderW,
      renderH: this.renderH
    };
  };

  Renderer.prototype.zoomAt = function (clientX, clientY, delta) {
    var oldDistance = this.camera.distance;
    var nextDistance = clamp(
      oldDistance * Math.exp(delta * 0.0015), 0.02, 12
    );
    var ray = this.ray(clientX, clientY);
    if (ray && Math.abs(ray.dir[1]) > 0.0001) {
      var t = (this.camera.target[1] - ray.origin[1]) / ray.dir[1];
      if (t > 0) {
        var hit = [
          ray.origin[0] + ray.dir[0] * t,
          ray.origin[1] + ray.dir[1] * t,
          ray.origin[2] + ray.dir[2] * t
        ];
        // Pull the orbit target a fraction of the way toward the cursor so
        // wheel zoom converges on the terrain under the pointer, not the
        // screen centre.
        var shift = (1 - nextDistance / oldDistance) * 0.35;
        this.camera.target[0] += (hit[0] - this.camera.target[0]) * shift;
        this.camera.target[2] += (hit[2] - this.camera.target[2]) * shift;
        this.clampTarget();
      }
    }
    this.camera.distance = nextDistance;
    this.invalidate();
  };

  Renderer.prototype.attachInteraction = function () {
    var self = this;
    var c = this.canvas;
    var dragMode = null;
    var lastX = 0;
    var lastY = 0;
    var lastPick = 0;
    var pointers = {};
    var pinch = null;
    var pinchMidX = 0;
    var pinchMidY = 0;
    c.style.touchAction = "none";
    c.style.cursor = "grab";
    c.style.userSelect = "none";
    c.tabIndex = 0;
    c.addEventListener("pointerdown", function (e) {
      pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      var ids = Object.keys(pointers);
      if (ids.length === 2) {
        var a = pointers[ids[0]];
        var b = pointers[ids[1]];
        pinch = {
          distance: Math.max(Math.hypot(a.x - b.x, a.y - b.y), 1),
          cameraDistance: self.camera.distance
        };
        pinchMidX = (a.x + b.x) * 0.5;
        pinchMidY = (a.y + b.y) * 0.5;
        dragMode = null;
        c.style.cursor = "grabbing";
        if (e.cancelable !== false) e.preventDefault();
        return;
      }
      if (pinch) return;
      if (e.button === 2 || e.button === 1 || (e.button === 0 && e.shiftKey)) {
        dragMode = "pan";
      } else if (e.button === 0) {
        dragMode = "orbit";
      } else {
        return;
      }
      if (e.cancelable !== false) e.preventDefault();
      lastX = e.clientX;
      lastY = e.clientY;
      c.style.cursor = "grabbing";
      c.focus({ preventScroll: true });
      if (c.setPointerCapture) c.setPointerCapture(e.pointerId);
    });
    function endDrag(e) {
      delete pointers[e.pointerId];
      if (pinch && Object.keys(pointers).length < 2) pinch = null;
      dragMode = null;
      c.style.cursor = "grab";
      if (c.releasePointerCapture && e.pointerId !== undefined) {
        try { c.releasePointerCapture(e.pointerId); } catch (error) { void error; }
      }
    }
    c.addEventListener("pointerup", endDrag);
    c.addEventListener("pointercancel", endDrag);
    c.addEventListener("pointermove", function (e) {
      if (pointers[e.pointerId]) {
        pointers[e.pointerId].x = e.clientX;
        pointers[e.pointerId].y = e.clientY;
      }
      if (pinch) {
        var ids = Object.keys(pointers);
        if (ids.length >= 2) {
          var a = pointers[ids[0]];
          var b = pointers[ids[1]];
          var distance = Math.max(Math.hypot(a.x - b.x, a.y - b.y), 1);
          var midX = (a.x + b.x) * 0.5;
          var midY = (a.y + b.y) * 0.5;
          self.camera.distance = clamp(
            pinch.cameraDistance * pinch.distance / distance, 0.02, 12
          );
          self.panByPixels(midX - pinchMidX, midY - pinchMidY);
          pinchMidX = midX;
          pinchMidY = midY;
          self.invalidate();
          if (e.cancelable !== false) e.preventDefault();
          return;
        }
      }
      if (dragMode) {
        var dx = e.clientX - lastX;
        var dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        if (dragMode === "pan") {
          self.panByPixels(dx, dy);
        } else {
          self.camera.yaw += dx * 0.18;
          self.camera.pitch = clamp(self.camera.pitch + dy * 0.14, 1, 89);
          self.invalidate();
        }
      } else {
        var now = performance.now();
        if (now - lastPick > 120) {
          lastPick = now;
          self.pickAndRead(e.clientX, e.clientY);
        }
      }
    });
    c.addEventListener("wheel", function (e) {
      e.preventDefault();
      var delta = e.deltaY;
      if (e.deltaMode === 1) delta *= 16;
      else if (e.deltaMode === 2) delta *= 100;
      delta = clamp(delta, -240, 240);
      self.zoomAt(e.clientX, e.clientY, delta);
    }, { passive: false });
    c.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    c.addEventListener("keydown", function (e) {
      var key = e.key;
      var forward = 0;
      var right = 0;
      if (key === "w" || key === "W" || key === "ArrowUp") forward = 1;
      else if (key === "s" || key === "S" || key === "ArrowDown") forward = -1;
      else if (key === "a" || key === "A" || key === "ArrowLeft") right = -1;
      else if (key === "d" || key === "D" || key === "ArrowRight") right = 1;
      else if (key === "Home") {
        self.resetCamera();
        e.preventDefault();
        return;
      } else {
        return;
      }
      self.panGround(forward, right);
      e.preventDefault();
    });
    c.addEventListener("dblclick", function () {
      self.resetCamera();
    });
  };

  Renderer.prototype.clampTarget = function () {
    var aspect = this.aspect || 1;
    var maxY = Math.max(this.heightScale * 1.2, 0.05);
    this.camera.target[0] = clamp(this.camera.target[0], 0, aspect);
    this.camera.target[1] = clamp(this.camera.target[1], 0, maxY);
    this.camera.target[2] = clamp(this.camera.target[2], 0, 1);
  };

  Renderer.prototype.panByPixels = function (dx, dy) {
    var h = this.canvas.clientHeight || 600;
    var scale = 2 * this.camera.distance *
      Math.tan(45 * Math.PI / 360) / Math.max(h, 1);
    var r = this.camRight || [1, 0, 0];
    var u = this.camUp || [0, 1, 0];
    this.camera.target[0] += (-r[0] * dx + u[0] * dy) * scale;
    this.camera.target[1] += (-r[1] * dx + u[1] * dy) * scale;
    this.camera.target[2] += (-r[2] * dx + u[2] * dy) * scale;
    this.clampTarget();
    this.invalidate();
  };

  Renderer.prototype.panGround = function (forward, right) {
    var f = this.camFwd || [0, 0, -1];
    var r = this.camRight || [1, 0, 0];
    var fl = Math.hypot(f[0], f[2]) || 1;
    var rl = Math.hypot(r[0], r[2]) || 1;
    var step = this.camera.distance * 0.08;
    this.camera.target[0] += (f[0] / fl * forward + r[0] / rl * right) * step;
    this.camera.target[2] += (f[2] / fl * forward + r[2] / rl * right) * step;
    this.clampTarget();
    this.invalidate();
  };

  /** Move the camera; any of yaw, pitch, distance, target. */
  Renderer.prototype.setCamera = function (cam) {
    if (!cam) return;
    if (Number.isFinite(Number(cam.yaw))) this.camera.yaw = Number(cam.yaw);
    if (Number.isFinite(Number(cam.pitch))) this.camera.pitch = clamp(Number(cam.pitch), 1, 89);
    if (Number.isFinite(Number(cam.distance))) this.camera.distance = clamp(Number(cam.distance), 0.02, 12);
    if (cam.target && cam.target.length === 3) this.camera.target = cam.target.map(Number);
    this.invalidate();
  };

  /** Current camera, rounded, in the shape `camera =` accepts. */
  Renderer.prototype.getCamera = function () {
    var r = function (x, d) { var f = Math.pow(10, d); return Math.round(x * f) / f; };
    // Orbiting accumulates yaw without bound; report it in [-180, 180).
    var yaw = ((this.camera.yaw + 180) % 360 + 360) % 360 - 180;
    return {
      yaw: r(yaw, 1), pitch: r(this.camera.pitch, 1),
      distance: r(this.camera.distance, 3),
      target: this.camera.target.map(function (v) { return r(v, 3); })
    };
  };

  /** Water level in elevation units (from spec.elevation), or false to hide. */
  Renderer.prototype.setWater = function (level) {
    if (level === false || level === null) {
      this.waterEnabled = false;
    } else {
      var e = this.spec.elevation || {};
      var lo = Number(e.min), hi = Number(e.max);
      var n = (hi > lo) ? (Number(level) - lo) / (hi - lo) : 0;
      this.waterY = clamp(n, 0, 1);
      this.waterEnabled = true;
    }
    this.shadowDirty = true;
    this.invalidate();
  };

  Renderer.prototype.resetCamera = function () {
    var c = this.initialCamera || {
      yaw: 0, pitch: 20, distance: 1.9, target: [this.aspect * 0.5, 0.05, 0.5]
    };
    this.camera.yaw = c.yaw;
    this.camera.pitch = c.pitch;
    this.camera.distance = c.distance;
    this.camera.target = c.target.slice();
    this.invalidate();
  };

  Renderer.prototype.sampleCpu = function (u, v) {
    if (!this.heightRaw) return 0;
    var x = clamp(Math.floor(u * this.cpuWidth), 0, this.cpuWidth - 1);
    var y = clamp(Math.floor(v * this.cpuHeight), 0, this.cpuHeight - 1);
    var o = (y * this.cpuWidth + x) * 2;
    var bits = this.heightRaw[o] | (this.heightRaw[o + 1] << 8);
    return halfToFloat(bits);
  };

  Renderer.prototype.ray = function (clientX, clientY) {
    var rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    var x = ((clientX - rect.left) / rect.width) * 2 - 1;
    var y = 1 - ((clientY - rect.top) / rect.height) * 2;
    var tanHalf = Math.tan(45 * Math.PI / 360);
    var aspect = rect.width / rect.height;
    var dir = norm3(add3(
      this.camFwd || [0, 0, -1],
      add3(mul3(this.camRight || [1, 0, 0], x * tanHalf * aspect),
           mul3(this.camUp || [0, 1, 0], y * tanHalf))
    ));
    return { origin: this.camPos || [0, 0, 2], dir: dir };
  };

  Renderer.prototype.intersectBox = function (ro, rd) {
    var bmin = [0, 0, 0];
    var bmax = [this.aspect, Math.max(this.heightScale * 1.35, 0.2), 1];
    var inv = [1 / rd[0], 1 / rd[1], 1 / rd[2]];
    var t0 = [
      (bmin[0] - ro[0]) * inv[0],
      (bmin[1] - ro[1]) * inv[1],
      (bmin[2] - ro[2]) * inv[2]
    ];
    var t1 = [
      (bmax[0] - ro[0]) * inv[0],
      (bmax[1] - ro[1]) * inv[1],
      (bmax[2] - ro[2]) * inv[2]
    ];
    var tmin = [Math.min(t0[0], t1[0]), Math.min(t0[1], t1[1]), Math.min(t0[2], t1[2])];
    var tmax = [Math.max(t0[0], t1[0]), Math.max(t0[1], t1[1]), Math.max(t0[2], t1[2])];
    return [Math.max(Math.max(tmin[0], tmin[1]), tmin[2]),
            Math.min(Math.min(tmax[0], tmax[1]), tmax[2])];
  };

  Renderer.prototype.pickAndRead = function (clientX, clientY) {
    var r = this.ray(clientX, clientY);
    if (!r) return;
    var box = this.intersectBox(r.origin, r.dir);
    if (box[1] < box[0] || box[1] < 0) return;
    var start = Math.max(box[0], 0);
    var span = Math.max(box[1] - start, 0.0001);
    var steps = 160;
    var found = null;
    for (var i = 0; i < steps; i++) {
      var t = start + span * (i / steps);
      var p = add3(r.origin, mul3(r.dir, t));
      var h = this.sampleCpu(p[0] / this.aspect, p[2]) * this.heightScale;
      if (p[1] <= h) {
        found = p;
        break;
      }
    }
    if (!found) return;
    var u = clamp(found[0] / this.aspect, 0, 1);
    var v = clamp(found[2], 0, 1);
    var ext = this.spec.extent || {};
    var e = this.spec.elevation || {};
    var elev = (Number(e.min) || 0) +
      this.sampleCpu(u, v) * ((Number(e.max) || 1) - (Number(e.min) || 0));
    var x = (Number(ext.xmin) || 0) + u * ((Number(ext.xmax) || 1) - (Number(ext.xmin) || 0));
    var y = (Number(ext.ymax) || 1) - v * ((Number(ext.ymax) || 1) - (Number(ext.ymin) || 0));
    if (this.callbacks.onReadout) this.callbacks.onReadout(elev, x, y);
  };

  Renderer.prototype.destroy = function () {
    this.destroyed = true;
    if (this.raf) cancelAnimationFrame(this.raf);
    if (this.device) this.device.destroy();
  };

  global.GputracerRenderer = Renderer;
})(window);
