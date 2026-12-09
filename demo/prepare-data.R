# Regenerate the Port Phillip / Melbourne demo DEM from AWS Open Data.
#
# Source: Mapzen Terrain Tiles, https://registry.opendata.aws/terrain-tiles/
# Tiles:  https://s3.amazonaws.com/elevation-tiles-prod/geotiff/{z}/{x}/{y}.tif
# Licence: CC-BY 4.0, Mapzen / AWS Open Data.
#
# The checked-in fixture is a small, offline copy so `quarto render` does not
# need network access. Run this script only when you want to refresh it.

suppressPackageStartupMessages({
  library(terra)
})

z <- 11L
x_tiles <- 1843:1850
y_tiles <- 1255:1260
base <- sprintf("https://s3.amazonaws.com/elevation-tiles-prod/geotiff/%d", z)
tmp <- tempfile("gputracer-tiles-")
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
# (rast(files) fails with "extents do not match" for some neighbours.)
tiles <- lapply(files, terra::rast)
m <- terra::mosaic(terra::sprc(tiles))
m <- terra::project(m, "EPSG:4326")
target <- terra::ext(144.316, 145.371, -38.411, -37.579)
m <- terra::crop(m, target)
m <- terra::aggregate(m, fact = 3, fun = "mean", na.rm = TRUE)
names(m) <- "elevation"

out <- file.path("data", "portphillip_dem_1024.tif")
terra::writeRaster(m, out, overwrite = TRUE, gdal = c("COMPRESS=DEFLATE"))
cat("wrote", out, ":", nrow(m), "x", ncol(m),
    "pixels,", format(file.info(out)$size, big.mark = ","), "bytes\n")
cat("elevation range:", paste(round(terra::minmax(m), 1), collapse = " .. "), "m\n")
