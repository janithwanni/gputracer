# gputracer

Real-time, cinematic 3D terrain and `sf` maps from R, rendered on the
GPU in WebGPU. R sends a compact elevation matrix and a colour overlay;
the browser rasterises a level-of-detail height-field mesh and
ray-marches only the sun’s shadow map. There is no multi-megabyte mesh
export and no pre-rendered turntable.

Try it straight after installing, with the small bundled DEM:

``` r
library(gputracer)
gputracer(gputracer_example())    # Port Phillip, Melbourne; no extra packages
```

With your own raster:

``` r
library(gputracer)
dem <- terra::rast("demo/data/portphillip_dem_1024.tif")

gputracer(
  dem,
  water_level = 0,
  exaggeration = 1.2,
  time_of_day = 18,     # 6 pm solar time
  day_of_year = 355,    # 21 December, southern summer
  quality = "balanced"
)
```

The result is an `htmlwidget`: print it in Quarto/R Markdown, or use
[`gputracerOutput()`](https://janithwanni.github.io/gputracer/reference/gputracerOutput.md)
/
[`renderGputracer()`](https://janithwanni.github.io/gputracer/reference/gputracerOutput.md)
in Shiny. Drag to orbit, right-drag or shift-drag to pan, scroll or
pinch to zoom, move the time-of-day slider to change the sun, and press
**Play** for a daylight cycle. The **?** button documents the controls;
**Full** toggles fullscreen and **PNG** downloads the current view.

## Why

`rayshader` produces beautiful offline maps, but publishing an
interactive version usually means shipping an `rgl` scene or a
pre-rendered movie. A DEM is a 2D array; a GPU can rasterise it
directly. The demo’s Port Phillip height field is about **1.4 MB** of
base64 f16 data. A comparable 1024x1024 indexed mesh is about **25 MB of
indices plus 13 MB of positions** before normals, UVs and textures.

## Install

``` r
install.packages("gputracer")                       # from CRAN, once released
# or the development version:
# install.packages("pak"); pak::pak("janithwanni/gputracer")

install.packages(c("terra", "sf", "ggplot2"))       # optional: rasters, polygons, plots
```

`rayshader` is only needed for `gputracer(ggplot_object)`. On a headless
macOS machine, `rayshader`/`rgl` needs a null device:

``` r
Sys.setenv(RGL_USE_NULL = "TRUE")
```

The widget itself has no JavaScript package dependencies. It needs a
WebGPU browser (Chrome/Edge 113+, Safari 18+ or Firefox with WebGPU
enabled) in a secure context. `file://` worked in Chrome 159 headless on
this machine; if your browser refuses WebGPU there, serve the folder:

``` sh
python3 -m http.server 8000
# open http://localhost:8000/demo/index.html
```

There is deliberately no WebGL2 fallback. Without WebGPU the widget
shows a static hillshaded preview and a short message; it does not
silently degrade to a different renderer.

## Documentation

- [`vignette("gputracer")`](https://janithwanni.github.io/gputracer/articles/gputracer.md):
  getting started.
- [`vignette("architecture")`](https://janithwanni.github.io/gputracer/articles/architecture.md):
  how R and the browser divide the work.
- How-to guides on the [package
  website](https://janithwanni.github.io/gputracer/articles/): render
  your own DEM, extrude `sf` polygons, turn a `ggplot` into 3D, control
  the sun and camera, publish (HTML, Quarto, large DEMs), use it in
  Shiny, and troubleshooting.

## API

`gputracer(x, ...)` is an S3 generic.

| Input | Method | Main arguments |
|----|----|----|
| numeric matrix | [`gputracer.matrix()`](https://janithwanni.github.io/gputracer/reference/gputracer.md) | `extent`, `crs`, `transpose` |
| [`terra::SpatRaster`](https://rspatial.github.io/terra/reference/SpatRaster-class.html) | [`gputracer.SpatRaster()`](https://janithwanni.github.io/gputracer/reference/gputracer.md) | `max_resolution` |
| `raster::RasterLayer` | [`gputracer.RasterLayer()`](https://janithwanni.github.io/gputracer/reference/gputracer.md) | via terra |
| `sf` data frame | [`gputracer.sf()`](https://janithwanni.github.io/gputracer/reference/gputracer.md) | `height_col`, `fill_col`, `border_col`, `label_col`, `base_height`, `crs` |
| `ggplot` | [`gputracer.ggplot()`](https://janithwanni.github.io/gputracer/reference/gputracer.md) | `height_aes`, `plot_width`, `plot_height`, `plot_gg_args` |

Common arguments:

| Argument | Meaning |
|----|----|
| `texture` | PNG/JPEG path or raster used as the colour overlay |
| `palette` | `"natural"`, `"terrain"`, `"viridis"`, `"grey"` or hex colours |
| `water`, `water_level` | Water plane on/off, or an explicit level in DEM units |
| `exaggeration` | Vertical exaggeration (default 1) |
| `zscale` | Optional physical horizontal:vertical scale |
| `max_resolution` | Height-grid edge in texels (default 1024, max 8192) |
| `overlay_resolution` | Overlay edge in texels |
| `time_of_day` | Local solar time, 0–24; 12 is solar noon |
| `day_of_year` | 1–366 |
| `latitude`, `longitude` | Map centre for the solar path; otherwise derived from the CRS |
| `sun_azimuth`, `sun_elevation` | Supply both for a fixed sun; hides the slider |
| `animate_sun` | Start with the daylight cycle playing |
| `quality` | `"balanced"` (default), `"performance"`, `"high"` |
| `camera` | `list(yaw, pitch, distance, target)` |
| `width`, `height` | Widget box in pixels; not the data grid |
| `debug` | Show fps, sun and camera readout |

For `sf`, `height_col` is the extrusion column, `fill_col` the colour
column, and `label_col` an optional label column. The method reprojects
to a local UTM zone, rasterises polygons with `terra`, and draws borders
and labels into the overlay with
[`sf::plot`](https://r-spatial.github.io/sf/reference/plot.html).
Polygons only in v1; lines/points are not extruded.

For `ggplot`, the method calls
`rayshader::plot_gg(plot = FALSE, save_height_matrix = TRUE)` and reuses
the exact height matrix. The colour raster is the same plot with
`theme_void()` and no legend. `geom_tile()` is supported; `plot_gg`’s
height extraction does not handle `geom_raster()` correctly. Axes and
legends are intentionally removed.

## Large DEMs, saving, and Shiny

A big grid does not have to be embedded in the HTML. `height_file`
writes it as a compressed side file and streams it, in one call;
[`save_gputracer()`](https://janithwanni.github.io/gputracer/reference/save_gputracer.md)
then writes the page and copies that file next to it:

``` r
w <- gputracer(terra::rast("big_dem.tif"), max_resolution = 8192,
               height_file = "big_dem.f16.gz")
save_gputracer(w, "site/map.html")    # site/map.html + site/big_dem.f16.gz
```

[`write_height_asset()`](https://janithwanni.github.io/gputracer/reference/write_height_asset.md)
still works on its own; it now writes a `.json` sidecar, and
`gputracer(height_url = ...)` uses it to stop with a clear message if
the grid size and the asset disagree.

In Shiny, update a rendered widget in place instead of re-sending the
terrain, and read back the camera the user settled on:

``` r
output$map <- renderGputracer(gputracer(dem))
observeEvent(input$hour, gputracerProxy("map") |> gputracer_update(time_of_day = input$hour))
observeEvent(input$map_camera, str(input$map_camera))   # list(yaw, pitch, distance, target)
```

Outside Shiny, the **Camera** button copies the current view as
`camera = list(...)` code to paste back into
[`gputracer()`](https://janithwanni.github.io/gputracer/reference/gputracer.md).

## How it works

1.  R validates the input, resamples to `max_resolution`, normalises the
    elevation to 0–1, and encodes it as little-endian f16 plus gzip and
    base64.
2.  R builds a colour overlay: a 256x1 palette PNG, a user texture, or
    an `sf` plot. It also computes a solar path for the map centre (or a
    synthetic arc when no CRS is available) and a preview hillshade.
3.  `htmlwidgets` embeds the JSON spec and the JS/CSS dependency in the
    page. An 8192-texel grid is ~134 MB raw / ~180 MB base64, so the
    renderer also accepts `height.url` (gzip f16) for external payloads;
    the R API still embeds by default.
4.  The browser decodes with `DecompressionStream("gzip")`, uploads an
    r16float height texture and the overlay, and draws instanced
    128x128-texel terrain tiles at four LODs plus a water plane. A
    compute pass ray-marches a 1024² shadow map, cached while the sun is
    fixed. A composite pass does the sky, ACES tonemap and canvas write.
5.  A pointer orbit/zoom camera and the time slider update uniforms; the
    sun animation moves the shadow map and sky, not the data.
6.  Adjacent tiles at different LODs sample a shared piecewise-linear
    boundary (max of the two LODs) and carry a small skirt, so
    T-junctions do not crack.

The WebGPU renderer is in `inst/htmlwidgets/lib/gputracer/`. The R side
is `R/`; `PLAN.md` has the full design, `METHODS.md` the equations, and
`SUMMARY.md` an intern-level tour.

## Verification

``` r
devtools::test()
R CMD check --no-manual
```

`rayshader` is in Suggests. If it is not installed, check with:

``` sh
_R_CHECK_FORCE_SUGGESTS_=false R CMD check --no-manual
```

On this M2/Chrome 159 machine, the balanced preset held 60 fps at an
832x468 internal render size for a 1024-texel height field with the sun
animating. The Gate 0 target was 24 fps. A deeper GPU-completion
benchmark is in `tools/benchmark.mjs`:

``` sh
node tools/benchmark.mjs high 30
```

Measured on the same machine with the raster path (static sun, shadow
map cached, 8192-texel height field, four LODs):

| Native target                      | Frame time |    Rate |
|------------------------------------|-----------:|--------:|
| 2560x1440 CSS (5120x2880 internal) |     8.2 ms | 121 fps |
| 2560x1440 CSS, close camera        |    16.9 ms |  59 fps |
| 3840x2160 CSS (7680x4320 internal) |    13.6 ms |  73 fps |

The old ray-marched primary pass was 32.4 ms (31 fps) at 5K and 70.5 ms
(14 fps) at 8K. The widget is vsync-limited above 60 fps, not
GPU-limited. See `BUILD_LOG.md` for the full table, payload sizes and
dead ends (r16float storage, overlay upload, matrix orientation,
`plot_gg` quirks).

## Demo

``` sh
demo/render.sh
```

This installs the package into `.Rlib`, renders `demo/index.qmd` with
Quarto, and writes a self-contained `demo/index.html` (about 34 MB) plus
the streamed-data `demo/srilanka.html`. The post includes Port Phillip
at 18:00, a 4096-grid Dandenong Ranges detail zoom, a whole-island Sri
Lanka render, an `sf` extrusion of North Carolina counties, and a
`ggplot` surface built from `plot_gg` heights. `demo/prepare-data.R`,
`demo/prepare-detail.R`, and `demo/prepare-srilanka.R` regenerate the
DEM fixtures from the AWS Mapzen/SRTM tiles. The Sri Lanka page streams
its 8192² height field, so serve `demo/` over HTTP (for example
`python3 -m http.server`) rather than opening the file directly.

## Limits

- Height fields cannot represent overhangs or true vertical walls; `sf`
  walls are darkened raster steps, not mesh sides.
- One directional sun, one water plane, no night, weather, shadows from
  arbitrary geometry, depth of field or path-traced global illumination.
- Labels and borders are rasterised into the overlay; they are not
  vector text.
- This is not a pixel-identical rayshader port. It keeps the same height
  matrix and colour raster, but it is a real-time renderer;
  `rayshader`’s `render_highquality()` remains the offline path-tracer.
  See `PLAN.md` for the full parity discussion.
- WebGPU only; there is no WebGL2 fallback.

## Data and licence

Package code: MIT. The Port Phillip fixture is derived from **Mapzen
Terrain Tiles** via the AWS Open Data mirror, **CC-BY 4.0**; see
`demo/data/README.md`. The North Carolina shapefile is from the `sf`
package (US Census, public domain). The demo does not redistribute any
other data.
