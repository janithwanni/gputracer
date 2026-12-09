# How gputracer works

This vignette is for readers who want to know what happens between
`gputracer(dem)` and the picture: contributors, people debugging a map,
and anyone deciding whether the approach fits their data. It covers the
split between R and the browser, the spec that connects them, the
renderer’s frame loop, and the design decisions behind each part.

## The idea in one paragraph

A digital elevation model is already a 2D array. Instead of turning it
into a 3D mesh in R (tens of megabytes for a 1024 × 1024 grid) and
shipping that, gputracer ships the array itself, compressed to about 1.4
MB, and lets the browser’s GPU build the mesh on the fly. R does
everything that needs R (reading rasters, reprojecting, plotting `sf`
and `ggplot2` layers, solar geometry); the browser does everything that
needs a GPU (geometry, shading, shadows, interaction). The two halves
talk through one JSON object, the **spec**.

## The pipeline

    R  ─────────────────────────────────────────────────────────────────────────
     gputracer(x, ...)                    S3 method per input class
       │  matrix / SpatRaster / RasterLayer / sf / ggplot
       ▼
     grid = list(matrix, extent, nrow, ncol)          R/grid.R, gputracer-sf.R,
       │                                              gputracer-gg.R
       ▼
     .gp_spec_from_grid()                             R/gputracer.R
       ├─ validate arguments                          R/utils.R
       ├─ normalise heights to 0-1, encode f16,       R/utils.R
       │  gzip, base64            (or write a side file: R/height-asset.R)
       ├─ colour overlay PNG (palette, texture, plot) R/overlay.R
       ├─ solar path for the place and date           R/sun.R
       └─ static preview PNG (no-WebGPU fallback)     R/utils.R
       ▼
     htmlwidgets::createWidget("gputracer", list(spec = spec))
    ───────────────────────────── HTML page ──────────────────────────────────────
    Browser
     gputracer.js       widget binding: DOM, controls, Shiny messages
       ▼
     renderer.js        Renderer: decode, upload textures, build pipelines,
       │                LOD tiles, camera, frame loop
       ├─ shaders.js    WGSL: terrain, water, sky, shadow, composite
       └─ sun.js        interpolate the solar path for the slider time
       ▼
     WebGPU canvas

Each box is small enough to read in one sitting. The R side is about
1,600 lines; the browser side about 2,800, half of it the renderer.

## The R side

### One grid shape for every input

Every method reduces its input to the same list:

``` r
g <- gputracer:::.gp_matrix_grid(volcano)
str(g, max.level = 1)
#> List of 4
#>  $ matrix: num [1:87, 1:61] 100 101 102 103 104 105 105 106 107 108 ...
#>  $ extent:List of 6
#>  $ nrow  : int 87
#>  $ ncol  : int 61
str(g$extent)
#> List of 6
#>  $ xmin      : num 0
#>  $ xmax      : int 61
#>  $ ymin      : num 0
#>  $ ymax      : int 87
#>  $ crs       : chr NA
#>  $ geographic: logi FALSE
```

- **Matrices** are used as they are. Row 1 is north. Without an extent,
  each cell is one unit square, so the aspect ratio follows the matrix
  shape.
