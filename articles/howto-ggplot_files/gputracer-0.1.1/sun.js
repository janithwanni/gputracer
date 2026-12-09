/* Solar-path interpolation. The path is precomputed by R; this file only
 * interpolates, formats and converts it to a world-space direction. */
(function (global) {
  "use strict";

  function clamp(x, lo, hi) {
    return Math.max(lo, Math.min(hi, x));
  }

  function solarAt(spec, time) {
    var sun = spec.sun || {};
    if (sun.mode === "fixed") {
      return {
        azimuth: Number(sun.azimuth) || 0,
        elevation: Number(sun.elevation) || 0,
        time: Number(sun.time) || 0
      };
    }
    var path = sun.path || { t: [], az: [], el: [] };
    var t = path.t || [];
    var az = path.az || [];
    var el = path.el || [];
    if (!t.length) {
      return { azimuth: 180, elevation: 35, time: time };
    }
    var daylight = sun.daylight || [t[0], t[t.length - 1]];
    var q = clamp(Number(time), daylight[0], daylight[1]);
    if (q <= t[0]) {
      return { azimuth: az[0], elevation: el[0], time: t[0] };
    }
    if (q >= t[t.length - 1]) {
      return {
        azimuth: az[az.length - 1],
        elevation: el[el.length - 1],
        time: t[t.length - 1]
      };
    }
    var lo = 0;
    var hi = t.length - 1;
    while (hi - lo > 1) {
      var mid = (lo + hi) >> 1;
      if (t[mid] <= q) lo = mid;
      else hi = mid;
    }
    var f = (q - t[lo]) / (t[hi] - t[lo] || 1);
    return {
      azimuth: az[lo] + (az[hi] - az[lo]) * f,
      elevation: el[lo] + (el[hi] - el[lo]) * f,
      time: q
    };
  }

  function direction(azimuth, elevation) {
    var az = azimuth * Math.PI / 180;
    var el = elevation * Math.PI / 180;
    var ce = Math.cos(el);
    return [Math.sin(az) * ce, Math.sin(el), -Math.cos(az) * ce];
  }

  function formatTime(time) {
    var t = ((Number(time) % 24) + 24) % 24;
    var h = Math.floor(t);
    var m = Math.round((t - h) * 60);
    if (m === 60) {
      h = (h + 1) % 24;
      m = 0;
    }
    return String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0");
  }

  global.GputracerSun = {
    solarAt: solarAt,
    direction: direction,
    formatTime: formatTime,
    clamp: clamp
  };
})(window);
