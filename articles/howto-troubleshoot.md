# Troubleshooting

Most problems are about the browser, not R. This page lists what you
might see and what to do.

## “WebGPU is not available in this browser”

The widget shows a static preview and this message when the browser has
no WebGPU. Check, in order:

1.  **Browser version.** Chrome or Edge 113+, or Safari 18+ (macOS
    Sequoia / iOS 18). In Firefox, WebGPU is on by default only on some
    platforms; turn on `dom.webgpu.enabled` in `about:config` elsewhere.
2.  **Secure context.** WebGPU only runs on `https://` and
    `http://localhost` pages. Some browsers refuse it on `file://`
    pages. Serve the folder (see below) instead of double-clicking the
    HTML.
3.  **Hardware acceleration.** It must be on in the browser settings. In
    Chrome, `chrome://gpu` should list *WebGPU: Hardware accelerated*.
4.  **Linux.** Chrome may need `--enable-unsafe-webgpu` (and
    `--enable-features=Vulkan`) on some drivers.
5.  **The RStudio viewer.** Older RStudio builds use an embedded browser
    without WebGPU. Click *Show in new window* to open the map in your
    system browser, or save it with
    [`save_gputracer()`](https://janithwanni.github.io/gputracer/reference/save_gputracer.md).

## “No WebGPU adapter found”

The browser supports WebGPU but no GPU is usable, which is common in
virtual machines, remote desktops and some headless setups. Use a
machine with a GPU, or update the graphics driver.

## The map stays blank or says it is loading

- With `height_url` or `height_file`, the page must be served over HTTP;
  a `file://` page cannot fetch the height file. Run
  `python3 -m http.server` in the folder and open
  `http://localhost:8000/`.
- Check that the height file was copied with the page.
  [`save_gputracer()`](https://janithwanni.github.io/gputracer/reference/save_gputracer.md)
  does this; when you move files by hand, keep `*.f16.gz` next to the
  HTML.
- Open the browser’s developer console (F12) for the exact error.

## “The height grid has N bytes but a W×H f16 grid needs M”

The streamed file was written at a different resolution than the widget
expects. Write the asset and the widget with the same `max_resolution`,
or let `height_file =` do both in one call.

## “The height grid is W×H but this GPU supports at most N px per texture”

The GPU cannot hold a texture that large (common limits are 8192 or
16384, and 4096 on some phones). Lower `max_resolution`.

## “WebGPU device lost”

The GPU reset, usually because the system ran out of GPU memory or the
driver crashed. Reload the page. If it keeps happening, lower
`max_resolution`, use `quality = "performance"`, or show fewer maps per
page.

## It is slow

- Use `quality = "performance"` or a smaller widget.
- Pages with many widgets: each one is a separate GPU context. Use
  fewer, or put them in tabs.
- Laptops: check that the browser uses the discrete GPU and that the
  battery saver is off.
- The renderer already lowers its internal resolution when frames take
  longer than 40 ms; very low fps means the GPU is the limit.

## The terrain looks flat, or far too spiky

Raise or lower `exaggeration`, or set `zscale` to the cell size in
elevation units for true proportions (see the guide to rendering your
own DEM). Very flat or very steep data are clamped to keep the camera
usable.

## The map is mirrored or rotated

Matrices are drawn with row 1 at the north edge. A matrix built
column-first from x/y data may need `transpose = TRUE`, or flipping with
`m[nrow(m):1, ]`.

## R errors

| Message | Fix |
|----|----|
| `Package 'terra' is required for ...` | `install.packages("terra")` (and `sf`, `rayshader` for those methods) |
| `Only POLYGON and MULTIPOLYGON sf geometries are supported` | buffer lines or points with [`sf::st_buffer()`](https://r-spatial.github.io/sf/reference/geos_unary.html) |
| `` `x` has no CRS; assuming EPSG:4326 `` (warning) | set one with `sf::st_crs(x) <- ...` |
| `` `time_of_day` was clamped to sunrise/sunset `` (warning) | choose a time in daylight for that place and date |
| `` `plot_gg()` did not return a height matrix `` | update `rayshader`; use [`geom_tile()`](https://ggplot2.tidyverse.org/reference/geom_tile.html), not [`geom_raster()`](https://ggplot2.tidyverse.org/reference/geom_tile.html) |
| rgl or X11 errors with a `ggplot` | `Sys.setenv(RGL_USE_NULL = "TRUE")` before loading `rayshader` |

## Still stuck?

Open an issue at <https://github.com/janithwanni/gputracer/issues> with
your browser and version, the `chrome://gpu` (or equivalent) WebGPU
line, and the message from the developer console.
