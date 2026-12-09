#' Save a gputracer widget as an HTML file
#'
#' A wrapper around [htmlwidgets::saveWidget()] that also copies any streamed
#' height asset (`height_url` / `height_file` pointing at a local file) next to
#' the HTML and rewrites the widget to load it from there, so the folder can
#' be opened or uploaded as it is.
#'
#' @param widget A `gputracer()` widget.
#' @param file Output `.html` path.
#' @param selfcontained Inline JavaScript and CSS into the HTML (needs pandoc).
#'   Streamed height assets always stay separate files.
#' @param title Page title.
#' @param ... Passed to [htmlwidgets::saveWidget()].
#' @return The HTML path, invisibly.
#' @export
#' @examples
#' w <- gputracer(volcano, water = FALSE)
#' out <- file.path(tempdir(), "volcano.html")
#' save_gputracer(w, out, selfcontained = FALSE)
#' file.exists(out)
#' unlink(c(out, file.path(tempdir(), "volcano_files")), recursive = TRUE)
save_gputracer <- function(widget, file, selfcontained = TRUE, title = "gputracer", ...) {
  .gp_require("htmlwidgets", "save_gputracer()")
  if (!inherits(widget, "gputracer")) .gp_stop("`widget` must be a gputracer() widget.")
  file <- as.character(file)[1L]
  out_dir <- dirname(normalizePath(file, mustWork = FALSE))
  dir.create(out_dir, recursive = TRUE, showWarnings = FALSE)

  assets <- attr(widget, "gputracer_assets") %||% character()
  for (a in assets[file.exists(assets)]) {
    dest <- file.path(out_dir, basename(a))
    if (normalizePath(a) != normalizePath(dest, mustWork = FALSE)) {
      file.copy(a, dest, overwrite = TRUE)
      side <- paste0(a, ".json")
      if (file.exists(side)) file.copy(side, paste0(dest, ".json"), overwrite = TRUE)
    }
    widget$x$spec$height$url <- basename(a)
  }
  if (isTRUE(selfcontained) && !(requireNamespace("rmarkdown", quietly = TRUE) &&
                                 rmarkdown::pandoc_available())) {
    .gp_warn("pandoc is not available, so the page is saved with a `_files` folder instead.")
    selfcontained <- FALSE
  }
  htmlwidgets::saveWidget(widget, file, selfcontained = selfcontained, title = title, ...)
  invisible(file)
}
