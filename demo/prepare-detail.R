# Regenerate the high-detail Dandenong Ranges demo DEM from AWS Open Data.
#
# Source: Mapzen Terrain Tiles, https://registry.opendata.aws/terrain-tiles/
# Tiles:  https://s3.amazonaws.com/elevation-tiles-prod/geotiff/{z}/{x}/{y}.tif
# Licence: CC-BY 4.0, Mapzen / AWS Open Data.
#
# This is the "detail zoom" fixture. It covers the Dandenong Ranges east of
# Melbourne at zoom 13 (~10 m source pixels). It covers a wider, ~52 km square
# and is resampled to a 4096 x 4096 grid. The checked-in GeoTIFF lets
# `quarto render` work offline.

suppressPackageStartupMessages({
  library(terra)
})

z <- 13L
x_tiles <- 7395:7409
y_tiles <- 5020:5035
base <- sprintf("https://s3.amazonaws.com/elevation-tiles-prod/geotiff/%d", z)
tmp <- tempfile("gputracer-detail-tiles-")
dir.create(tmp)

files <- character()
for (x in x_tiles) {
  for (y in y_tiles) {
    dest <- file.path(tmp, sprintf("%d_%d.tif", x, y))
    url <- sprintf("%s/%d/%d.tif", base, x, y)
    if (!file.exists(dest) || file.info(dest)$size < 1000) {
      message("downloading ", url)
      utils::download.file(url, dest, mode = "wb", quiet = TRUE)
    }
    files <- c(files, dest)
  }
}

# Adjacent tiles can have slightly different extents; mosaic() handles that.
tiles <- lapply(files, terra::rast)
m <- terra::mosaic(terra::sprc(tiles))
m <- terra::project(m, "EPSG:4326")

# ~52 km square at this latitude, with a 0.6 degree longitude span to keep
# the world-space aspect close to 1:1. This is deliberately wider than the
# old 21 km crop so the demo shows the ranges in their regional setting.
target <- terra::ext(145.003, 145.597, -38.097, -37.603)
m <- terra::crop(m, target)

template <- terra::rast(
  extent = target,
  nrows = 4096L,
  ncols = 4096L,
  crs = "EPSG:4326"
)
m <- terra::resample(m, template, method = "bilinear")
# The source tiles include a little bathymetry/edge fill below sea level. This
# is a land detail fixture; clamp it so the palette and height range are not
# dominated by a handful of negative cells.
m <- terra::clamp(m, lower = 0, values = FALSE)

# The DEM tiles meet at hard seams; isolated no-data cells and single-pixel
# spikes at those seams read as needles at close zoom. Fill holes from their
# neighbours and apply a small median filter (about 36 m) to suppress the
# seam artifacts without flattening the ridges.
m <- terra::focal(m, w = 5, fun = "median", na.policy = "only", fillvalue = NA)
m <- terra::focal(m, w = 3, fun = "median", na.policy = "omit")

# Keep the published fixture at 4096 x 4096 after the crop/filter.
m <- terra::resample(m, template, method = "bilinear")

names(m) <- "elevation"

out <- file.path("data", "dandenong_dem_4096.tif")
terra::writeRaster(m, out, overwrite = TRUE, gdal = c("COMPRESS=DEFLATE"))
cat("wrote", out, ":", nrow(m), "x", ncol(m),
    "pixels,", format(file.info(out)$size, big.mark = ","), "bytes\n")
cat("elevation range:", paste(round(terra::minmax(m), 1), collapse = " .. "), "m\n")
