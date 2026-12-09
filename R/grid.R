# Turn raster/matrix input into the canonical height grid.

.gp_check_resolution <- function(max_resolution) {
  max_resolution <- .gp_scalar_number(max_resolution, "max_resolution", 16, 8192)
  as.integer(round(max_resolution))
}

.gp_resample_raster <- function(x, max_resolution = 1024L) {
  .gp_require("terra", "reading a raster")
  r <- if (inherits(x, "SpatRaster")) x else terra::rast(x)
  e <- terra::ext(r)
  crs <- terra::crs(r, proj = TRUE)
  if (!nzchar(crs)) crs <- NA_character_
  nr <- terra::nrow(r)
  nc <- terra::ncol(r)
  max_resolution <- .gp_check_resolution(max_resolution)

  if (max(nr, nc) > max_resolution) {
    if (nr >= nc) {
      target_nrow <- max_resolution
      target_ncol <- max(1L, as.integer(round(nc * max_resolution / nr)))
    } else {
      target_ncol <- max_resolution
      target_nrow <- max(1L, as.integer(round(nr * max_resolution / nc)))
    }
    template <- terra::rast(
      ncols = target_ncol, nrows = target_nrow, extent = e,
      crs = if (is.na(crs)) "" else crs
    )
    r <- terra::resample(r, template, method = "bilinear")
  }

  m <- terra::as.matrix(r, wide = TRUE)
  list(
    matrix = m,
    extent = list(
      xmin = unname(e$xmin), xmax = unname(e$xmax),
      ymin = unname(e$ymin), ymax = unname(e$ymax),
      crs = crs,
      geographic = isTRUE(terra::is.lonlat(r))
    ),
    nrow = nrow(m),
    ncol = ncol(m)
  )
}

.gp_matrix_grid <- function(x, extent = NULL, crs = NULL, transpose = FALSE) {
  x <- .gp_numeric_matrix(x)
  if (isTRUE(transpose)) x <- t(x)
  if (nrow(x) < 2L || ncol(x) < 2L) {
    .gp_stop("`x` must have at least 2 rows and 2 columns.")
  }
  ext <- .gp_normalise_extent(extent, crs, ncol = ncol(x), nrow = nrow(x))
  list(matrix = x, extent = ext, nrow = nrow(x), ncol = ncol(x))
}

.gp_quality <- function(quality) {
  match.arg(quality, c("balanced", "performance", "high"))
}

.gp_height_scale <- function(exaggeration, zscale, elev_range, ncol) {
  if (!is.null(zscale)) {
    zscale <- .gp_scalar_number(zscale, "zscale", 1e-9, Inf)
    hs <- elev_range / zscale / ncol
    return(min(max(hs, 0.02), 0.5))
  }
  min(max(0.15 * exaggeration, 0.02), 0.5)
}

.gp_camera <- function(camera, aspect) {
  default <- list(
    yaw = 0,
    pitch = 20,
    distance = 1.9,
    target = unname(c(aspect / 2, 0.05, 0.5))
  )
  if (is.null(camera)) return(default)
  if (!is.list(camera)) .gp_stop("`camera` must be a list.")
  out <- utils::modifyList(default, camera)
  # Any angle is fine; wrap it to [-180, 180).
  out$yaw <- (.gp_scalar_number(out$yaw, "camera$yaw") + 180) %% 360 - 180
  out$pitch <- .gp_scalar_number(out$pitch, "camera$pitch", 1, 89)
  out$distance <- .gp_scalar_number(out$distance, "camera$distance", 0.02, 12)
  if (length(out$target) != 3L || !is.numeric(out$target)) {
    .gp_stop("`camera$target` must be a numeric vector of length 3.")
  }
  out$target <- unname(as.numeric(out$target))
  out
}
