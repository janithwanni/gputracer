#' Update a gputracer widget in Shiny without re-rendering it
#'
#' `gputracerProxy()` returns a handle to a rendered widget. Pass it to
#' `gputracer_update()` to move the sun, the camera, or the water plane in
#' place: the terrain is not re-sent and the GPU state is kept.
#'
#' The widget also reports its camera to Shiny as `input$<outputId>_camera`
#' (a list with `yaw`, `pitch`, `distance`, `target`) whenever it stops
#' moving, so a view can be saved and restored with `camera = `.
#'
#' @param outputId The id passed to [gputracerOutput()].
#' @param session The Shiny session.
#' @return `gputracerProxy()` returns a proxy object; `gputracer_update()`
#'   returns the proxy invisibly, so calls can be piped.
#' @export
#' @examples
#' if (interactive() && requireNamespace("shiny", quietly = TRUE)) {
#'   library(shiny)
#'   ui <- fluidPage(
#'     sliderInput("hour", "Solar time", 6, 20, 12, step = 0.25),
#'     gputracerOutput("map")
#'   )
#'   server <- function(input, output, session) {
#'     output$map <- renderGputracer(gputracer(volcano, water = FALSE))
#'     observeEvent(input$hour, {
#'       gputracerProxy("map") |> gputracer_update(time_of_day = input$hour)
#'     })
#'   }
#'   shinyApp(ui, server)
#' }
gputracerProxy <- function(outputId, session = NULL) {
  .gp_require("shiny", "gputracerProxy()")
  session <- session %||% shiny::getDefaultReactiveDomain()
  if (is.null(session)) .gp_stop("`gputracerProxy()` must be called inside a Shiny session.")
  structure(list(id = session$ns(outputId), session = session), class = "gputracer_proxy")
}

#' @rdname gputracerProxy
#' @param proxy A `gputracerProxy()` object.
#' @param time_of_day Local solar time, 0-24.
#' @param playing `TRUE` to start the daylight cycle, `FALSE` to stop it.
#' @param camera A list with any of `yaw`, `pitch`, `distance`, `target`.
#' @param water_level New water level in input elevation units, or `FALSE`
#'   to hide the water.
#' @param reset_camera `TRUE` to return to the initial view.
#' @export
gputracer_update <- function(proxy, time_of_day = NULL, playing = NULL, camera = NULL,
                             water_level = NULL, reset_camera = FALSE) {
  if (!inherits(proxy, "gputracer_proxy")) .gp_stop("`proxy` must come from gputracerProxy().")
  msg <- list(id = proxy$id)
  if (!is.null(time_of_day)) msg$time <- .gp_scalar_number(time_of_day, "time_of_day", 0, 24)
  if (!is.null(playing)) msg$playing <- .gp_scalar_flag(playing, "playing")
  if (!is.null(camera)) {
    if (!is.list(camera)) .gp_stop("`camera` must be a list.")
    msg$camera <- camera
  }
  if (!is.null(water_level)) {
    msg$water <- if (isFALSE(water_level)) FALSE else .gp_scalar_number(water_level, "water_level")
  }
  if (isTRUE(reset_camera)) msg$resetCamera <- TRUE
  proxy$session$sendCustomMessage("gputracer-update", msg)
  invisible(proxy)
}
