#' Render an interactive 3D terrain with WebGPU
#'
#' Render an elevation grid as an interactive 3D landscape in a 'WebGPU'
#' canvas. R sends a compact height field and a colour overlay; the browser
#' builds a level-of-detail terrain mesh on the GPU and shades it with a
#' moving sun.
#'
#' Each input class has a method:
#'
#' * **matrix**: row 1 is north, column 1 is west. Give `extent` and `crs` to
#'   place it on the Earth (this sets the aspect ratio and the solar path);
#'   `"extent"` and `"crs"` attributes on the matrix are used when the
#'   arguments are missing. Without an extent each cell is a unit square.
#' * **SpatRaster** / **RasterLayer**: the first layer is resampled so its
#'   longer edge is at most `max_resolution`; the extent and CRS are kept.
#' * **sf**: polygons are reprojected (to a local UTM zone when they are in
#'   longitude/latitude), rasterised and extruded by `height_col`. Fills,
#'   borders and labels are drawn into the colour overlay.
#' * **ggplot**: the plot's height matrix comes from
#'   `rayshader::plot_gg(save_height_matrix = TRUE)`, and the plot itself
#'   (without axes and legend) becomes the colour overlay.
#'
#' Drag to orbit, right-drag or Shift-drag to pan, scroll or pinch to zoom.
#' The toolbar has a help panel, fullscreen, PNG export, and a **Camera**
#' button that copies the current view as a `camera = list(...)` argument.
#'
#' @param x A numeric matrix, `terra::SpatRaster`, `raster::RasterLayer`,
#'   `sf` data frame, or `ggplot` object.
#' @param texture Optional PNG/JPEG path or raster used as the colour overlay.
#' @param palette Palette name used when `texture` is `NULL`.
#' @param water `TRUE` for a water plane at `water_level`, a number for an
#'   explicit water level, or `FALSE` for no water.
#' @param water_level Water level in input elevation units (default 0). It is
#'   clamped to the elevation range, so on land that is all above 0 the plane
#'   sits at the minimum elevation.
#' @param background CSS colour behind the canvas.
#' @param aria_label Accessible label for the canvas.
#' @param extent Optional `c(xmin, xmax, ymin, ymax)` (or a `terra`
#'   `SpatExtent`) for a matrix. Defaults to the matrix's `"extent"`
#'   attribute, then to one unit per cell.
#' @param transpose Transpose the matrix before rendering.
#' @param height_col,fill_col,border_col,label_col Columns or vectors used by
#'   the `sf` method for extrusion height, fill, border, and labels.
#' @param border_lwd Border line width for the `sf` method.
#' @param base_height Base height for the `sf` method.
#' @param crs For a matrix, the CRS of `extent` (for example `"EPSG:4326"`);
#'   defaults to the matrix's `"crs"` attribute. For the `sf` method, the CRS
#'   to project to before rasterising (default: a local UTM zone for
#'   longitude/latitude data).
#' @param height_aes Aesthetic used by `plot_gg()` for extrusion height.
#' @param plot_width,plot_height ggplot size in inches before `plot_gg()`.
#' @param plot_gg_args Additional arguments passed to `rayshader::plot_gg()`.
#' @param exaggeration Vertical exaggeration.
#' @param zscale Horizontal:vertical projection scale. `NULL` uses
#'   `0.15 * exaggeration`.
#' @param max_resolution Maximum height-grid edge in texels (16-8192).
#' @param height_url Optional URL/path to an external f16 height payload. Use
#'   this to avoid embedding a large grid in the HTML; the browser fetches and
#'   gunzips the file. The grid is still read for the overlay and preview. If
#'   the asset was written by [write_height_asset()] and is a local path, its
#'   `.json` sidecar is checked against the grid's size.
#' @param height_file Optional path: write the height grid there with
#'   [write_height_asset()] and stream it via `height_url` in one step. The
#'   path is used as the URL, so give it relative to where the HTML will live
#'   (or use [save_gputracer()], which copies the asset next to the page).
#' @param overlay_resolution Optional overlay edge in texels.
#' @param sun_azimuth,sun_elevation Optional fixed sun in degrees. Supply both
#'   to hide the time-of-day slider.
#' @param time_of_day Local solar time, 0-24. 12 is solar noon.
#' @param day_of_year Day of year, 1-366.
#' @param latitude,longitude Map centre in WGS84. `NULL` uses the extent when
#'   it has a CRS, otherwise a synthetic daylight arc.
#' @param animate_sun Start the daylight cycle automatically.
#' @param quality `"balanced"`, `"performance"`, or `"high"`.
#' @param camera Optional list with `yaw`, `pitch`, `distance`, `target`.
#' @param width,height Requested canvas size in pixels.
#' @param debug Show debug information in the widget.
#' @param ... Passed to methods.
#' @return An htmlwidget of class `gputracer`. Print it to view it (in the
#'   RStudio viewer, a browser, Quarto or R Markdown), save it with
#'   [save_gputracer()], or return it from [renderGputracer()] in Shiny.
#' @seealso [gputracer_example()] for data to try, [save_gputracer()] to
#'   write an HTML file, [write_height_asset()] for large grids.
#' @export
#'
#' @examples
#' # A synthetic surface
#' m <- outer(1:32, 1:32, function(i, j) sin(i / 4) + cos(j / 5))
#' gputracer(m, width = 480, height = 320)
#'
#' # Base R's volcano with a fixed afternoon sun and no water
#' gputracer(volcano, palette = "terrain", water = FALSE,
#'           sun_azimuth = 300, sun_elevation = 25)
#'
#' # The bundled elevation model, placed on the Earth
#' gputracer(gputracer_example(), exaggeration = 1.5,
#'           time_of_day = 17, day_of_year = 172)
gputracer <- function(x, ...) {
  UseMethod("gputracer")
}

