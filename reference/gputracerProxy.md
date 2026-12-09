# Update a gputracer widget in Shiny without re-rendering it

`gputracerProxy()` returns a handle to a rendered widget. Pass it to
`gputracer_update()` to move the sun, the camera, or the water plane in
place: the terrain is not re-sent and the GPU state is kept.

## Usage

``` r
gputracerProxy(outputId, session = NULL)

gputracer_update(
  proxy,
  time_of_day = NULL,
  playing = NULL,
  camera = NULL,
  water_level = NULL,
  reset_camera = FALSE
)
```

## Arguments

- outputId:

  The id passed to
  [`gputracerOutput()`](https://janithwanni.github.io/gputracer/reference/gputracerOutput.md).

- session:

  The Shiny session.

- proxy:

  A `gputracerProxy()` object.

- time_of_day:

  Local solar time, 0-24.

- playing:

  `TRUE` to start the daylight cycle, `FALSE` to stop it.

- camera:

  A list with any of `yaw`, `pitch`, `distance`, `target`.

- water_level:

  New water level in input elevation units, or `FALSE` to hide the
  water.

- reset_camera:

  `TRUE` to return to the initial view.

## Value

`gputracerProxy()` returns a proxy object; `gputracer_update()` returns
the proxy invisibly, so calls can be piped.

## Details

The widget also reports its camera to Shiny as `input$<outputId>_camera`
(a list with `yaw`, `pitch`, `distance`, `target`) whenever it stops
moving, so a view can be saved and restored with `camera = `.

## Examples

``` r
if (interactive() && requireNamespace("shiny", quietly = TRUE)) {
  library(shiny)
  ui <- fluidPage(
    sliderInput("hour", "Solar time", 6, 20, 12, step = 0.25),
    gputracerOutput("map")
  )
  server <- function(input, output, session) {
    output$map <- renderGputracer(gputracer(volcano, water = FALSE))
    observeEvent(input$hour, {
      gputracerProxy("map") |> gputracer_update(time_of_day = input$hour)
    })
  }
  shinyApp(ui, server)
}
```
