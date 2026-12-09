# sf polygons -> height field + rasterised colour overlay.

.gp_utm_epsg <- function(x) {
  g <- sf::st_geometry(x)
  centre <- sf::st_transform(sf::st_centroid(sf::st_union(g)), 4326)
  ll <- sf::st_coordinates(centre)[1L, ]
  zone <- floor((ll[1L] + 180) / 6) + 1L
  if (ll[2L] >= 0) 32600L + zone else 32700L + zone
}

.gp_sf_column <- function(x, col, arg, default = NULL) {
  if (is.null(col)) return(default)
  if (is.character(col) && length(col) == 1L && col %in% names(x)) {
    return(x[[col]])
  }
  if (length(col) == nrow(x)) return(col)
  .gp_stop("`", arg, "` must be a column name, a vector of length ",
           nrow(x), ", or NULL.")
}

.gp_sf_fills <- function(x, fill_col, height_vals, palette) {
  if (is.null(fill_col)) {
    vals <- height_vals
    if (length(unique(vals)) == 1L) return(rep("grey62", nrow(x)))
    cols <- .gp_palette_colors(palette, 256L)
    idx <- as.integer(cut(vals, breaks = 256L, labels = FALSE,
                          include.lowest = TRUE))
    return(cols[pmax(1L, pmin(256L, idx))])
  }
  vals <- .gp_sf_column(x, fill_col, "fill_col")
  if (is.character(vals) &&
      all(vals %in% grDevices::colors() | grepl("^#", vals))) {
    return(vals)
  }
  if (is.factor(vals) || is.character(vals)) {
    f <- factor(vals)
    return(grDevices::hcl.colors(nlevels(f), "Dark 3")[as.integer(f)])
  }
  if (!is.numeric(vals)) .gp_stop("`fill_col` must be numeric, categorical, or colours.")
  vals[is.na(vals)] <- min(vals, na.rm = TRUE)
  cols <- .gp_palette_colors(palette, 256L)
  idx <- as.integer(cut(vals, breaks = 256L, labels = FALSE,
                        include.lowest = TRUE))
  cols[pmax(1L, pmin(256L, idx))]
}