#' @rdname gputracer
#' @export
gputracer.default <- function(x, ...) {
  .gp_stop("`gputracer()` has no method for an object of class ",
           paste(class(x), collapse = "/"), ".")
}

#' @rdname gputracer
#' @export
gputracer.matrix <- function(x, extent = NULL, crs = NULL, transpose = FALSE,
                             texture = NULL, palette = "natural",
                             water = TRUE, water_level = 0,
                             exaggeration = 1, zscale = NULL,
                             max_resolution = 1024L, overlay_resolution = NULL,
                             height_url = NULL, height_file = NULL,
                             sun_azimuth = NULL, sun_elevation = NULL,
                             time_of_day = 18, day_of_year = 355,
                             latitude = NULL, longitude = NULL,
                             animate_sun = FALSE,
                             quality = c("balanced", "performance", "high"),
                             camera = NULL, width = NULL, height = NULL,
                             background = "#0b1020", aria_label = NULL,
                             debug = FALSE, ...) {
  # Matrices from gputracer_example() (or made the same way) carry their own
  # placement as attributes.
  extent <- extent %||% attr(x, "extent", exact = TRUE)
  crs <- crs %||% attr(x, "crs", exact = TRUE)
  grid <- .gp_matrix_grid(x, extent = extent, crs = crs, transpose = transpose)
  .gp_spec_from_grid(
    grid,
    texture = texture, palette = palette, water = water,
    water_level = water_level, exaggeration = exaggeration, zscale = zscale,
    max_resolution = max_resolution, overlay_resolution = overlay_resolution,
    height_url = height_url, height_file = height_file,
    sun_azimuth = sun_azimuth, sun_elevation = sun_elevation,
    time_of_day = time_of_day, day_of_year = day_of_year,
    latitude = latitude, longitude = longitude, animate_sun = animate_sun,
    quality = quality, camera = camera, width = width, height = height,
    background = background, aria_label = aria_label, debug = debug
  )
}

#' @rdname gputracer
#' @export
gputracer.SpatRaster <- function(x, texture = NULL, palette = "natural",
                                 water = TRUE, water_level = 0,
                                 exaggeration = 1,
                                 zscale = NULL, max_resolution = 1024L,
                                 overlay_resolution = NULL, height_url = NULL,
                                 height_file = NULL,
                                 sun_azimuth = NULL, sun_elevation = NULL,
                                 time_of_day = 18, day_of_year = 355,
                                 latitude = NULL, longitude = NULL,
                                 animate_sun = FALSE,
                                 quality = c("balanced", "performance", "high"),
                                 camera = NULL, width = NULL, height = NULL,
                                 background = "#0b1020", aria_label = NULL,
                                 debug = FALSE, ...) {
  grid <- .gp_resample_raster(x, max_resolution = max_resolution)
  .gp_spec_from_grid(
    grid,
    texture = texture, palette = palette, water = water,
    water_level = water_level, exaggeration = exaggeration, zscale = zscale,
    max_resolution = max_resolution, overlay_resolution = overlay_resolution,
    height_url = height_url, height_file = height_file,
    sun_azimuth = sun_azimuth, sun_elevation = sun_elevation,
    time_of_day = time_of_day, day_of_year = day_of_year,
    latitude = latitude, longitude = longitude, animate_sun = animate_sun,
    quality = quality, camera = camera, width = width, height = height,
    background = background, aria_label = aria_label, debug = debug
  )
}

