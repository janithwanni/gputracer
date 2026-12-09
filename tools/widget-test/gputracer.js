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

      function onFrame() {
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
          showError("This view needs WebGPU. Use Chrome, Edge, or Safari 18+ with WebGPU enabled. The static preview is shown instead.");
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

      return {
        renderValue: function (x) {
          if (state.renderer) {
            state.renderer.destroy();
            state.renderer = null;
          }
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
          if (state.renderer) {
            state.renderer.destroy();
            state.renderer = null;
          }
        }
      };
    }
  });
})();
