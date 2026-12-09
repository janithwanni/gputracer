# Shiny bindings for gputracer

`gputracerOutput()` places a widget in a Shiny UI; `renderGputracer()`
fills it from the server. To change a rendered widget without re-sending
the terrain, use
[`gputracerProxy()`](https://janithwanni.github.io/gputracer/reference/gputracerProxy.md).

## Usage

``` r
gputracerOutput(outputId, width = "100%", height = "560px")

renderGputracer(expr, env = parent.frame(), quoted = FALSE)
```

## Arguments

- outputId:

  Output variable to read from.

- width, height:

  CSS size, such as `"100%"` or `"560px"`.

- expr:

  A
  [`gputracer()`](https://janithwanni.github.io/gputracer/reference/gputracer.md)
  expression.

- env:

  The environment in which to evaluate `expr`.

- quoted:

  Whether `expr` is already quoted.

## Value

`gputracerOutput()` returns a Shiny UI element; `renderGputracer()`
returns a render function for the server.

## Examples

``` r
if (interactive() && requireNamespace("shiny", quietly = TRUE)) {
  library(shiny)
  ui <- fluidPage(gputracerOutput("map"))
  server <- function(input, output, session) {
    output$map <- renderGputracer(gputracer(volcano, water = FALSE))
  }
  shinyApp(ui, server)
}
```
