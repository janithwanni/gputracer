# Regenerate the Sri Lanka island demo DEM from SRTM 1-arcsecond tiles.
#
# Source: Mapzen/AWS Terrain Tiles SRTM mirror, CC-BY 4.0.
# Tiles:  https://s3.amazonaws.com/elevation-tiles-prod/skadi/N{lat}/N{lat}E{lon}.hgt.gz
# Source resolution is about 30 m; the browser fixture is 8192 x 8192.

suppressPackageStartupMessages({
  library(terra)
})

tile_dir <- file.path(tempdir(), "gputracer-srilanka-srtm")
dir.create(tile_dir, showWarnings = FALSE)

lats <- 5:9
lons <- 78:82
files <- character()
for (lat in lats) {
  for (lon in lons) {
    dest <- file.path(tile_dir, sprintf("N%02dE%03d.hgt", lat, lon))
    if (!file.exists(dest) || file.info(dest)$size < 1000) {
      url <- sprintf(
        "https://s3.amazonaws.com/elevation-tiles-prod/skadi/N%02d/N%02dE%03d.hgt.gz",
        lat, lat, lon
      )
      gz <- paste0(dest, ".gz")
      message("downloading ", url)
      utils::download.file(url, gz, mode = "wb", quiet = TRUE)
      R.utils::gunzip(gz, dest, overwrite = TRUE, remove = TRUE)
    }
    files <- c(files, dest)
  }
}

tiles <- lapply(files, terra::rast)
m <- terra::mosaic(terra::sprc(tiles))

target <- terra::ext(78, 83, 5, 10)
m <- terra::crop(m, target)
template <- terra::rast(
  extent = target,
  nrows = 8192L,
  ncols = 8192L,
  crs = "EPSG:4326"
)
m <- terra::resample(m, template, method = "bilinear")

# SRTM ocean voids are -32768. Keep a shallow sea floor below the water plane
# so the coast reads cleanly; clamp all sub-sea values to -10 m.
m[m < 0] <- -10
m[is.na(m)] <- -10
names(m) <- "elevation"

out_tif <- file.path("data", "sri_lanka_dem_8192.tif")
terra::writeRaster(m, out_tif, overwrite = TRUE, gdal = c("COMPRESS=DEFLATE"))
cat("wrote", out_tif, ":", nrow(m), "x", ncol(m),
    "pixels,", format(file.info(out_tif)$size, big.mark = ","), "bytes\n")

# Browser payload: row-major little-endian binary16, normalised to 0..1.
# Use the package helper rather than reimplementing the transpose: terra's
# `values()` is row-major, and a manual `matrix(byrow = FALSE)` transposes the
# island. write_height_asset() goes through as.matrix() and stores row-major.
rng <- range(values(m), na.rm = TRUE)
out_gz <- file.path("data", "sri_lanka_dem_8192.f16.gz")
info <- gputracer::write_height_asset(
  m, out_gz, max_resolution = 8192L, overwrite = TRUE
)
cat("wrote", out_gz, ":", format(info$bytes, big.mark = ","), "bytes\n")
cat("elevation range:", round(rng[1], 1), "..", round(rng[2], 1), "m\n")
