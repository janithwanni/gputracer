# ggplot / plot_gg adapter. rayshader is optional and heavy.

#' @rdname gputracer
#' @export
gputracer.ggplot <- function(x, height_aes = NULL,
                             plot_width = 4, plot_height = 3,
                             plot_gg_args = list(),
                             texture = NULL, palette = "natural",
                             water = FALSE, water_level = 0,
                             exaggeration = 1, zscale = NULL,
                             max_resolution = 1024L,
                             overlay_resolution = NULL,
                             sun_azimuth = NULL, sun_elevation = NULL,
                             time_of_day = 18, day_of_year = 355,
                             latitude = NULL, longitude = NULL,
                             animate_sun = FALSE,
                             quality = c("balanced", "performance", "high"),
                             camera = NULL, width = NULL, height = NULL,
                             background = "#0b1020", aria_label = NULL,
                             debug = FALSE, ...) {
  .gp_require("ggplot2", "a ggplot input")
  .gp_require("rayshader", "the ggplot/plot_gg path")
  .gp_require("terra", "the ggplot/plot_gg path")
  if (!inherits(x, "ggplot")) .gp_stop("`x` must be a ggplot object.")
  plot_width <- .gp_scalar_number(plot_width, "plot_width", 0.1, 100)
  plot_height <- .gp_scalar_number(plot_height, "plot_height", 0.1, 100)
  if (!is.list(plot_gg_args)) .gp_stop("`plot_gg_args` must be a list.")

  # plot_gg() renders the ggplot at a fixed 300 dpi; width/height are inches.
  # Its `scale` argument is deprecated vertical scaling, not dpi, so it is
  # passed through untouched when supplied.
  dpi <- 300
  reserved <- c("gg_obj", "plot", "save_height_matrix", "width", "height",
                "reduce_size")
  extras <- plot_gg_args[setdiff(names(plot_gg_args), reserved)]
  max_resolution <- .gp_check_resolution(max_resolution)
  shrink <- min(
    1,
    max_resolution / (plot_width * dpi),
    max_resolution / (plot_height * dpi)
  )
  plot_width <- plot_width * shrink
  plot_height <- plot_height * shrink
  pix_w <- max(2L, as.integer(round(plot_width * dpi)))
  pix_h <- max(2L, as.integer(round(plot_height * dpi)))

  # plot_gg() adds a ~5% border to the height matrix when the plot keeps the
  # default expansion. coord_fixed(expand = FALSE) removes it, so the height
  # field and the colour raster fill the same frame instead of sitting on a
  # transparent plateau.
  clean <- suppressMessages(
    x + ggplot2::coord_fixed(expand = FALSE) +
      ggplot2::theme_void() +
      ggplot2::theme(legend.position = "none")
  )
  gg_arg <- if ("ggobj" %in% names(formals(rayshader::plot_gg))) "ggobj" else "gg_obj"
  args <- list(
    width = plot_width, height = plot_height,
    save_height_matrix = TRUE
  )
  args[[gg_arg]] <- clean
  args$height_aes <- height_aes
  args[names(extras)] <- extras
  args$plot <- FALSE
  args$save_height_matrix <- TRUE
  args$width <- plot_width
  args$height <- plot_height
  hm <- do.call(rayshader::plot_gg, args)
  if (is.list(hm) && !is.null(hm$height_matrix)) hm <- hm$height_matrix
  if (is.list(hm) && length(hm) >= 1L) hm <- hm[[1L]]
  if (is.matrix(hm)) {
    hm <- matrix(as.numeric(hm), nrow = nrow(hm), ncol = ncol(hm))
  }
  if (!is.matrix(hm)) {
    .gp_stop("`plot_gg()` did not return a height matrix; ",
             "check the rayshader version.")
  }
  m <- t(1 - hm)
  m[is.na(m)] <- 0
  m <- pmin(pmax(m, 0), 1)

  if (is.null(texture)) {
    g <- clean + ggplot2::theme(
      plot.background = ggplot2::element_rect(fill = "transparent", colour = NA),
      panel.background = ggplot2::element_rect(fill = "transparent", colour = NA),
      legend.background = ggplot2::element_rect(fill = "transparent", colour = NA),
      legend.key = ggplot2::element_rect(fill = "transparent", colour = NA)
    )
    raw <- .gp_png_raw(pix_w, pix_h, function() print(g), bg = "transparent")
    overlay <- list(
      mode = "texture", width = pix_w, height = pix_h,
      mime = "image/png", data = .gp_data_uri_png(raw)
    )
  } else {
    overlay <- .gp_texture_to_png(texture, pix_w, pix_h, palette)
    overlay$width <- pix_w
    overlay$height <- pix_h
  }

  grid <- .gp_matrix_grid(m)
  spec <- .gp_spec_from_grid(
    grid,
    texture = NULL, palette = palette, water = water,
    water_level = water_level, exaggeration = exaggeration, zscale = zscale,
    max_resolution = max_resolution, overlay_resolution = overlay_resolution,
    sun_azimuth = sun_azimuth, sun_elevation = sun_elevation,
    time_of_day = time_of_day, day_of_year = day_of_year,
    latitude = latitude, longitude = longitude, animate_sun = animate_sun,
    quality = quality, camera = camera, width = width, height = height,
    background = background, aria_label = aria_label,
    kind = "ggplot", debug = debug
  )
  spec$x$spec$overlay <- overlay
  spec$x$spec$preview <- list(mime = "image/png", data = overlay$data)
  spec
}
