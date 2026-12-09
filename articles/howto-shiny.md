# How to use gputracer in Shiny

gputracer works like any htmlwidget in Shiny. It also has a **proxy**
for changing a map that is already on screen (sun, camera, water)
without sending the terrain again, and it reports the reader’s camera
back to the server.

## Output and render

``` r
library(shiny)
library(gputracer)

ui <- fluidPage(
  gputracerOutput("map", height = "600px")
)

server <- function(input, output, session) {
  output$map <- renderGputracer({
    gputracer(gputracer_example(), exaggeration = 2)
  })
}

shinyApp(ui, server)
```

[`renderGputracer()`](https://janithwanni.github.io/gputracer/reference/gputracerOutput.md)
re-runs when its inputs change, rebuilding the widget and re-sending the
heights. That is right when the **data** changes (a new area, a new
layer). For everything else, use the proxy.

## Change the map in place

`gputracerProxy("map")` refers to the rendered widget;
[`gputracer_update()`](https://janithwanni.github.io/gputracer/reference/gputracerProxy.md)
sends it a small message:

``` r
ui <- fluidPage(
  sliderInput("hour", "Solar time", min = 5, max = 21, value = 17, step = 0.25),
  sliderInput("sea", "Sea level (m)", min = 0, max = 100, value = 0),
  actionButton("reset", "Reset view"),
  gputracerOutput("map", height = "600px")
)

server <- function(input, output, session) {
  output$map <- renderGputracer({
    gputracer(gputracer_example(), exaggeration = 2, day_of_year = 355)
  })

  map <- gputracerProxy("map")
  observeEvent(input$hour,  gputracer_update(map, time_of_day = input$hour))
  observeEvent(input$sea,   gputracer_update(map, water_level = input$sea))
  observeEvent(input$reset, gputracer_update(map, reset_camera = TRUE))
}

shinyApp(ui, server)
```

[`gputracer_update()`](https://janithwanni.github.io/gputracer/reference/gputracerProxy.md)
accepts:

| Argument | Effect |
|----|----|
| `time_of_day` | move the sun (clamped to daylight) |
| `playing` | `TRUE` / `FALSE` to start or stop the daylight cycle |
| `camera` | `list(yaw, pitch, distance, target)`; missing fields are kept |
| `water_level` | a level in elevation units, or `FALSE` to hide the water |
| `reset_camera` | `TRUE` to return to the starting view |

It returns the proxy, so updates can be chained with `|>`.

## Read the camera back

When the reader stops moving the view, the widget sets
`input$<outputId>_camera` to a list in the same shape `camera =` takes.
Use it to save views, sync two maps, or show the current heading:

``` r
server <- function(input, output, session) {
  output$left  <- renderGputracer(gputracer(gputracer_example()))
  output$right <- renderGputracer(gputracer(gputracer_example(), palette = "viridis"))

  # Keep the right-hand map pointing where the left-hand one points
  observeEvent(input$left_camera, {
    gputracer_update(gputracerProxy("right"), camera = input$left_camera)
  })
}
```

## Modules

Inside a Shiny module,
[`gputracerProxy()`](https://janithwanni.github.io/gputracer/reference/gputracerProxy.md)
applies the module namespace itself, so pass the bare id, just as for
`output$...`:

``` r
mapServer <- function(id) {
  moduleServer(id, function(input, output, session) {
    output$map <- renderGputracer(gputracer(gputracer_example()))
    observeEvent(input$hour, gputracerProxy("map") |>
                   gputracer_update(time_of_day = input$hour))
  })
}
```

## Tips

- Render the widget once and drive it with the proxy; rebuilding an
  8192-cell terrain on every slider move is slow.
- A large DEM is best streamed with `height_file`, written to a folder
  Shiny serves (`www/` or
  [`addResourcePath()`](https://rdrr.io/pkg/shiny/man/resourcePaths.html)),
  so the HTML stays small.
- Each widget uses its own GPU context. Browsers limit how many can be
  live at once (often 8–16); use tabs or a single map for many layers.
