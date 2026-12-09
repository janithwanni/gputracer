# Internal helpers shared by the gputracer methods. None of these touch the
# browser; they only prepare the JSON-safe spec.

`%||%` <- function(x, y) if (is.null(x)) y else x

.gp_stop <- function(...) stop(..., call. = FALSE)
.gp_warn <- function(...) warning(..., call. = FALSE)

.gp_installed <- function(pkg) {
  requireNamespace(pkg, quietly = TRUE)
}

.gp_require <- function(pkg, what) {
  if (!.gp_installed(pkg)) {
    .gp_stop("Package '", pkg, "' is required for ", what, ".")
  }
  invisible(TRUE)
}

.gp_scalar_number <- function(x, name, min = -Inf, max = Inf) {
  if (!is.numeric(x) || length(x) != 1L || is.na(x) || !is.finite(x)) {
    .gp_stop("`", name, "` must be one finite number.")
  }
  if (x < min || x > max) {
    .gp_stop("`", name, "` must be between ", min, " and ", max, ".")
  }
  as.numeric(x)
}

.gp_scalar_flag <- function(x, name) {
  if (!is.logical(x) || length(x) != 1L || is.na(x)) {
    .gp_stop("`", name, "` must be TRUE or FALSE.")
  }
  x
}

.gp_numeric_matrix <- function(x, name = "x") {
  if (is.data.frame(x)) x <- as.matrix(x)
  if (!is.matrix(x) || !is.numeric(x)) {
    .gp_stop("`", name, "` must be a numeric matrix.")
  }
  storage.mode(x) <- "double"
  x
}

.gp_range <- function(x) {
  x <- as.numeric(x)
  x <- x[is.finite(x)]
  if (!length(x)) return(c(0, 0))
  range(x)
}

.gp_normalise <- function(x, lo, hi) {
  if (!is.finite(lo) || !is.finite(hi) || hi <= lo) return(x * 0)
  out <- (x - lo) / (hi - lo)
  out[!is.finite(out)] <- 0
  pmin(pmax(out, 0), 1)
}

.gp_fill_na <- function(x, value) {
  x[is.na(x)] <- value
  x
}

# --- half-float -------------------------------------------------------------

# Convert numeric values to IEEE 754 binary16 bit patterns (integers 0..65535).
to_half_bits <- function(x) {
  x <- as.numeric(x)
  n <- length(x)
  if (!n) return(integer())
  bits32 <- readBin(
    writeBin(x, raw(), size = 4L, endian = "little"),
    integer(), n = n, size = 4L, endian = "little"
  )
  sign <- bitwAnd(bitwShiftR(bits32, 16L), 0x8000L)
  exp32 <- bitwAnd(bitwShiftR(bits32, 23L), 0xFFL)
  mant <- bitwAnd(bits32, 0x7FFFFFL)

  out <- integer(n)
  zero <- exp32 == 0L & mant == 0L
  out[zero] <- sign[zero]

  normal <- exp32 > 0L & exp32 < 0xFFL
  if (any(normal)) {
    e <- exp32[normal] - 112L
    m <- mant[normal] + 0x1000L
    carry <- m >= 0x800000L
    m[carry] <- 0L
    e[carry] <- e[carry] + 1L
    inf <- e >= 31L
    h <- bitwOr(
      bitwOr(sign[normal], bitwShiftL(pmin(e, 31L), 10L)),
      bitwShiftR(m, 13L)
    )
    h[inf] <- bitwOr(sign[normal][inf], 0x7C00L)
    out[normal] <- h
  }

  # Values below the smallest f16 subnormal (2^-24, exp32 < 103) flush to a
  # signed zero. Without this, bitwShiftR() got shifts above 31 and returned NA.
  tiny <- exp32 > 0L & exp32 < 103L
  out[tiny] <- sign[tiny]
  sub <- exp32 >= 103L & exp32 <= 112L
  if (any(sub)) {
    shift <- 126L - exp32[sub]
    m <- bitwShiftR(0x800000L + mant[sub], shift)
    m <- pmin(m, 0x3FFL)
    out[sub] <- bitwOr(sign[sub], m)
  }

  out[is.na(x)] <- 0L
  out[is.nan(x)] <- 0x7E00L
  out[is.infinite(x) & x > 0] <- 0x7C00L
  out[is.infinite(x) & x < 0] <- 0xFC00L
  as.integer(out)
}