#' @rdname gputracer
#' @export
gputracer.RasterLayer <- function(x, ...) {
  .gp_require("terra", "a RasterLayer input")
  gputracer.SpatRaster(terra::rast(x), ...)
}

.gp_spec_from_grid <- function(grid, texture = NULL, palette = "natural",
                               water = TRUE, water_level = 0,
                               exaggeration = 1, zscale = NULL,
                               max_resolution = 1024L,
                               overlay_resolution = NULL,
                               height_url = NULL, height_file = NULL,
                               sun_azimuth = NULL, sun_elevation = NULL,
                               time_of_day = 18, day_of_year = 355,
                               latitude = NULL, longitude = NULL,
                               animate_sun = FALSE,
                               quality = c("balanced", "performance", "high"),
                               camera = NULL, width = NULL, height = NULL,
                               background = "#0b1020", aria_label = NULL,
                               height_scale_override = NULL,
                               kind = "terrain", debug = FALSE) {
  if (is.character(palette) && length(palette) == 1L &&
      palette %in% c("natural", "terrain", "viridis", "grey")) {
    palette <- match.arg(palette, c("natural", "terrain", "viridis", "grey"))
  } else {
    .gp_palette_colors(palette, 3L) # validate custom colours
  }
  quality <- .gp_quality(quality)
  width <- .gp_scalar_number(width %||% 960, "width", 200, 4096)
  height <- .gp_scalar_number(height %||% 600, "height", 200, 4096)
  exaggeration <- .gp_scalar_number(exaggeration, "exaggeration", 0.01, 20)
  max_resolution <- .gp_check_resolution(max_resolution)
  background <- as.character(background)[1L]
  tryCatch(grDevices::col2rgb(background),
           error = function(e) .gp_stop("`background` is not a valid colour."))
  if (is.null(aria_label)) aria_label <- "Interactive 3D map"
  aria_label <- as.character(aria_label)[1L]

  m <- grid$matrix
  na_count <- sum(is.na(m))
  rng <- .gp_range(m)

  assets <- character()
  if (!is.null(height_file)) {
    if (!is.null(height_url)) .gp_stop("Give `height_url` or `height_file`, not both.")
    height_file <- as.character(height_file)[1L]
    .gp_write_height_grid(grid, height_file)
    height_url <- height_file
  }
  if (!is.null(height_url)) {
    meta <- .gp_height_asset_meta(as.character(height_url)[1L])
    if (!is.null(meta)) {
      if (!identical(as.integer(meta$ncol), as.integer(grid$ncol)) ||
          !identical(as.integer(meta$nrow), as.integer(grid$nrow))) {
        .gp_stop("The height asset `", height_url, "` is ", meta$ncol, "x", meta$nrow,
                 " but the grid is ", grid$ncol, "x", grid$nrow, ". Pass max_resolution = ",
                 max(meta$ncol, meta$nrow), " (or rewrite the asset at this resolution).")
      }
      # The asset is normalised by its own range; use it so heights line up.
      rng <- c(meta$min, meta$max)
      assets <- sub("[?#].*$", "", as.character(height_url)[1L])
    }
  }
  norm <- .gp_normalise(m, rng[1], rng[2])
  elev_range <- max(rng[2] - rng[1], 1e-9)
  height_scale <- if (is.null(height_scale_override)) {
    .gp_height_scale(exaggeration, zscale, elev_range, grid$ncol)
  } else {
    .gp_scalar_number(height_scale_override, "height_scale", 0.002, 1)
  }

  enabled <- isTRUE(water)
  if (!enabled && is.numeric(water) && length(water) == 1L) {
    enabled <- TRUE
    water_level <- water
  }
  if (enabled) {
    water_level <- .gp_scalar_number(water_level, "water_level", -Inf, Inf)
    water_level <- min(max(water_level, rng[1]), rng[2])
    water_norm <- (water_level - rng[1]) / elev_range
  } else {
    water_level <- NULL
    water_norm <- NULL
  }

  center <- .gp_center_lonlat(grid$extent)
  lat <- latitude
  lon <- longitude
  if (is.null(lat) && !is.null(center) && is.finite(center[2])) lat <- center[2]
  if (is.null(lon) && !is.null(center) && is.finite(center[1])) lon <- center[1]
  sun <- sun_path(
    latitude = lat, longitude = lon,
    day_of_year = day_of_year, time_of_day = time_of_day,
    animate_sun = animate_sun,
    sun_azimuth = sun_azimuth, sun_elevation = sun_elevation
  )

  if (is.null(texture)) {
    overlay <- .gp_overlay_palette(palette)
  } else {
    ow <- overlay_resolution %||% min(2048L, max(256L, grid$ncol))
    ow <- as.integer(min(2048L, max(64L, ow)))
    oh <- max(1L, as.integer(round(ow * grid$nrow / grid$ncol)))
    overlay <- .gp_texture_to_png(texture, ow, oh, palette)
    overlay$width <- ow
    overlay$height <- oh
  }

  height_block <- if (is.null(height_url)) {
    .gp_height_block(norm, na_count = na_count)
  } else {
    list(
      encoding = "f16",
      url = as.character(height_url)[1L],
      gzip = grepl("\\.gz($|\\?)", as.character(height_url)[1L]),
      naCount = as.integer(na_count)
    )
  }
  height_block$ncol <- as.integer(grid$ncol)
  height_block$nrow <- as.integer(grid$nrow)
  spec <- list(
    version = 1L,
    kind = as.character(kind)[1L],
    generator = paste0("gputracer ",
                       tryCatch(as.character(utils::packageVersion("gputracer")),
                                error = function(e) "0.1.0")),
    width = as.integer(grid$ncol),
    aspect = .gp_aspect(grid$extent),
    height = height_block,
    extent = grid$extent,
    heightScale = height_scale,
    exaggeration = exaggeration,
    elevation = list(min = rng[1], max = rng[2], units = "m",
                     naCount = as.integer(na_count)),
    water = list(
      enabled = !is.null(water_level),
      level = water_level,
      levelNorm = water_norm,
      color = "#2f6f8f",
      depth = 0.04
    ),
    sun = sun,
    overlay = overlay,
    palette = palette,
    quality = quality,
    camera = .gp_camera(camera, .gp_aspect(grid$extent)),
    background = background,
    ariaLabel = aria_label,
    debug = isTRUE(debug),
    preview = list(
      mime = "image/png",
      data = .gp_preview_png(norm, palette, water_norm)
    )
  )
  w <- .gp_widget_from_spec(spec, width = width, height = height)
  # Local files the page needs at runtime; save_gputracer() copies them.
  attr(w, "gputracer_assets") <- assets
  w
}

