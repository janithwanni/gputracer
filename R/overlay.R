# Overlay textures: palette LUT, raster texture, and the 2D fallback preview.

.gp_overlay_palette <- function(palette) {
  list(
    mode = "palette",
    width = 256L,
    height = 1L,
    mime = "image/png",
    data = .gp_palette_png(palette)
  )
}

.gp_texture_to_png <- function(texture, width, height, palette = "natural") {
  if (is.character(texture) && length(texture) == 1L) {
    if (!file.exists(texture)) .gp_stop("Texture file not found: ", texture)
    raw <- readBin(texture, "raw", n = file.info(texture)$size)
    if (grepl("\\.png$", texture, ignore.case = TRUE)) {
      return(list(mode = "texture", mime = "image/png",
                  data = .gp_data_uri_png(raw)))
    }
    if (.gp_installed("magick")) {
      img <- magick::image_read(texture)
      raw <- magick::image_write(img, format = "png")
      return(list(mode = "texture", mime = "image/png",
                  data = .gp_data_uri_png(raw)))
    }
    .gp_stop("Non-PNG textures need the 'magick' package.")
  }

  if (inherits(texture, "SpatRaster") || inherits(texture, "RasterLayer")) {
    .gp_require("terra", "a raster texture")
    r <- if (inherits(texture, "SpatRaster")) texture else terra::rast(texture)
    if (terra::nlyr(r) < 3L) {
      r <- terra::resample(
        r,
        terra::rast(ncols = width, nrows = height,
                    extent = terra::ext(r), crs = terra::crs(r)),
        method = "bilinear"
      )
    } else {
      r <- terra::resample(
        r[[1:3]],
        terra::rast(ncols = width, nrows = height,
                    extent = terra::ext(r), crs = terra::crs(r)),
        method = "bilinear"
      )
    }
    a <- terra::as.array(r)
    if (terra::nlyr(r) >= 3L) {
      img <- array(0, c(dim(a)[1L], dim(a)[2L], 4L))
      vals <- a[, , 1:3, drop = FALSE]
      if (max(vals, na.rm = TRUE) <= 1) vals <- vals * 255
      vals[is.na(vals)] <- 0
      img[, , 1:3] <- vals / 255
      img[, , 4L] <- 1
    } else {
      m <- a[, , 1L, drop = FALSE]
      m <- m[, , 1L]
      lo <- min(m, na.rm = TRUE); hi <- max(m, na.rm = TRUE)
      z <- .gp_normalise(m, lo, hi)
      cols <- .gp_palette_colors(palette, 256L)
      idx <- pmin(255L, pmax(0L, as.integer(round(z * 255)))) + 1L
      rgb <- grDevices::col2rgb(cols[idx]) / 255
      img <- array(0, c(dim(z)[1L], dim(z)[2L], 4L))
      img[, , 1L] <- matrix(rgb[1L, ], nrow(z), ncol(z))
      img[, , 2L] <- matrix(rgb[2L, ], nrow(z), ncol(z))
      img[, , 3L] <- matrix(rgb[3L, ], nrow(z), ncol(z))
      img[, , 4L] <- 1
    }
    return(list(mode = "texture", mime = "image/png",
                data = .gp_data_uri_png(
                  .gp_png_write(img, dim(img)[2L], dim(img)[1L])
                )))
  }

  .gp_stop("`texture` must be a PNG/JPEG path, a SpatRaster, or a RasterLayer.")
}