half_bits_to_numeric <- function(bits) {
  bits <- as.integer(bits)
  sign <- ifelse(bitwAnd(bits, 0x8000L) != 0L, -1, 1)
  exp <- bitwAnd(bitwShiftR(bits, 10L), 0x1FL)
  mant <- bitwAnd(bits, 0x3FFL)
  out <- numeric(length(bits))
  out[exp == 0L] <- sign[exp == 0L] * (mant[exp == 0L] / 1024) * 2^-14
  nrm <- exp > 0L & exp < 31L
  out[nrm] <- sign[nrm] * (1 + mant[nrm] / 1024) * 2^(exp[nrm] - 15)
  out[exp == 31L & mant == 0L] <- sign[exp == 31L & mant == 0L] * Inf
  out[exp == 31L & mant != 0L] <- NaN
  out
}

# Write binary16 bit patterns as little-endian byte pairs. R's writeBin() does
# not support size = 2 on every platform, so the bytes are written by hand.
half_bits_raw <- function(bits) {
  bits <- as.integer(bits)
  lo <- bitwAnd(bits, 255L)
  hi <- bitwAnd(bitwShiftR(bits, 8L), 255L)
  as.raw(rbind(lo, hi))
}

half_raw_bits <- function(raw) {
  raw <- as.raw(raw)
  if (length(raw) %% 2L) .gp_stop("Half-float payload has an odd byte length.")
  lo <- as.integer(raw[seq(1L, length(raw), by = 2L)])
  hi <- as.integer(raw[seq(2L, length(raw), by = 2L)])
  as.integer(lo + 256L * hi)
}

f16_encode <- function(x) half_bits_raw(to_half_bits(x))
f16_decode <- function(raw) half_bits_to_numeric(half_raw_bits(raw))

# --- compression and base64 -------------------------------------------------

.gp_gzip <- function(raw) {
  # memCompress(type = "gzip") writes a zlib stream without the gzip header
  # on some R builds; gzfile() is the portable way to get an RFC 1952 file.
  f <- tempfile(fileext = ".gz")
  on.exit(unlink(f), add = TRUE)
  con <- gzfile(f, "wb")
  on.exit(try(close(con), silent = TRUE), add = TRUE)
  writeBin(as.raw(raw), con)
  close(con)
  readBin(f, "raw", n = file.info(f)$size)
}

.gp_gunzip <- function(raw) {
  f <- tempfile(fileext = ".gz")
  on.exit(unlink(f), add = TRUE)
  writeBin(as.raw(raw), f)
  con <- gzfile(f, "rb")
  on.exit(try(close(con), silent = TRUE), add = TRUE)
  # Read in chunks until EOF: a single readBin(n = 1e8) silently truncated
  # payloads over 100 MB (an 8192 x 8192 f16 grid is 134 MB).
  chunks <- list()
  repeat {
    chunk <- readBin(con, "raw", n = 64L * 1024L * 1024L)
    if (!length(chunk)) break
    chunks[[length(chunks) + 1L]] <- chunk
  }
  close(con)
  if (!length(chunks)) return(raw())
  do.call(c, chunks)
}

.gp_base64 <- function(raw) {
  out <- jsonlite::base64_enc(as.raw(raw))
  gsub("[\r\n]", "", out)
}

.gp_unbase64 <- function(txt) jsonlite::base64_dec(txt)

.gp_data_uri_png <- function(raw) {
  paste0("data:image/png;base64,", .gp_base64(raw))
}

# Encode a normalised height field and return the JSON-safe height block.
.gp_height_block <- function(norm, na_count = 0L) {
  # Texture rows are top-to-bottom: encode row-major.
  raw <- f16_encode(t(norm))
  gz <- .gp_gzip(raw)
  list(
    encoding = "f16",
    byteLength = length(raw),
    data = .gp_base64(gz),
    naCount = as.integer(na_count)
  )
}

# --- PNG --------------------------------------------------------------------

.gp_png_device <- function(filename, width, height, bg = "transparent") {
  width <- max(1L, as.integer(width))
  height <- max(1L, as.integer(height))
  if (.gp_installed("ragg")) {
    ragg::agg_png(filename, width = width, height = height,
                  units = "px", background = bg)
  } else {
    type <- if (capabilities("cairo")) "cairo" else getOption("bitmapType", "quartz")
    grDevices::png(filename, width = width, height = height,
                   units = "px", bg = bg, type = type)
  }
}

