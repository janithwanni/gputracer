/* htmlwidgets binding for the WebGPU terrain renderer. */
(function () {
  "use strict";

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function fmtTime(t) {
    return window.GputracerSun ? window.GputracerSun.formatTime(t) : String(t);
  }

  // Live widgets by element id, for gputracer_update() in Shiny.
  var registry = {};
  // Messages for widgets that do not exist yet: htmlwidgets creates a Shiny
  // widget on its first renderValue, which can come after the server's first
  // gputracer_update() call.
  var early = {};
  if (window.Shiny && window.Shiny.addCustomMessageHandler) {
    window.Shiny.addCustomMessageHandler("gputracer-update", function (msg) {
      var w = registry[msg.id];
      if (w) {
        w.update(msg);
      } else {
        var list = early[msg.id] || (early[msg.id] = []);
        if (list.length < 50) list.push(msg);
      }
    });
  }

  // How to turn WebGPU on, for the browser in use.
  function webgpuHelp() {
    var ua = navigator.userAgent;
    if (!window.isSecureContext) {
      return "WebGPU needs a secure context: open the page over https:// or http://localhost, not file://.";
    }
    if (/Firefox\//.test(ua)) return "In Firefox, enable dom.webgpu.enabled in about:config (Firefox 141+ has it on by default on Windows).";
    if (/Version\/\d+.*Safari/.test(ua) && !/Chrome/.test(ua)) return "Safari needs version 18 or later (macOS Sequoia / iOS 18); on Safari 17 enable WebGPU under Develop > Feature Flags.";
    if (/Chrome\//.test(ua)) return "Update Chrome/Edge to 113 or later. On Linux, start it with --enable-unsafe-webgpu; check chrome://gpu for 'WebGPU: Hardware accelerated'.";
    return "Use Chrome or Edge 113+, or Safari 18+.";
  }

  HTMLWidgets.widget({
    name: "gputracer",
    type: "output",

    factory: function (root, width, height) {
      root.classList.add("gputracer-widget");
      root.style.width = "100%";
      root.style.height = "100%";

      var canvas = el("canvas", "gputracer-canvas");
      canvas.setAttribute("role", "img");
      canvas.tabIndex = 0;
      root.appendChild(canvas);

      var fallback = el("img", "gputracer-fallback");
      fallback.alt = "";
      fallback.hidden = true;
      root.appendChild(fallback);

      var status = el("div", "gputracer-status", "Starting WebGPU…");
      root.appendChild(status);

      var readout = el("div", "gputracer-readout");
      readout.hidden = true;
      root.appendChild(readout);

      var debug = el("div", "gputracer-debug");
      debug.hidden = true;
      root.appendChild(debug);

      var controls = el("div", "gputracer-controls");
      var play = el("button", "", "Play");
      play.type = "button";
      play.setAttribute("aria-label", "Play or pause the sun");
      var slider = el("input", "gputracer-time-input");
      slider.type = "range";
      slider.setAttribute("aria-label", "Time of day");
      var timeLabel = el("output", "gputracer-time", "18:00");
      var reset = el("button", "", "Reset view");
      reset.type = "button";
      controls.appendChild(play);
      controls.appendChild(slider);
      controls.appendChild(timeLabel);
      controls.appendChild(reset);
      root.appendChild(controls);

      var toolbar = el("div", "gputracer-toolbar");
      function toolButton(label, aria) {
        var b = el("button", "", label);
        b.type = "button";
        b.setAttribute("aria-label", aria || label);
        toolbar.appendChild(b);
        return b;
      }
      var helpButton = toolButton("?", "Show controls help");
      var fullButton = toolButton("Full", "Toggle fullscreen");
      var saveButton = toolButton("PNG", "Download the current view as a PNG");
      var camButton = toolButton("Camera", "Copy the current camera as R code");
      root.appendChild(toolbar);

      var help = el("div", "gputracer-help");
      help.hidden = true;
      help.appendChild(el("strong", "", "Controls"));
      help.appendChild(el("div", "", "Drag to orbit. Right-drag or Shift-drag to pan. Scroll or pinch to zoom. WASD / arrow keys move. Home resets the view."));
      help.appendChild(el("div", "", "Rendering uses WebGPU. If the view stays blank, update Chrome, Edge, or Safari 18+ and enable hardware acceleration."));
      var helpClose = el("button", "", "Close");
      helpClose.type = "button";
      help.appendChild(helpClose);
      root.appendChild(help);

      var state = {
        initialized: false,
        pending: [],
        renderer: null,
        width: Math.max(2, width || 960),
        height: Math.max(2, height || 600),
        frames: 0,
        lastFps: performance.now(),
        fps: 0,
        spec: null,
        error: null
      };

      function showError(message) {
        state.error = message;
        status.textContent = message;
        status.hidden = false;
        controls.hidden = true;
      }

      function resizeNow() {
        var rect = root.getBoundingClientRect();
        if (state.renderer && rect.width > 1 && rect.height > 1) {
          state.renderer.resize(rect.width, rect.height);
        }
      }

      function setupControls(spec) {
        var sun = spec.sun || {};
        if (sun.mode === "fixed") {
          controls.hidden = true;
          return;
        }
        var d = sun.daylight || [0, 24];
        slider.min = String(d[0]);
        slider.max = String(d[1]);
        slider.step = "0.05";
        slider.value = String(sun.time);
        timeLabel.textContent = fmtTime(sun.time);
        controls.hidden = false;
        play.textContent = state.renderer && state.renderer.playing ? "Pause" : "Play";
      }

      function updateTime(t) {
        if (!state.spec) return;
        var d = (state.spec.sun && state.spec.sun.daylight) || [0, 24];
        var v = Math.max(d[0], Math.min(d[1], t));
        slider.value = String(v);
        timeLabel.textContent = fmtTime(v);
      }

      // Report the camera to Shiny (input$<id>_camera) once it stops moving.
      var lastCam = "";
      var camTimer = null;
      function reportCamera() {
        if (!state.renderer || !window.Shiny || !window.Shiny.setInputValue || !root.id) return;
        var cam = state.renderer.getCamera();
        var key = JSON.stringify(cam);
        if (key === lastCam) return;
        clearTimeout(camTimer);
        camTimer = setTimeout(function () {
          lastCam = key;
          window.Shiny.setInputValue(root.id + "_camera", cam);
        }, 300);
      }

      function cameraCode() {
        var c = state.renderer.getCamera();
        return "camera = list(yaw = " + c.yaw + ", pitch = " + c.pitch + ", distance = " + c.distance +
          ", target = c(" + c.target.join(", ") + "))";
      }

      function onFrame() {
        reportCamera();
        state.frames += 1;
        var now = performance.now();
        if (now - state.lastFps > 650) {
          state.fps = state.frames * 1000 / (now - state.lastFps);
          state.frames = 0;
          state.lastFps = now;
          if (state.spec && state.spec.debug) {
            var r = state.renderer;
            debug.textContent = "WebGPU  " + Math.round(state.fps) + " fps  " +
              state.renderer.renderW + "×" + state.renderer.renderH + "\n" +
              "sun " + fmtTime(r.sunTime) + "  elev " + r.sunElevation.toFixed(1) + "°\n" +
              "cam yaw " + r.camera.yaw.toFixed(0) + "  pitch " + r.camera.pitch.toFixed(0);
            debug.hidden = false;
          }
        }
      }

      function attach(spec) {
        state.spec = spec;
        state.error = null;
        status.hidden = false;
        status.textContent = "Starting WebGPU…";
        fallback.hidden = true;
        readout.hidden = true;
        debug.hidden = !spec.debug;

        if (spec.preview && spec.preview.data) {
          fallback.src = spec.preview.data;
          fallback.alt = spec.ariaLabel || "3D terrain preview";
        }

        if (!navigator.gpu) {
          fallback.hidden = false;
          canvas.hidden = true;
          showError("This view needs WebGPU, so a static preview is shown instead. " + webgpuHelp());
          return;
        }

        var renderer = new window.GputracerRenderer(canvas, spec, {
          onTime: updateTime,
          onFrame: onFrame,
          onReadout: function (text) {
            readout.textContent = text || "";
            readout.hidden = !text;
          },
          onError: function (message) {
            canvas.hidden = true;
            showError(message);
          },
          onProgress: function (stage, loaded, total) {
            if (state.initialized) return;
            status.hidden = false;
            if (stage === "fetch") {
              if (total > 0) {
                var pct = Math.min(100, Math.round(loaded * 100 / total));
                status.textContent = "Loading terrain… " + pct + "%";
              } else {
                status.textContent = "Loading terrain…";
              }
            } else if (stage === "gunzip") {
              status.textContent = "Decompressing terrain…";
            } else if (stage === "decode") {
              status.textContent = "Decoding terrain…";
            }
          }
        });
        state.renderer = renderer;
        setupControls(spec);
        renderer.resize(state.width, state.height);
        renderer.init().then(function () {
          state.initialized = true;
          status.hidden = true;
          fallback.hidden = true;
          canvas.hidden = false;
          setupControls(spec);
          // Apply gputracer_update() messages that arrived while starting up
          // (Shiny observers usually fire before WebGPU is ready).
          var queued = state.pending.splice(0);
          for (var q = 0; q < queued.length; q++) api.update(queued[q]);
        }).catch(function (err) {
          console.error(err);
          fallback.hidden = false;
          canvas.hidden = true;
          showError("WebGPU could not start [" + (state.renderer && state.renderer.stage) + "]: " +
                    (err && err.message ? err.message : err) +
                    " A static preview is shown instead.");
        });
      }

      play.addEventListener("click", function () {
        if (!state.renderer || state.renderer.spec.sun.mode === "fixed") return;
        state.renderer.setPlaying(!state.renderer.playing);
        play.textContent = state.renderer.playing ? "Pause" : "Play";
      });

      slider.addEventListener("input", function () {
        if (!state.renderer) return;
        state.renderer.setSunTime(parseFloat(slider.value));
        timeLabel.textContent = fmtTime(parseFloat(slider.value));
      });

      reset.addEventListener("click", function () {
        if (state.renderer) state.renderer.resetCamera();
      });

      helpButton.addEventListener("click", function () {
        help.hidden = !help.hidden;
        helpButton.setAttribute("aria-expanded", help.hidden ? "false" : "true");
      });
      helpClose.addEventListener("click", function () { help.hidden = true; });

      fullButton.addEventListener("click", function () {
        if (document.fullscreenElement) {
          document.exitFullscreen();
        } else if (root.requestFullscreen) {
          root.requestFullscreen().catch(function () { /* ignored */ });
        }
      });
      document.addEventListener("fullscreenchange", function () {
        setTimeout(resizeNow, 60);
      });

      camButton.addEventListener("click", function () {
        if (!state.renderer) return;
        var code = cameraCode();
        var done = function () {
          camButton.textContent = "Copied";
          setTimeout(function () { camButton.textContent = "Camera"; }, 1400);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(code).then(done, function () { window.prompt("Camera:", code); });
        } else {
          window.prompt("Camera:", code);
        }
      });

      saveButton.addEventListener("click", function () {
        if (!state.renderer || !state.renderer.terrainBindGroup) return;
        saveButton.disabled = true;
        state.renderer.render();
        state.renderer.device.queue.onSubmittedWorkDone().then(function () {
          canvas.toBlob(function (blob) {
            saveButton.disabled = false;
            if (!blob) return;
            var a = document.createElement("a");
            a.href = URL.createObjectURL(blob);
            a.download = "gputracer.png";
            document.body.appendChild(a);
            a.click();
            setTimeout(function () {
              URL.revokeObjectURL(a.href);
              a.remove();
            }, 1000);
          }, "image/png");
        }).catch(function () { saveButton.disabled = false; });
      });

      var api = {
        update: function (msg) {
          var r = state.renderer;
          if (!r || !state.initialized) {
            if (state.pending.length < 50) state.pending.push(msg);
            return;
          }
          if (msg.camera) r.setCamera(msg.camera);
          if (msg.resetCamera) r.resetCamera();
          if (msg.time !== undefined) r.setSunTime(msg.time);
          if (msg.playing !== undefined) {
            r.setPlaying(msg.playing);
            play.textContent = r.playing ? "Pause" : "Play";
          }
          if (msg.water !== undefined) r.setWater(msg.water);
        }
      };
      if (root.id) {
        registry[root.id] = api;
        if (early[root.id]) {
          state.pending = state.pending.concat(early[root.id]);
          delete early[root.id];
        }
      }

      return {
        update: api.update,
        renderValue: function (x) {
          if (state.renderer) {
            state.renderer.destroy();
            state.renderer = null;
          }
          state.initialized = false;   // queue updates until the new renderer is ready
          canvas.hidden = false;
          var spec = x && x.spec ? x.spec : null;
          if (spec && /[?&](profile|perf)=1/.test(window.location.search)) {
            spec.profile = true;
          }
          if (spec) {
            var q = (window.location.search.match(/[?&]quality=(performance|balanced|high)/) || [])[1];
            if (q) spec.quality = q;
          }
          if (!spec) {
            showError("This widget has no gputracer spec.");
            return;
          }
          attach(spec);
        },
        resize: function (w, h) {
          state.width = Math.max(2, w || state.width);
          state.height = Math.max(2, h || state.height);
          if (state.renderer) state.renderer.resize(state.width, state.height);
        },
        destroy: function () {
          if (root.id) delete registry[root.id];
          if (state.renderer) {
            state.renderer.destroy();
            state.renderer = null;
          }
        }
      };
    }
  });
})();
