# Regenerate the narrow 5 m close-up DEM from AWS Open Data.
#
# Source: Mapzen Terrain Tiles, https://registry.opendata.aws/terrain-tiles/
# Tiles:  https://s3.amazonaws.com/elevation-tiles-prod/geotiff/{z}/{x}/{y}.tif
# Licence: CC-BY 4.0, Mapzen / AWS Open Data.
#
# The wide detail fixture is a 52 km z13 block. This one is the narrower
# z14 block used for the close-up: about 21 km across at roughly 5 m/px.

suppressPackageStartupMessages({
  library(terra)
})

z <- 14L
x_tiles <- 14799:14811
y_tiles <- 10050:10063
base <- sprintf("https://s3.amazonaws.com/elevation-tiles-prod/geotiff/%d", z)
tmp <- file.path(tempdir(), "gputracer-z14-tiles")
dir.create(tmp, showWarnings = FALSE)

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

tiles <- lapply(files, terra::rast)
m <- terra::mosaic(terra::sprc(tiles))
m <- terra::project(m, "EPSG:4326")

target <- terra::ext(145.18, 145.42, -37.97, -37.78)
m <- terra::crop(m, target)

template <- terra::rast(
  extent = target,
  nrows = 4096L,
  ncols = 4096L,
  crs = "EPSG:4326"
)
m <- terra::resample(m, template, method = "bilinear")
m <- terra::clamp(m, lower = 0, values = FALSE)

# Remove single-pixel seam spikes while preserving the 5 m ridges.
m <- terra::focal(m, w = 3, fun = "median", na.policy = "omit")
m <- terra::resample(m, template, method = "bilinear")
names(m) <- "elevation"

out <- file.path("data", "dandenong_closeup_4096.tif")
terra::writeRaster(m, out, overwrite = TRUE, gdal = c("COMPRESS=DEFLATE"))
cat("wrote", out, ":", nrow(m), "x", ncol(m),
    "pixels,", format(file.info(out)$size, big.mark = ","), "bytes\n")
cat("elevation range:", paste(round(terra::minmax(m), 1), collapse = " .. "), "m\n")