.gp_png_raw <- function(width, height, draw, bg = "transparent") {
  f <- tempfile(fileext = ".png")
  on.exit(unlink(f), add = TRUE)
  .gp_png_device(f, width, height, bg = bg)
  ok <- FALSE
  on.exit({
    if (grDevices::dev.cur() > 1L) grDevices::dev.off()
    if (!ok) .gp_stop("Could not render the PNG overlay.")
  }, add = TRUE)
  draw()
  grDevices::dev.off()
  ok <- TRUE
  readBin(f, "raw", n = file.info(f)$size)
}

.gp_png_write <- function(img, width, height) {
  # img: numeric array, height x width x 4, values in [0, 1].
  if (.gp_installed("png")) {
    return(png::writePNG(img, target = raw()))
  }
  .gp_png_raw(width, height, function() {
    graphics::par(mar = c(0, 0, 0, 0), oma = c(0, 0, 0, 0))
    graphics::plot.new()
    graphics::plot.window(c(0, 1), c(0, 1), xaxs = "i", yaxs = "i")
    graphics::rasterImage(grDevices::as.raster(img[, , 1:4]), 0, 0, 1, 1)
  })
}

# --- palettes ---------------------------------------------------------------

.gp_palette_stops <- function(name) {
  switch(
    name,
    natural = c("#3f6247", "#5d7d4e", "#7f9756", "#a0aa63",
                "#c0b273", "#ddc996", "#f0e6c8", "#fbf7ec"),
    terrain = c("#1a3b5c", "#2f6b4f", "#7c9a4e", "#c2a766",
                "#b0784f", "#e8ddc8", "#ffffff"),
    viridis = c("#440154", "#3b528b", "#21918c", "#5ec962", "#fde725"),
    grey = c("#101010", "#f0f0f0"),
    .gp_stop("Unknown palette '", name, "'.")
  )
}

.gp_palette_colors <- function(name, n = 256L) {
  if (length(name) > 1L || grepl("^#", name[[1L]])) {
    cols <- as.character(name)
    if (!length(cols)) .gp_stop("`palette` must not be empty.")
    if (length(cols) == 1L) cols <- rep(cols, 2L)
    return(grDevices::colorRampPalette(cols)(n))
  }
  grDevices::colorRampPalette(.gp_palette_stops(name))(n)
}

.gp_palette_png <- function(name) {
  cols <- .gp_palette_colors(name)
  rgb <- grDevices::col2rgb(cols) / 255
  img <- array(0, c(1L, length(cols), 4L))
  img[1L, , 1:3] <- t(rgb)
  img[1L, , 4L] <- 1
  .gp_data_uri_png(.gp_png_write(img, length(cols), 1L))
}

# A small hillshaded 2D preview, used by the no-WebGPU fallback and the post.
.gp_preview_png <- function(norm, palette = "natural", water = NULL,
                            max_side = 640L) {
  nr <- nrow(norm)
  nc <- ncol(norm)
  step <- max(1L, ceiling(max(nr, nc) / max_side))
  idx_r <- seq(1L, nr, by = step)
  idx_c <- seq(1L, nc, by = step)
  z <- norm[idx_r, idx_c, drop = FALSE]
  nr <- nrow(z); nc <- ncol(z)

  dx <- cbind(z[, -1, drop = FALSE] - z[, -ncol(z), drop = FALSE], 0)
  dy <- rbind(z[-1, , drop = FALSE] - z[-nrow(z), , drop = FALSE], 0)
  shade <- 0.55 + 0.45 * (dx * -0.7 + dy * -0.7) * 4
  shade <- pmin(pmax(shade, 0.25), 1.25)

  cols <- .gp_palette_colors(palette, 256L)
  index <- pmin(255L, pmax(0L, as.integer(round(z * 255)))) + 1L
  rgb <- grDevices::col2rgb(cols[index]) / 255
  img <- array(0, c(nr, nc, 4L))
  img[, , 1L] <- matrix(rgb[1L, ], nr, nc) * matrix(shade, nr, nc)
  img[, , 2L] <- matrix(rgb[2L, ], nr, nc) * matrix(shade, nr, nc)
  img[, , 3L] <- matrix(rgb[3L, ], nr, nc) * matrix(shade, nr, nc)
  img[, , 4L] <- 1
  if (!is.null(water) && is.finite(water)) {
    wet <- z < water
    img[, , 1L][wet] <- 0.05
    img[, , 2L][wet] <- 0.16
    img[, , 3L][wet] <- 0.24
  }
  img[] <- pmin(pmax(img, 0), 1)
  .gp_data_uri_png(.gp_png_write(img, nc, nr))
}