- **Rasters** are resampled with
  [`terra::resample()`](https://rspatial.github.io/terra/reference/resample.html)
  so the longer edge is at most `max_resolution`, and the extent and CRS
  are kept.
- **`sf` polygons** are reprojected (to a local UTM zone if they are in
  longitude/latitude), rasterised with
  [`terra::rasterize()`](https://rspatial.github.io/terra/reference/rasterize.html)
  taking the maximum height per cell, and drawn with
  [`plot()`](https://rdrr.io/r/graphics/plot.default.html) into a PNG
  for the colour overlay, together with borders and labels.
- **`ggplot` objects** go through
  `rayshader::plot_gg(save_height_matrix = TRUE)`, which already knows
  how to turn a plot’s fill into heights. The same plot, stripped of
  axes and legend, is drawn to a PNG for the overlay.

Because every method ends at `.gp_spec_from_grid()`, a new input type
only has to produce a grid (and optionally an overlay).

### Heights: normalised, half-precision, compressed

The grid is normalised to 0–1 using its finite range, so the browser
never needs to know the units. Missing values become 0 (the lowest
elevation). The 0–1 values are encoded as IEEE 754 half floats (2 bytes
per cell). Half precision gives about 3 significant digits, which is 0.1
m of resolution over 100 m of relief. That is invisible at screen
resolution, and the GPU can sample it natively as an `r16float` texture.
The bytes are gzip-compressed and base64-encoded into the spec:

``` r
w <- gputracer(volcano, water = FALSE)
h <- w$x$spec$height
c(cells = h$ncol * h$nrow, f16_bytes = h$byteLength,
  base64_chars = nchar(h$data))
#>        cells    f16_bytes base64_chars 
#>         5307        10614         4700
```

For big grids, embedding stops being sensible: an 8192 × 8192 grid is
about 134 MB of f16 before compression.
[`write_height_asset()`](https://janithwanni.github.io/gputracer/reference/write_height_asset.md)
(or `height_file =`) writes the same bytes to a `.f16.gz` file plus a
`.json` sidecar with the grid size and elevation range. The spec then
carries a URL instead of data, and the browser fetches the file with
progress reporting. R checks the sidecar against the grid, and the
browser checks that the byte count is exactly `ncol × nrow × 2`. Without
these checks, a mismatched asset would be drawn with the wrong row
stride.

### Colour: an overlay texture

Colour is separate from height. It is one of:

- a **palette**: a 256 × 1 PNG lookup table indexed by normalised
  height;
- a **texture**: any image (aerial photo, hillshade, `sf` or `ggplot`
  drawing) stretched over the extent.

Keeping colour as an image means anything R can draw can be draped on
the terrain, without the renderer knowing about polygons, labels or
legends.

### Sun: computed in R, interpolated in the browser

`R/sun.R` computes the sun’s azimuth and elevation every 15 minutes
between sunrise and sunset for the map’s centre and `day_of_year`
(Cooper’s declination approximation, accurate to about a degree). Times
are local **solar** time (12 = solar noon), so neither side needs a time
zone database. The browser linearly interpolates this table as the
slider moves. With no CRS, a synthetic 06:00–20:00 arc is used; with
`sun_azimuth` and `sun_elevation`, the sun is fixed and the slider is
hidden.

### The spec

Everything the browser needs is in one list (shown here with the long
strings shortened):

``` r
s <- w$x$spec
s$height$data <- "<base64>"
s$overlay$data <- s$preview$data <- "<png data URI>"
s$sun$path <- "<15-minute table>"
str(s, max.level = 1, give.attr = FALSE)
#> List of 20
#>  $ version     : int 1
#>  $ kind        : chr "terrain"
#>  $ generator   : chr "gputracer 0.1.1"
#>  $ width       : int 61
#>  $ aspect      : num 0.701
#>  $ height      :List of 6
#>  $ extent      :List of 6
#>  $ heightScale : num 0.15
#>  $ exaggeration: num 1
#>  $ elevation   :List of 4
#>  $ water       :List of 5
#>  $ sun         :List of 8
#>  $ overlay     :List of 5
#>  $ palette     : chr "natural"
#>  $ quality     : chr "balanced"
#>  $ camera      :List of 4
#>  $ background  : chr "#0b1020"
#>  $ ariaLabel   : chr "Interactive 3D map"
#>  $ debug       : logi FALSE
#>  $ preview     :List of 2
```

The spec has a `version` field. New fields should be optional with
defaults in the renderer, so older pages keep working.

## The browser side

### Widget binding (`gputracer.js`)

`HTMLWidgets.widget()` creates the canvas, the controls (Play, time
slider, Reset view), the toolbar (help, fullscreen, PNG, Camera), a
status line and the fallback image. It then constructs a `Renderer` and
wires callbacks for progress, errors, frame timing and the time readout.

It also handles Shiny:

- a `gputracer-update` custom message, sent by
  [`gputracer_update()`](https://janithwanni.github.io/gputracer/reference/gputracerProxy.md),
  is routed by element id to the live widget, which calls
  `setSunTime()`, `setPlaying()`, `setCamera()`, `setWater()` or
  `resetCamera()`;
- when the camera stops moving for 300 ms, the binding sets
  `input$<outputId>_camera`.

If WebGPU is unavailable or initialisation fails, the binding shows the
R preview PNG and a message tailored to the browser (`webgpuHelp()`).

### Start-up (`renderer.js`)

1.  **Adapter and device.** Request a high-performance adapter and read
    its texture-size limit. A grid larger than the GPU allows fails here
    with a message, not a blank canvas.
2.  **Decode.** Base64-decode and gunzip the heights with the browser’s
    `DecompressionStream`, in a worker when available, or fetch and
    gunzip the side file. Decode the overlay PNG with
    `createImageBitmap()`.
3.  **Upload.** Create the `r16float` height texture, the overlay
    texture (with mipmaps, generated by a compute pass), and the shadow
    map.
4.  **Build pipelines.** Compile the WGSL in `shaders.js` into a shadow
    compute pipeline and render pipelines for sky, terrain, water and
    the final composite.
5.  **Build the tile mesh.** One 128 × 128-cell grid mesh, with index
    buffers for four levels of detail (every 1st, 2nd, 4th and 8th
    vertex). It is reused for every tile.

### Each frame

    tick()  (requestAnimationFrame)
     ├─ advance the sun if playing (0.35 solar hours per second)
     ├─ if nothing changed: skip the frame
     └─ render()
         ├─ updateUniforms()   camera matrices, sun direction, water, quality
         ├─ updateInstances()  frustum-cull tiles, choose an LOD per tile
         ├─ compute pass       re-cast the shadow map if the sun moved
         ├─ render pass        sky → terrain tiles (instanced, per LOD) → water
         └─ composite pass     tonemap the HDR image to the canvas

- **Terrain by displacement.** The vertex shader samples the height
  texture to lift each vertex, so the mesh never exists on the CPU or in
  the payload. The fragment shader computes normals from height
  differences, looks up the overlay, applies sun light, shadow, water
  tint and distance haze.
- **Levels of detail.** Each tile’s LOD comes from its projected size on
  screen, so near tiles get full detail and distant ones an 8× coarser
  mesh. Where neighbours differ, edges are snapped to the coarser level
  and hidden by a short skirt, so no cracks appear.
- **Shadows.** A compute shader marches from each cell of a sun-aligned
  shadow map towards the sun through the height field. The result is
  cached while the sun is still and refreshed at about 10 Hz while it
  animates; the camera can move freely without re-casting shadows.
- **Rendering only on change.** If the camera, sun and size have not
  changed, no frame is drawn, so an idle map costs almost nothing.
- **Adaptive resolution.** `quality` picks an internal render scale, a
  cap on device pixel ratio and a shadow-map size. If frames take longer
  than 40 ms, the render scale steps down (to at most 60%), and it steps
  back up when frames are fast again.

| `quality`       | render scale | max pixel ratio | shadow map |
|-----------------|-------------:|----------------:|-----------:|
| `"performance"` |         0.50 |             1.0 |       256² |
| `"balanced"`    |         0.65 |            1.25 |       512² |
| `"high"`        |         1.00 |             2.0 |      1024² |

## Design decisions

**Height field, not mesh.** The payload stays 2D and small, and the GPU
builds exactly as much geometry as the view needs. The cost is that
overhangs and vertical walls cannot be represented; `sf` extrusions have
steep raster steps rather than true walls.

**WebGPU only, no WebGL fallback.** The renderer depends on compute
shaders (shadow casting, mipmaps) and `r16float` textures. A WebGL
version would be a second renderer with different output. Instead, the
fallback is honest: a static preview and instructions.

**Solar time, not clock time.** Clock time needs a time zone and
daylight saving rules for the map location. Solar time needs neither,
and it is what determines where shadows fall.

**Everything static.** A saved widget is plain HTML, JavaScript and (for
large grids) one data file. Any static host can serve it; no R process
or tile server is needed.

**No JavaScript build step.** The browser code is plain ES5-style
JavaScript and WGSL strings, loaded in order (`sun.js`, `shaders.js`,
`renderer.js`) by `inst/htmlwidgets/gputracer.yaml`. Editing a file and
reinstalling the package is the whole development loop.

## File map

| File | Responsibility |
|----|----|
| `R/gputracer.R` | the generic; matrix and raster methods; `.gp_spec_from_grid()`; Shiny output/render |
| `R/gputracer-sf.R` | `sf` method: reproject, rasterise, draw overlay |
| `R/gputracer-gg.R` | `ggplot` method via [`rayshader::plot_gg()`](https://www.rayshader.com/reference/plot_gg.html) |
| `R/grid.R` | resampling, resolution and camera validation, height scale |
| `R/overlay.R` | palette lookup table and texture conversion |
| `R/sun.R` | solar declination, sun position, daylight window, path table |
| `R/height-asset.R` | [`write_height_asset()`](https://janithwanni.github.io/gputracer/reference/write_height_asset.md) and its `.json` sidecar |
| `R/save.R` | [`save_gputracer()`](https://janithwanni.github.io/gputracer/reference/save_gputracer.md), copying streamed assets |
| `R/proxy.R` | [`gputracerProxy()`](https://janithwanni.github.io/gputracer/reference/gputracerProxy.md), [`gputracer_update()`](https://janithwanni.github.io/gputracer/reference/gputracerProxy.md) |
| `R/example.R` | [`gputracer_example()`](https://janithwanni.github.io/gputracer/reference/gputracer_example.md) |
| `R/utils.R` | validation, f16 encoding, gzip/base64, PNG helpers, extent/CRS logic |
| `inst/htmlwidgets/gputracer.js` | widget binding, controls, Shiny bridge |
| `inst/htmlwidgets/lib/gputracer/renderer.js` | the WebGPU renderer |
| `inst/htmlwidgets/lib/gputracer/shaders.js` | WGSL shader source |
| `inst/htmlwidgets/lib/gputracer/sun.js` | solar path interpolation |
| `inst/htmlwidgets/lib/gputracer/gputracer.css` | widget layout and controls |

## Testing

- **R unit tests** (`tests/testthat`) cover input validation, f16
  round-trips, gzip and base64, extents and CRS detection, the solar
  path, height assets, saving, and the Shiny proxy messages. They build
  specs only and need no browser or GPU, so they run on CRAN.
- **Browser tests** are outside the package (`tools/` in the source
  repository): a headless Chrome harness renders a widget, presses the
  buttons, calls [`update()`](https://rdrr.io/r/stats/update.html), and
  records frame times (`tools/benchmark.mjs`).

## Extending gputracer

- **A new input class.** Write `gputracer.<class>()` that builds a grid
  (`list(matrix, extent, nrow, ncol)`) and calls `.gp_spec_from_grid()`.
  To supply your own overlay, replace `spec$x$spec$overlay` afterwards,
  as the `sf` and `ggplot` methods do.
- **A new palette.** Add its colour stops to `.gp_palette_stops()` and
  to the list of names in `.gp_spec_from_grid()`.
- **A new live control.** Add a field to the message in
  [`gputracer_update()`](https://janithwanni.github.io/gputracer/reference/gputracerProxy.md),
  handle it in [`update()`](https://rdrr.io/r/stats/update.html) in
  `gputracer.js`, and add a setter on `Renderer` that calls
  `invalidate()`.
- **A new spec field.** Give it a default in the renderer, so widgets
  saved by older versions still render.
