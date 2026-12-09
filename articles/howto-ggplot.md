# How to turn a ggplot into 3D

[`gputracer()`](https://janithwanni.github.io/gputracer/reference/gputracer.md)
accepts a `ggplot` and raises it by its fill (or colour) aesthetic, like
[`rayshader::plot_gg()`](https://www.rayshader.com/reference/plot_gg.html),
but as an interactive WebGPU widget rather than an `rgl` scene.

This method needs `rayshader` (and so `rgl`). On a machine without a
display, for example a server or CI, set
`Sys.setenv(RGL_USE_NULL = "TRUE")` before `rayshader` is loaded.

## A tile plot

``` r
library(gputracer)
library(ggplot2)

p <- ggplot(faithfuld, aes(waiting, eruptions, fill = density)) +
  geom_tile() +
  scale_fill_viridis_c()

gputracer(p, max_resolution = 512)
```

What happens:

1.  `rayshader::plot_gg(save_height_matrix = TRUE)` turns the plot’s
    fill into a height matrix.
2.  The same plot, with
    [`theme_void()`](https://ggplot2.tidyverse.org/reference/ggtheme.html),
    no legend and no expansion, is drawn to a PNG and used as the colour
    overlay, so colours line up with heights.
3.  The matrix and the overlay become a normal gputracer widget.

## Size and detail

`plot_width` and `plot_height` (inches, default 4 × 3) set the plot’s
shape; it is drawn at 300 dpi and then reduced so the longer edge fits
`max_resolution`. The widget keeps the plot’s aspect ratio.

``` r
gputracer(p, plot_width = 6, plot_height = 3, max_resolution = 768,
          exaggeration = 1.3)
```

## Choosing the height aesthetic

By default `plot_gg()` uses `fill`. Use `height_aes = "colour"` for
plots that map colour instead. Other `plot_gg()` options can be passed
as a list in `plot_gg_args`; gputracer sets the size and
`save_height_matrix` itself.

## What works

- [`geom_tile()`](https://ggplot2.tidyverse.org/reference/geom_tile.html)
  and
  [`geom_contour_filled()`](https://ggplot2.tidyverse.org/reference/geom_contour.html)-style
  filled layers work well.
- [`geom_raster()`](https://ggplot2.tidyverse.org/reference/geom_tile.html)
  does not: `plot_gg()` cannot extract heights from it. Use
  [`geom_tile()`](https://ggplot2.tidyverse.org/reference/geom_tile.html)
  instead.
- Axes, titles and legends are removed, because they would be draped
  over the surface. Put that information in the surrounding text or a
  caption.
