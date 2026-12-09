#' A small example elevation model
#'
#' A small (about 220 x 175 cell) copy of the Port Phillip / Melbourne terrain used in the
#' package demo (Mapzen Terrain Tiles, CC-BY 4.0), so `gputracer()` can be
#' tried straight after installation.
#'
#' @param as `"matrix"` (no extra packages; carries `extent` and `crs`
#'   attributes, which [gputracer()] uses automatically) or `"SpatRaster"`
#'   (needs terra).
#' @return A numeric matrix or a `terra::SpatRaster`, elevation in metres.
#' @source Mapzen Terrain Tiles via AWS Open Data,
#'   <https://registry.opendata.aws/terrain-tiles/>, CC-BY 4.0.
#' @export
#' @examples
#' dem <- gputracer_example()
#' dim(dem)
#' range(dem)
#' gputracer(dem, width = 480, height = 320)
gputracer_example <- function(as = c("matrix", "SpatRaster")) {
  as <- match.arg(as)
  path <- system.file("extdata", "portphillip_256.rds", package = "gputracer")
  if (!nzchar(path)) .gp_stop("The example data is missing from this installation.")
  d <- readRDS(path)
  if (as == "SpatRaster") {
    .gp_require("terra", "gputracer_example(as = \"SpatRaster\")")
    e <- d$extent
    return(terra::rast(d$matrix, extent = terra::ext(e[1], e[2], e[3], e[4]), crs = d$crs))
  }
  m <- d$matrix
  attr(m, "extent") <- d$extent
  attr(m, "crs") <- d$crs
  attr(m, "source") <- d$source
  m
}
