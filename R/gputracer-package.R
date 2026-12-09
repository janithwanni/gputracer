#' gputracer: interactive WebGPU terrain from R
#'
#' gputracer turns an elevation grid into an interactive 3D landscape that
#' renders in the reader's browser with 'WebGPU'. R prepares a compact,
#' compressed height field, a colour overlay and a solar path; the browser
#' builds a level-of-detail terrain mesh on the GPU, casts sun shadows, and
#' lets the reader orbit, zoom and move the sun.
#'
#' @section Main functions:
#' * [gputracer()] renders a matrix, `terra::SpatRaster`, `raster::RasterLayer`,
#'   `sf` polygons, or a `ggplot`.
#' * [gputracer_example()] returns a small bundled elevation model.
#' * [save_gputracer()] writes a widget to an HTML file.
#' * [write_height_asset()] writes a large grid to a side file that the page
#'   streams, instead of embedding it.
#' * [gputracerOutput()], [renderGputracer()], [gputracerProxy()] and
#'   [gputracer_update()] use the widget in Shiny.
#'
#' @section Browser support:
#' Viewing the widget needs a browser with 'WebGPU': Chrome or Edge 113+,
#' Safari 18+, or Firefox with 'WebGPU' enabled. Without it the widget shows a
#' static shaded preview and explains how to enable 'WebGPU'.
#'
#' @section Learn more:
#' * `vignette("gputracer")`: getting started.
#' * `vignette("architecture")`: how R and the browser divide the work.
#' * The how-to guides on the package website.
#'
#' @keywords internal
"_PACKAGE"