#' @rdname gputracer
#' @export
gputracer.sf <- function(x, height_col = NULL, fill_col = NULL,
                         border_col = "#1b1b1b", border_lwd = 0.6,
                         label_col = NULL, base_height = 0, crs = NULL,
                         texture = NULL, palette = "natural",
                         water = FALSE, water_level = 0,
                         exaggeration = 1, zscale = NULL,
                         max_resolution = 1024L,
                         overlay_resolution = 2048L,
                         sun_azimuth = NULL, sun_elevation = NULL,
                         time_of_day = 18, day_of_year = 172,
                         latitude = NULL, longitude = NULL,
                         animate_sun = FALSE,
                         quality = c("balanced", "performance", "high"),
                         camera = NULL, width = NULL, height = NULL,
                         background = "#0b1020", aria_label = NULL,
                         debug = FALSE, ...) {
  .gp_require("sf", "an sf input")
  .gp_require("terra", "an sf input")
  if (!inherits(x, "sf")) .gp_stop("`x` must inherit from sf.")
  geom_type <- unique(as.character(sf::st_geometry_type(x)))
  if (!all(geom_type %in% c("POLYGON", "MULTIPOLYGON"))) {
    .gp_stop("Only POLYGON and MULTIPOLYGON sf geometries are supported; got ",
             paste(geom_type, collapse = ", "), ".")
  }
  if (is.na(sf::st_crs(x))) {
    .gp_warn("`x` has no CRS; assuming EPSG:4326.")
    sf::st_crs(x) <- 4326
  }

  base_height <- .gp_scalar_number(base_height, "base_height", -Inf, Inf)
  height_vals <- .gp_sf_column(x, height_col, "height_col", rep(0, nrow(x)))
  if (!is.numeric(height_vals)) .gp_stop("`height_col` must be numeric.")
  height_vals[is.na(height_vals)] <- base_height
  height_vals <- pmax(height_vals, base_height)

  if (!is.null(crs)) {
    xp <- sf::st_transform(x, crs)
  } else if (isTRUE(sf::st_is_longlat(x))) {
    xp <- sf::st_transform(x, .gp_utm_epsg(x))
  } else {
    xp <- x
  }
  xp$..gp_height <- height_vals
  bb <- sf::st_bbox(xp)
  dx <- bb["xmax"] - bb["xmin"]
  dy <- bb["ymax"] - bb["ymin"]
  if (!is.finite(dx) || !is.finite(dy) || dx <= 0 || dy <= 0) {
    .gp_stop("The sf bounding box is empty or degenerate.")
  }
  pad_x <- 0.02 * dx
  pad_y <- 0.02 * dy
  xmin <- unname(bb["xmin"] - pad_x); xmax <- unname(bb["xmax"] + pad_x)
  ymin <- unname(bb["ymin"] - pad_y); ymax <- unname(bb["ymax"] + pad_y)
  dx <- xmax - xmin; dy <- ymax - ymin

  res <- .gp_check_resolution(max_resolution)
  if (dx >= dy) {
    nx <- res
    ny <- max(2L, as.integer(round(res * dy / dx)))
  } else {
    ny <- res
    nx <- max(2L, as.integer(round(res * dx / dy)))
  }
  template <- terra::rast(
    ncols = nx, nrows = ny,
    xmin = xmin, xmax = xmax, ymin = ymin, ymax = ymax,
    crs = sf::st_crs(xp)$wkt
  )
  height_r <- terra::rasterize(
    terra::vect(xp), template, field = "..gp_height",
    fun = "max", background = base_height
  )
  height_m <- terra::as.matrix(height_r, wide = TRUE)
  height_m[is.na(height_m)] <- base_height
  height_m <- pmax(height_m, base_height)

  ow <- as.integer(min(2048L, max(64L, overlay_resolution)))
  oh <- max(1L, as.integer(round(ow * nrow(height_m) / ncol(height_m))))
  if (is.null(texture)) {
    cols <- .gp_sf_fills(x, fill_col, height_vals, palette)
    border <- rep(border_col, length.out = nrow(xp))
    raw <- .gp_png_raw(ow, oh, function() {
      graphics::par(mar = c(0, 0, 0, 0), oma = c(0, 0, 0, 0),
                    xaxs = "i", yaxs = "i")
      graphics::plot(
        sf::st_geometry(xp), col = cols, border = border,
        lwd = border_lwd, axes = FALSE,
        xlim = c(xmin, xmax), ylim = c(ymin, ymax), asp = 1
      )
      if (!is.null(label_col)) {
        labels <- .gp_sf_column(x, label_col, "label_col")
        xy <- sf::st_coordinates(sf::st_point_on_surface(xp))
        graphics::text(xy[, 1L], xy[, 2L], labels = as.character(labels),
                       cex = 3.2, col = "#111111")
      }
    }, bg = "transparent")
    overlay <- list(
      mode = "texture", width = ow, height = oh,
      mime = "image/png", data = .gp_data_uri_png(raw)
    )
  } else {
    overlay <- .gp_texture_to_png(texture, ow, oh, palette)
    overlay$width <- ow
    overlay$height <- oh
  }

  grid <- list(
    matrix = height_m,
    extent = list(
      xmin = xmin, xmax = xmax, ymin = ymin, ymax = ymax,
      crs = sf::st_crs(xp)$wkt,
      geographic = FALSE
    ),
    nrow = nrow(height_m), ncol = ncol(height_m)
  )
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
    height_scale_override = if (is.null(zscale)) 0.12 * exaggeration else NULL,
    kind = "sf", debug = debug
  )
  spec$x$spec$overlay <- overlay
  spec$x$spec$preview <- list(mime = "image/png", data = overlay$data)
  spec
}
