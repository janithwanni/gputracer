/* WGSL for the height-field renderer. Kept as strings so the widget can
 * compile them at runtime and report shader errors in the page. */
(function (global) {
  "use strict";

  var common = `
struct Uniforms {
  camPos: vec4<f32>,
  camRight: vec4<f32>,
  camUp: vec4<f32>,
  camFwd: vec4<f32>,
  sunDir: vec4<f32>,
  grid: vec4<f32>,
  water: vec4<f32>,
  shadowA: vec4<f32>,
  shadowB: vec4<f32>,
  shadowC: vec4<f32>,
  shadowD: vec4<f32>,
  bg: vec4<f32>,
  misc: vec4<f32>,
  viewProj: mat4x4<f32>,
};

@group(0) @binding(0) var<uniform> uniforms: Uniforms;
@group(0) @binding(1) var heightTex: texture_2d<f32>;
@group(0) @binding(2) var shadowTex: texture_2d<f32>;
@group(0) @binding(3) var overlayTex: texture_2d<f32>;
@group(0) @binding(4) var overlaySampler: sampler;

fn aspectRatio() -> f32 { return uniforms.grid.z; }
fn heightScale() -> f32 { return uniforms.grid.w; }

fn sampleHeight(u: f32, v: f32) -> f32 {
  let du = textureDimensions(heightTex);
  let dims = vec2<i32>(i32(du.x), i32(du.y));
  let p = vec2<i32>(
    clamp(vec2<i32>(i32(u * f32(dims.x)), i32(v * f32(dims.y))),
          vec2<i32>(0), dims - vec2<i32>(1))
  );
  return textureLoad(heightTex, p, 0).r;
}

fn terrainNormal(uv: vec2<f32>) -> vec3<f32> {
  let du = textureDimensions(heightTex);
  let dims = vec2<i32>(i32(du.x), i32(du.y));
  let px = 1.0 / f32(dims.x);
  let pz = 1.0 / f32(dims.y);
  let hl = sampleHeight(uv.x - px, uv.y);
  let hr = sampleHeight(uv.x + px, uv.y);
  let hu = sampleHeight(uv.x, uv.y - pz);
  let hd = sampleHeight(uv.x, uv.y + pz);
  let dx = (hr - hl) * heightScale() / (2.0 * px * aspectRatio());
  let dz = (hd - hu) * heightScale() / (2.0 * pz);
  return normalize(vec3<f32>(-dx, 1.0, -dz));
}

fn skyColor(dir: vec3<f32>) -> vec3<f32> {
  let up = clamp(dir.y, -1.0, 1.0);
  let zenith = vec3<f32>(0.10, 0.22, 0.40);
  let horizon = vec3<f32>(0.55, 0.64, 0.72);
  let ground = vec3<f32>(0.12, 0.14, 0.16);
  var base = mix(horizon, zenith, pow(clamp(up, 0.0, 1.0), 0.55));
  if (up < 0.0) {
    base = mix(horizon, ground, clamp(-up * 3.0, 0.0, 1.0));
  }
  let sd = max(dot(dir, uniforms.sunDir.xyz), 0.0);
  let disk = pow(sd, 1800.0) * vec3<f32>(4.0, 3.0, 1.8);
  let glow = pow(sd, 12.0) * vec3<f32>(0.35, 0.22, 0.11);
  return base + disk + glow;
}

fn paletteAt(h: f32) -> vec3<f32> {
  return textureSampleLevel(overlayTex, overlaySampler,
                            vec2<f32>(clamp(h, 0.0, 1.0), 0.5), 0.0).rgb;
}

fn overlayColor(uv: vec2<f32>, h: f32, dist: f32) -> vec3<f32> {
  if (uniforms.misc.z < 0.5) {
    return paletteAt(h);
  }
  // Labels and county borders are the point of the texture overlay; keep
  // level 0 sharp. Terrain palettes do not go through this branch.
  let lod = 0.0;
  let c = textureSampleLevel(overlayTex, overlaySampler, uv, lod);
  if (c.a < 0.02) {
    return vec3<f32>(0.10, 0.15, 0.12);
  }
  return mix(vec3<f32>(0.10, 0.15, 0.12), c.rgb, c.a);
}

fn shadowFactor(p: vec3<f32>) -> f32 {
  if (uniforms.shadowB.w < 1.0) {
    return 1.0;
  }
  let d = p - uniforms.shadowD.xyz;
  let radius = max(uniforms.shadowA.w, 0.001);
  let sx = dot(d, uniforms.shadowA.xyz) / radius;
  let sy = dot(d, uniforms.shadowB.xyz) / radius;
  let depth = dot(d, uniforms.shadowC.xyz) + radius;
  let uv = vec2<f32>(sx * 0.5 + 0.5, 0.5 - sy * 0.5);
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    return 1.0;
  }
  let res = i32(max(uniforms.shadowB.w, 1.0));
  let s = textureLoad(shadowTex,
                      vec2<i32>(clamp(vec2<i32>(i32(uv.x * f32(res)),
                                                i32(uv.y * f32(res))),
                                      vec2<i32>(0),
                                      vec2<i32>(res - 1, res - 1))),
                      0).r;
  return select(1.0, 0.48, depth > s + uniforms.shadowC.w);
}

fn ambientOcclusion(p: vec3<f32>) -> f32 {
  let uv = vec2<f32>(p.x / aspectRatio(), p.z);
  let e = 1.0 / 72.0;
  let h0 = sampleHeight(uv.x, uv.y);
  let avg = 0.25 * (
    sampleHeight(uv.x + e, uv.y) +
    sampleHeight(uv.x - e, uv.y) +
    sampleHeight(uv.x, uv.y + e) +
    sampleHeight(uv.x, uv.y - e)
  );
  let cavity = clamp((avg - h0) * 3.5, 0.0, 1.0);
  return 1.0 - 0.42 * cavity;
}

fn aces(x: vec3<f32>) -> vec3<f32> {
  let a = x * (2.51 * x + 0.03);
  let b = x * (2.43 * x + 0.59) + 0.14;
  return clamp(a / b, vec3<f32>(0.0), vec3<f32>(1.0));
}

fn terrainShade(p: vec3<f32>, normal: vec3<f32>, uv: vec2<f32>, dir: vec3<f32>) -> vec3<f32> {
  if (uniforms.bg.w > 0.5) {
    return vec3<f32>(0.35) + 0.65 * abs(normal);
  }
  let dist = length(p - uniforms.camPos.xyz);
  let h = sampleHeight(uv.x, uv.y);
  var base = overlayColor(uv, h, dist);
  let slope = 1.0 - clamp(normal.y, 0.0, 1.0);
  let rock = smoothstep(0.30, 0.72, slope);
  base = mix(base, vec3<f32>(0.46, 0.40, 0.32), rock * 0.38);
  let sunElev = uniforms.misc.x;
  let sunWarm = smoothstep(-2.0, 18.0, sunElev);
  let sunColor = mix(vec3<f32>(1.0, 0.38, 0.12),
                     vec3<f32>(1.0, 0.93, 0.78), sunWarm);
  let sunPower = 1.7 * smoothstep(-3.0, 6.0, sunElev);
  let wall = smoothstep(0.20, 0.68, normal.y);
  let ndl = max(dot(normal, uniforms.sunDir.xyz), 0.0);
  let shadow = shadowFactor(p);
  let ao = ambientOcclusion(p);
  let skyAmb = vec3<f32>(0.24, 0.30, 0.40) *
               (0.55 + 0.45 * clamp(normal.y, 0.0, 1.0));
  var color = base * (sunColor * ndl * shadow * sunPower + skyAmb * ao) *
              mix(0.45, 1.0, wall);
  let fog = 1.0 - exp(-dist * 0.12);
  color = mix(color, skyColor(dir), fog * 0.32);
  return color;
}

fn waterShade(p: vec3<f32>, dir: vec3<f32>, dist: f32) -> vec3<f32> {
  let t = uniforms.water.w;
  let n = normalize(vec3<f32>(
    sin(p.x * 37.0 + t * 0.7) * 0.035,
    1.0,
    cos(p.z * 41.0 - t * 0.5) * 0.035
  ));
  let view = normalize(uniforms.camPos.xyz - p);
  let cosTheta = clamp(dot(-dir, n), 0.0, 1.0);
  let fresnel = 0.02 + 0.98 * pow(1.0 - cosTheta, 5.0);
  var refl = reflect(dir, n);
  refl.y = abs(refl.y);
  let sky = skyColor(refl);
  let sunSpec = pow(max(dot(refl, uniforms.sunDir.xyz), 0.0), 240.0);
  let terrainHere = sampleHeight(p.x / aspectRatio(), p.z) * heightScale();
  let depth = max(uniforms.water.x * heightScale() - terrainHere, 0.0);
  let shallow = vec3<f32>(0.055, 0.16, 0.19);
  let deep = vec3<f32>(0.008, 0.035, 0.06);
  let body = mix(shallow, deep, clamp(depth * 5.0, 0.0, 1.0));
  let spec = vec3<f32>(1.0, 0.82, 0.58) * sunSpec * 2.2 *
             shadowFactor(p);
  return mix(body, sky, fresnel * 0.48) + spec * 0.75;
}

fn intersectBox(ro: vec3<f32>, rd: vec3<f32>) -> vec2<f32> {
  let bmin = vec3<f32>(0.0, 0.0, 0.0);
  let bmax = vec3<f32>(aspectRatio(),
                       max(heightScale() * 1.35, 0.2),
                       1.0);
  let inv = 1.0 / rd;
  let t0 = (bmin - ro) * inv;
  let t1 = (bmax - ro) * inv;
  let tmin = min(t0, t1);
  let tmax = max(t0, t1);
  let nearT = max(max(tmin.x, tmin.y), tmin.z);
  let farT = min(min(tmax.x, tmax.y), tmax.z);
  return vec2<f32>(nearT, farT);
}

@compute @workgroup_size(8, 8, 1)
fn shadowPass(@builtin(global_invocation_id) gid: vec3<u32>) {
  let res = i32(max(uniforms.shadowB.w, 1.0));
  if (i32(gid.x) >= res || i32(gid.y) >= res) { return; }
  let ndc = ((vec2<f32>(f32(gid.x), f32(gid.y)) + 0.5) /
             f32(res)) * 2.0 - 1.0;
  let radius = uniforms.shadowA.w;
  let origin = uniforms.shadowD.xyz +
               uniforms.shadowA.xyz * ndc.x * radius +
               uniforms.shadowB.xyz * ndc.y * radius -
               uniforms.shadowC.xyz * radius;
  let dir = uniforms.shadowC.xyz;
  let span = radius * 2.0;
  let steps = i32(uniforms.misc.w);
  var hit = 1000000.0;
  var t = 0.0;
  for (var i = 0; i < steps; i = i + 1) {
    let p = origin + dir * t;
    let h = sampleHeight(p.x / aspectRatio(), p.z) * heightScale();
    if (p.y <= h) {
      hit = t;
      break;
    }
    t = t + span / f32(steps);
  }
  textureStore(shadowOut, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(hit, 0.0, 0.0, 1.0));
}
`;

  var shadowStart = common.indexOf("@compute @workgroup_size(8, 8, 1)\nfn shadowPass");
  var base = common.slice(0, shadowStart);
  var shadowEntry = common.slice(shadowStart);

  var rasterTerrain = base + `
struct VIn {
  @location(0) local: vec2<f32>,
  @location(1) skirt: f32,
  @location(2) origin: vec2<f32>,
  @location(3) span: vec2<f32>,
  @location(4) edge: vec4<f32>,
};

struct VOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
  @location(1) world: vec3<f32>,
};

@vertex
fn vs(in: VIn) -> VOut {
  // Every tile shares the same piecewise-linear boundary, sampled at the
  // coarsest LOD (8 texels). Interior vertices keep their own LOD. This lets
  // neighbouring tiles use different LODs without T-junction cracks, while
  // still giving the interior its full detail.
  let local = in.local;
  let uv = in.origin + local * in.span;
  let dims = vec2<i32>(textureDimensions(heightTex));
  let eps = 0.0001;
  let onX = local.x < eps || local.x > 1.0 - eps;
  let onZ = local.y < eps || local.y > 1.0 - eps;
  var h: f32;
  if (onX || onZ) {
    var eLod = in.edge.x;
    if (onX) {
      eLod = select(in.edge.x, in.edge.y, local.x > 0.5);
    } else {
      eLod = select(in.edge.z, in.edge.w, local.y > 0.5);
    }
    let segTexels = exp2(eLod);
    let t = select(local.x, local.y, onX) * 128.0;
    let seg = floor(t / segTexels);
    let f = (t - seg * segTexels) / segTexels;
    var uv0: vec2<f32>;
    var uv1: vec2<f32>;
    if (onX) {
      let u = select(in.origin.x, in.origin.x + in.span.x, local.x > 0.5);
      let v0 = in.origin.y + (seg * segTexels / 128.0) * in.span.y;
      uv0 = vec2<f32>(u, v0);
      uv1 = vec2<f32>(u, v0 + (segTexels / 128.0) * in.span.y);
    } else {
      let v = select(in.origin.y, in.origin.y + in.span.y, local.y > 0.5);
      let u0 = in.origin.x + (seg * segTexels / 128.0) * in.span.x;
      uv0 = vec2<f32>(u0, v);
      uv1 = vec2<f32>(u0 + (segTexels / 128.0) * in.span.x, v);
    }
    let t0 = clamp(vec2<i32>(uv0 * vec2<f32>(dims)),
                   vec2<i32>(0), dims - vec2<i32>(1));
    let t1 = clamp(vec2<i32>(uv1 * vec2<f32>(dims)),
                   vec2<i32>(0), dims - vec2<i32>(1));
    h = mix(textureLoad(heightTex, t0, 0).r,
            textureLoad(heightTex, t1, 0).r, f);
  } else {
    let texel = clamp(vec2<i32>(uv * vec2<f32>(dims)),
                      vec2<i32>(0), dims - vec2<i32>(1));
    h = textureLoad(heightTex, texel, 0).r;
  }
  let drop = in.skirt * uniforms.grid.w * 0.03;
  let world = vec3<f32>(uv.x * aspectRatio(), h * heightScale() - drop, uv.y);
  var out: VOut;
  out.pos = uniforms.viewProj * vec4<f32>(world, 1.0);
  out.uv = uv;
  out.world = world;
  return out;
}

@fragment
fn fs(in: VOut) -> @location(0) vec4<f32> {
  let uv = in.uv;
  let normal = terrainNormal(uv);
  let dir = normalize(in.world - uniforms.camPos.xyz);
  let color = terrainShade(in.world, normal, uv, dir);
  return vec4<f32>(color, 1.0);
}
`;

  var rasterSky = `
struct SkyUniforms {
  camPos: vec4<f32>,
  camRight: vec4<f32>,
  camUp: vec4<f32>,
  camFwd: vec4<f32>,
  sunDir: vec4<f32>,
  grid: vec4<f32>,
  water: vec4<f32>,
  shadowA: vec4<f32>,
  shadowB: vec4<f32>,
  shadowC: vec4<f32>,
  shadowD: vec4<f32>,
  bg: vec4<f32>,
  misc: vec4<f32>,
};

@group(0) @binding(0) var<uniform> uniforms: SkyUniforms;

fn skyColor(dir: vec3<f32>) -> vec3<f32> {
  let up = clamp(dir.y, -1.0, 1.0);
  let zenith = vec3<f32>(0.10, 0.22, 0.40);
  let horizon = vec3<f32>(0.55, 0.64, 0.72);
  let ground = vec3<f32>(0.12, 0.14, 0.16);
  var base = mix(horizon, zenith, pow(clamp(up, 0.0, 1.0), 0.55));
  if (up < 0.0) {
    base = mix(horizon, ground, clamp(-up * 3.0, 0.0, 1.0));
  }
  let sd = max(dot(dir, uniforms.sunDir.xyz), 0.0);
  let disk = pow(sd, 1800.0) * vec3<f32>(4.0, 3.0, 1.8);
  let glow = pow(sd, 12.0) * vec3<f32>(0.35, 0.22, 0.11);
  return base + disk + glow;
}

struct VOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) ndc: vec2<f32>,
};

@vertex
fn vs(@builtin(vertex_index) index: u32) -> VOut {
  var p = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>(3.0, -1.0),
    vec2<f32>(-1.0, 3.0)
  );
  var out: VOut;
  out.pos = vec4<f32>(p[index], 0.0, 1.0);
  out.ndc = p[index];
  return out;
}

@fragment
fn fs(in: VOut) -> @location(0) vec4<f32> {
  let tanHalf = tan(radians(45.0) * 0.5);
  let screenAspect = uniforms.grid.x / max(uniforms.grid.y, 1.0);
  let dir = normalize(
    uniforms.camFwd.xyz +
    uniforms.camRight.xyz * in.ndc.x * tanHalf * screenAspect +
    uniforms.camUp.xyz * in.ndc.y * tanHalf
  );
  return vec4<f32>(skyColor(dir), 1.0);
}
`;

  var rasterWater = base + `
struct VOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) world: vec3<f32>,
};

@vertex
fn vs(@location(0) xz: vec2<f32>) -> VOut {
  let world = vec3<f32>(xz.x * aspectRatio(), uniforms.water.x * heightScale(), xz.y);
  var out: VOut;
  out.pos = uniforms.viewProj * vec4<f32>(world, 1.0);
  out.world = world;
  return out;
}

@fragment
fn fs(in: VOut) -> @location(0) vec4<f32> {
  let dir = normalize(in.world - uniforms.camPos.xyz);
  let dist = length(in.world - uniforms.camPos.xyz);
  return vec4<f32>(waterShade(in.world, dir, dist), 1.0);
}
`;

  var maxMip = `
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var dst: texture_storage_2d<r32float, write>;

@compute @workgroup_size(8, 8, 1)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let dims = textureDimensions(dst);
  if (gid.x >= dims.x || gid.y >= dims.y) { return; }
  let s = vec2<i32>(i32(gid.x) * 2, i32(gid.y) * 2);
  let su = textureDimensions(src);
  let sd = vec2<i32>(i32(su.x), i32(su.y));
  let a = textureLoad(src, min(s, sd - vec2<i32>(1)), 0).r;
  let b = textureLoad(src, min(s + vec2<i32>(1, 0), sd - vec2<i32>(1)), 0).r;
  let c = textureLoad(src, min(s + vec2<i32>(0, 1), sd - vec2<i32>(1)), 0).r;
  let d = textureLoad(src, min(s + vec2<i32>(1, 1), sd - vec2<i32>(1)), 0).r;
  textureStore(dst, vec2<i32>(i32(gid.x), i32(gid.y)),
               vec4<f32>(max(max(a, b), max(c, d)), 0.0, 0.0, 1.0));
}
`;

  var overlayMip = `
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var dst: texture_storage_2d<rgba8unorm, write>;

@compute @workgroup_size(8, 8, 1)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let dims = textureDimensions(dst);
  if (gid.x >= dims.x || gid.y >= dims.y) { return; }
  let s = vec2<i32>(i32(gid.x) * 2, i32(gid.y) * 2);
  let su = textureDimensions(src);
  let sd = vec2<i32>(i32(su.x), i32(su.y));
  let one = vec2<i32>(1);
  let a = textureLoad(src, min(s, sd - one), 0);
  let b = textureLoad(src, min(s + vec2<i32>(1, 0), sd - one), 0);
  let c = textureLoad(src, min(s + vec2<i32>(0, 1), sd - one), 0);
  let d = textureLoad(src, min(s + one, sd - one), 0);
  textureStore(dst, vec2<i32>(i32(gid.x), i32(gid.y)), (a + b + c + d) * 0.25);
}
`;

  var composite = `
struct VOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@group(0) @binding(0) var hdr: texture_2d<f32>;
@group(0) @binding(1) var<uniform> params: vec4<f32>;

@vertex
fn vs(@builtin(vertex_index) index: u32) -> VOut {
  var p = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>(3.0, -1.0),
    vec2<f32>(-1.0, 3.0)
  );
  var out: VOut;
  out.pos = vec4<f32>(p[index], 0.0, 1.0);
  // WebGPU NDC +y is the top of the framebuffer, while texture row 0 is
  // also the top. NDC -1 therefore maps to v=1, not v=0.
  out.uv = vec2<f32>(p[index].x * 0.5 + 0.5, 0.5 - p[index].y * 0.5);
  return out;
}

fn aces(x: vec3<f32>) -> vec3<f32> {
  let a = x * (2.51 * x + 0.03);
  let b = x * (2.43 * x + 0.59) + 0.14;
  return clamp(a / b, vec3<f32>(0.0), vec3<f32>(1.0));
}

fn hash12(p: vec2<f32>) -> f32 {
  var p3 = fract(vec3<f32>(p.xyx) * 0.1031);
  p3 = p3 + dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

@fragment
fn fs(in: VOut) -> @location(0) vec4<f32> {
  let du = textureDimensions(hdr);
  let dims = vec2<i32>(i32(du.x), i32(du.y));
  let pix = vec2<i32>(clamp(vec2<i32>(i32(in.uv.x * f32(dims.x)),
                                       i32(in.uv.y * f32(dims.y))),
                            vec2<i32>(0), dims - vec2<i32>(1)));
  let hdrColor = textureLoad(hdr, pix, 0).rgb;
  var c = aces(hdrColor * params.x);
  let q = in.uv - 0.5;
  let vig = 1.0 - 0.22 * dot(q, q);
  c = c * vig;
  c = pow(c, vec3<f32>(1.0 / 2.2));
  let dither = (hash12(in.uv * vec2<f32>(dims)) - 0.5) / 255.0;
  c = clamp(c + dither, vec3<f32>(0.0), vec3<f32>(1.0));
  return vec4<f32>(c, 1.0);
}
`;

  global.GputracerShaders = {
    shadow: base +
      "\n@group(0) @binding(5) var shadowOut: texture_storage_2d<r32float, write>;\n" +
      shadowEntry,
    rasterTerrain: rasterTerrain,
    rasterSky: rasterSky,
    rasterWater: rasterWater,
    maxMip: maxMip,
    overlayMip: overlayMip,
    composite: composite
  };
})(window);