# --- misc -------------------------------------------------------------------

.gp_aspect <- function(extent) {
  dx <- extent$xmax - extent$xmin
  dy <- extent$ymax - extent$ymin
  if (!is.finite(dx) || !is.finite(dy) || dx <= 0 || dy <= 0) return(1)
  if (isTRUE(extent$geographic)) {
    mid <- (extent$ymin + extent$ymax) / 2
    dx <- dx * cos(mid * pi / 180)
  }
  unname(dx / dy)
}

# Without an extent, each cell is a unit square, so the aspect ratio follows
# the matrix shape (ncol / nrow) instead of stretching it to a square.
.gp_default_extent <- function(ncol = 1, nrow = 1) {
  list(xmin = 0, xmax = ncol, ymin = 0, ymax = nrow,
       crs = NA_character_, geographic = FALSE)
}

.gp_normalise_extent <- function(extent = NULL, crs = NULL, ncol = 1, nrow = 1) {
  if (is.null(extent)) {
    e <- .gp_default_extent(ncol, nrow)
  } else if (inherits(extent, "SpatExtent")) {
    e <- list(xmin = unname(extent$xmin), xmax = unname(extent$xmax),
              ymin = unname(extent$ymin), ymax = unname(extent$ymax))
  } else if (is.numeric(extent) && length(extent) == 4L) {
    e <- list(xmin = unname(extent[1L]), xmax = unname(extent[2L]),
              ymin = unname(extent[3L]), ymax = unname(extent[4L]))
  } else if (is.list(extent) && all(c("xmin", "xmax", "ymin", "ymax") %in% names(extent))) {
    e <- lapply(extent[c("xmin", "xmax", "ymin", "ymax")], unname)
  } else {
    .gp_stop("`extent` must be NULL, a numeric c(xmin, xmax, ymin, ymax), or a SpatExtent.")
  }
  e$crs <- if (is.null(crs)) NA_character_ else as.character(crs)
  e$geographic <- .gp_is_lonlat(e$crs)
  if (e$xmax <= e$xmin || e$ymax <= e$ymin) {
    .gp_stop("`extent` must have xmax > xmin and ymax > ymin.")
  }
  e
}

# Is a CRS string geographic (longitude/latitude)? Asks sf when it is
# installed. The fallback only accepts unambiguous spellings: a datum name such
# as "WGS84" also appears in projected CRSs ("+proj=utm +datum=WGS84",
# "WGS 84 / UTM zone 55S"), which the old pattern misread as lon/lat.
.gp_is_lonlat <- function(crs) {
  if (is.null(crs) || length(crs) != 1L || is.na(crs) || !nzchar(crs)) return(FALSE)
  if (.gp_installed("sf")) {
    ans <- tryCatch(sf::st_is_longlat(sf::st_crs(crs)), error = function(e) NA)
    if (!is.na(ans)) return(isTRUE(ans))
  }
  grepl("^\\s*(EPSG:4326|EPSG:4269|EPSG:4283|EPSG:7844|OGC:CRS84|CRS84)\\s*$", crs, ignore.case = TRUE) ||
    grepl("\\+proj=(longlat|lonlat|latlong|latlon)\\b", crs, ignore.case = TRUE)
}

.gp_center_lonlat <- function(extent) {
  if (is.null(extent) || is.na(extent$crs)) return(NULL)
  lon <- (extent$xmin + extent$xmax) / 2
  lat <- (extent$ymin + extent$ymax) / 2
  if (isTRUE(extent$geographic)) return(c(lon = lon, lat = lat))
  if (!.gp_installed("sf")) return(NULL)
  xy <- sf::st_as_sf(
    data.frame(x = lon, y = lat),
    coords = c("x", "y"), crs = extent$crs
  )
  ll <- sf::st_coordinates(sf::st_transform(xy, 4326))
  c(lon = unname(ll[1L, 1L]), lat = unname(ll[1L, 2L]))
}
