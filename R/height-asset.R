#' Write a compressed f16 height asset
#'
#' `write_height_asset()` writes the same normalised little-endian f16 grid
#' that [gputracer()] embeds, but as a standalone gzip file. Pass the resulting
#' path or URL to `height_url` to keep large DEMs out of the HTML page.
#'
#' @param x A numeric matrix, `terra::SpatRaster`, or `raster::RasterLayer`.
#' @param path Destination path. A `.gz` extension is conventional; the
#'   renderer only needs to know whether the payload is gzip-compressed.
#' @param max_resolution Maximum grid edge for raster inputs. Matrices are
#'   written as supplied; resample them explicitly if needed.
#' @param extent Optional `c(xmin, xmax, ymin, ymax)` for a matrix.
#' @param crs Optional CRS for a matrix.
#' @param transpose Transpose the matrix before writing.
#' @param overwrite Overwrite an existing file.
#'
#' @return Invisibly, a list with `path`, `ncol`, `nrow`, `min`, `max`, and
#'   `bytes`. The same metadata is written next to the asset as
#'   `<path>.json`; [gputracer()] reads it to check that the grid it sends
#'   matches the asset and to use the asset's exact elevation range.
#' @export
#'
#' @seealso The `height_file` argument of [gputracer()], which writes the
#'   asset and points the widget at it in one step.
#' @examples
#' m <- outer(1:8, 1:8, function(i, j) i + j)
#' f <- tempfile(fileext = ".f16.gz")
#' info <- write_height_asset(m, f)
#' str(info)
#' gputracer(m, height_url = f)
#' unlink(c(f, paste0(f, ".json")))
write_height_asset <- function(x, path, max_resolution = 1024L,
                              extent = NULL, crs = NULL, transpose = FALSE,
                              overwrite = FALSE) {
  path <- as.character(path)[1L]
  if (!nzchar(path)) .gp_stop("`path` must be a non-empty file name.")
  if (file.exists(path) && !isTRUE(overwrite)) {
    .gp_stop("`path` already exists; use `overwrite = TRUE` to replace it.")
  }

  grid <- if (inherits(x, "SpatRaster")) {
    .gp_resample_raster(x, max_resolution = max_resolution)
  } else if (inherits(x, "RasterLayer")) {
    .gp_require("terra", "a RasterLayer input")
    .gp_resample_raster(terra::rast(x), max_resolution = max_resolution)
  } else {
    .gp_matrix_grid(x, extent = extent, crs = crs, transpose = transpose)
  }

  .gp_write_height_grid(grid, path)
}

.gp_write_height_grid <- function(grid, path) {
  rng <- .gp_range(grid$matrix)
  norm <- .gp_normalise(grid$matrix, rng[1], rng[2])
  raw <- f16_encode(t(norm))
  gz <- .gp_gzip(raw)

  dir <- dirname(path)
  if (!dir.exists(dir)) dir.create(dir, recursive = TRUE, showWarnings = FALSE)
  con <- file(path, "wb")
  on.exit(close(con), add = TRUE)
  writeBin(gz, con)
  close(con)
  on.exit(NULL, add = FALSE)

  meta <- list(
    path = path,
    ncol = as.integer(grid$ncol),
    nrow = as.integer(grid$nrow),
    min = unname(rng[1]),
    max = unname(rng[2]),
    bytes = length(gz)
  )
  writeLines(jsonlite::toJSON(c(meta[-1], list(encoding = "f16", gzip = TRUE, version = 1L)),
                              auto_unbox = TRUE, digits = NA),
             paste0(path, ".json"))
  invisible(meta)
}

# Metadata for a local height asset: its `.json` sidecar, or NULL when the
# asset is remote or was written by an older version.
.gp_height_asset_meta <- function(url) {
  local <- sub("[?#].*$", "", url)
  if (grepl("^[a-z][a-z0-9+.-]*://", local, ignore.case = TRUE)) return(NULL)
  side <- paste0(local, ".json")
  if (!file.exists(side)) return(NULL)
  tryCatch(jsonlite::fromJSON(side), error = function(e) NULL)
}
