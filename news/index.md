# Changelog

## gputracer 0.1.1

### Bug fixes

- A matrix given without `extent` is no longer stretched to a square:
  each cell is a unit square, so `volcano` (87 x 61) keeps its shape.
  This also fixes the aspect ratio of `ggplot` input.
- The **Camera** button reported yaw without wrapping, so after a full
  turn the copied `camera = list(...)` failed with “camera\$yaw must be
  between -360 and 360”. Yaw is now wrapped on both sides, and any angle
  is accepted.
- [`gputracer_update()`](https://janithwanni.github.io/gputracer/reference/gputracerProxy.md)
  messages sent before WebGPU finished starting (for example from an
  [`observeEvent()`](https://rdrr.io/pkg/shiny/man/observeEvent.html)
  that fires at start-up) were dropped; they are now queued and applied
  once the map is ready.
- Streamed height assets (`height_url`) are now checked against the
  grid: the renderer requires the payload to be exactly
  `ncol * nrow * 2` bytes, and a local asset’s `.json` sidecar is
  compared with the grid size in R, with a message naming the
  `max_resolution` to use. Before, an asset written at a larger
  resolution than the grid was drawn with the wrong row stride.
- The elevation range of a streamed asset now comes from the asset
  itself, so heights match exactly instead of using the resampled grid’s
  range.
- Matrix inputs with a projected CRS string that mentions WGS84 (for
  example `+proj=utm +datum=WGS84`) are no longer treated as
  longitude/latitude, which had broken the sun path and the aspect
  ratio. Detection uses
  [`sf::st_is_longlat()`](https://r-spatial.github.io/sf/reference/st_is_longlat.html)
  when sf is installed.
- Values below the smallest half-float subnormal now encode as zero
  instead of `NA` with a coercion warning.
- Internal gunzip no longer truncates payloads larger than 100 MB.
- Destroying a widget (for example a Shiny re-render) no longer shows a
  “WebGPU device lost” error.
- `water = TRUE` documentation now matches the behaviour (plane at
  `water_level`, clamped to the elevation range).

### New features

- [`gputracer()`](https://janithwanni.github.io/gputracer/reference/gputracer.md)
  uses a matrix’s `"extent"` and `"crs"` attributes when the arguments
  are missing, so `gputracer(gputracer_example())` works directly.

- `height_file =` writes the height asset and streams it in one call.

- [`write_height_asset()`](https://janithwanni.github.io/gputracer/reference/write_height_asset.md)
  writes a `<path>.json` sidecar with the grid size and elevation range.

- [`save_gputracer()`](https://janithwanni.github.io/gputracer/reference/save_gputracer.md)
  saves a widget to HTML and copies streamed height assets next to it.

- [`gputracerProxy()`](https://janithwanni.github.io/gputracer/reference/gputracerProxy.md)
  /
  [`gputracer_update()`](https://janithwanni.github.io/gputracer/reference/gputracerProxy.md)
  move the sun, camera and water plane in Shiny without re-rendering;
  the widget reports its camera as `input$<outputId>_camera`.

- A **Camera** button copies the current view as `camera = list(...)`
  code.

- [`gputracer_example()`](https://janithwanni.github.io/gputracer/reference/gputracer_example.md)
  returns a small bundled DEM (CC-BY 4.0) to try the package without
  downloading data.

- The no-WebGPU fallback explains how to enable WebGPU in the browser in
  use.

### Documentation

- New vignette
  [`vignette("architecture")`](https://janithwanni.github.io/gputracer/articles/architecture.md)
  on how the R and browser halves fit together, and a rewritten
  getting-started vignette.
- How-to guides on the package website: your own DEM, `sf` polygons,
  `ggplot`, sun and camera, publishing and large DEMs, Shiny, and
  troubleshooting.
- Package help page (`?gputracer-package`), runnable examples for every
  exported function, and `\value` sections throughout.

## gputracer 0.1.0

- Initial raster/LOD WebGPU renderer.
- `height_url` /
  [`write_height_asset()`](https://janithwanni.github.io/gputracer/reference/write_height_asset.md)
  for streamed large DEMs.
- Loading progress, GPU texture-limit errors, and device-loss messaging.
- Pan, orbit, pinch, zoom-to-cursor, keyboard movement, fullscreen, and
  PNG export.
- Cached shadow updates while the sun animates, plus LOD hysteresis.
- Touch-friendly input and native-resolution rendering.