.gp_widget_from_spec <- function(spec, width = NULL, height = NULL) {
  .gp_require("htmlwidgets", "the widget")
  width <- width %||% 960
  height <- height %||% 600
  htmlwidgets::createWidget(
    "gputracer",
    x = list(spec = spec),
    width = width, height = height,
    package = "gputracer",
    sizingPolicy = htmlwidgets::sizingPolicy(
      padding = 0,
      browser.fill = TRUE,
      viewer.fill = TRUE
    )
  )
}

#' Shiny bindings for gputracer
#'
#' `gputracerOutput()` places a widget in a Shiny UI; `renderGputracer()`
#' fills it from the server. To change a rendered widget without re-sending
#' the terrain, use [gputracerProxy()].
#'
#' @param outputId Output variable to read from.
#' @param width,height CSS size, such as `"100%"` or `"560px"`.
#' @return `gputracerOutput()` returns a Shiny UI element;
#'   `renderGputracer()` returns a render function for the server.
#' @export
#' @examples
#' if (interactive() && requireNamespace("shiny", quietly = TRUE)) {
#'   library(shiny)
#'   ui <- fluidPage(gputracerOutput("map"))
#'   server <- function(input, output, session) {
#'     output$map <- renderGputracer(gputracer(volcano, water = FALSE))
#'   }
#'   shinyApp(ui, server)
#' }
gputracerOutput <- function(outputId, width = "100%", height = "560px") {
  .gp_require("htmlwidgets", "the widget")
  htmlwidgets::shinyWidgetOutput(outputId, "gputracer", width, height,
                                 package = "gputracer")
}

#' @rdname gputracerOutput
#' @param expr A `gputracer()` expression.
#' @param env The environment in which to evaluate `expr`.
#' @param quoted Whether `expr` is already quoted.
#' @export
renderGputracer <- function(expr, env = parent.frame(), quoted = FALSE) {
  .gp_require("htmlwidgets", "the widget")
  if (!quoted) expr <- substitute(expr)
  htmlwidgets::shinyRenderWidget(
    expr, gputracerOutput, env, quoted = TRUE
  )
}
