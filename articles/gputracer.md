# Getting started with gputracer

gputracer turns an elevation grid into an interactive 3D landscape. You
call one function in R; the reader’s browser does the 3D work on its GPU
with ‘WebGPU’. The result is an ordinary htmlwidget, so it works in the
RStudio viewer, R Markdown, Quarto and Shiny.

This vignette walks through a first map, then the handful of arguments
you will use most. Task-focused guides (your own DEM, `sf` polygons,
`ggplot`, publishing, Shiny, troubleshooting) are on the [package
website](https://janithwanni.github.io/gputracer/articles/), and
[`vignette("architecture")`](https://janithwanni.github.io/gputracer/articles/architecture.md)
explains how the package works inside.

## Before you start: the browser

The widget needs a browser with WebGPU: Chrome or Edge 113+, Safari 18+,
or a recent Firefox with WebGPU turned on. If WebGPU is missing, the
widget shows a static shaded preview of the terrain and a one-line hint
for your browser instead of a blank box. Nothing else needs installing:
there is no JavaScript build step and no GPU package on the R side.

## Your first map

[`gputracer_example()`](https://janithwanni.github.io/gputracer/reference/gputracer_example.md)
returns a small elevation model of Port Phillip and Melbourne that ships
with the package (about 220 × 175 cells, in metres):

``` r
dem <- gputracer_example()
dim(dem)
#> [1] 174 221
range(dem)
#> [1] -76 593

gputracer(dem)
```

Try the widget:

- **Drag** to orbit, **right-drag** or **Shift-drag** to pan, **scroll**
  or pinch to zoom. The arrow keys or WASD move; **Home** resets the
  view.
- Move the **time-of-day** slider, or press **Play** to run the sun
  through the day. Shadows and sky colour follow the real solar path for
  this place and date.
- The toolbar has **?** (help), **Full** (fullscreen), **PNG** (download
  the current view) and **Camera** (copy the current view as R code; see
  below).

The example matrix carries `"extent"` and `"crs"` attributes, so
gputracer knows where on Earth it is: that sets the aspect ratio and the
sun’s path.

## Any numeric matrix works

A plain matrix is drawn with row 1 at the north edge and one unit per
cell. Base R’s `volcano` is 87 rows by 61 columns:

``` r
gputracer(volcano, palette = "terrain", water = FALSE, exaggeration = 1.5)
```

Without a CRS, gputracer cannot compute a real solar path, so it uses a
generic daylight arc from 06:00 to 20:00.

## The arguments you will use most

| Argument | What it does |
|----|----|
| `exaggeration` | Vertical stretch. 1 is a sensible default; flat land often wants 2–5. |
| `palette` | `"natural"`, `"terrain"`, `"viridis"`, `"grey"`, or a vector of colours. |
| `texture` | An image (PNG/JPEG path or RGB raster) to drape instead of a palette. |
| `water`, `water_level` | Draw a water plane, at `water_level` elevation units. |
| `time_of_day`, `day_of_year` | Starting sun position (solar time, 12 = noon). |
| `sun_azimuth`, `sun_elevation` | Pin the sun; the slider is hidden. |
| `camera` | Starting view: `list(yaw, pitch, distance, target)`. |
| `max_resolution` | Longest edge of the height grid sent to the browser (default 1024). |
| `quality` | `"performance"`, `"balanced"` (default) or `"high"`. |
| `width`, `height` | Size of the widget box in pixels. |

For example, a low evening sun in midsummer, with sea level water and a
custom palette:

``` r
gputracer(
  dem,
  palette = c("#2d4a2b", "#8a9a5b", "#e8dcb5", "#ffffff"),
  water_level = 0,
  exaggeration = 2,
  time_of_day = 19.5,
  day_of_year = 355   # 21 December: southern-hemisphere summer
)
```

## Keep a view you like

Orbit to a view you like and press **Camera**. gputracer copies code
such as

``` r
camera = list(yaw = 32.5, pitch = 28.1, distance = 1.12, target = c(0.61, 0.04, 0.47))
```

to the clipboard. Paste it into the call, and the map opens on that view
every time:

``` r
gputracer(dem, exaggeration = 2,
          camera = list(yaw = 32.5, pitch = 28.1, distance = 1.12,
                        target = c(0.61, 0.04, 0.47)))
```

## Rasters, polygons and plots

[`gputracer()`](https://janithwanni.github.io/gputracer/reference/gputracer.md)
is a generic with methods for the common spatial classes. These need
packages from Suggests:

``` r
# A GeoTIFF or any terra raster (keeps its extent and CRS)
gputracer(terra::rast("my_dem.tif"), max_resolution = 2048)

# sf polygons, extruded by a column and coloured by another
nc <- sf::st_read(system.file("shape/nc.shp", package = "sf"), quiet = TRUE)
gputracer(nc, height_col = "BIR74", fill_col = "SID74", label_col = "NAME")

# A ggplot, raised by its fill aesthetic (needs rayshader)
library(ggplot2)
p <- ggplot(faithfuld, aes(waiting, eruptions, fill = density)) +
  geom_tile() + scale_fill_viridis_c()
gputracer(p)
```

## Save and share

A widget is a web page. Save it with
[`save_gputracer()`](https://janithwanni.github.io/gputracer/reference/save_gputracer.md):

``` r
w <- gputracer(dem, exaggeration = 2)
save_gputracer(w, "port-phillip.html")
```

Open the file in a WebGPU browser, or put it on any static web host. In
Quarto and R Markdown documents, just print the widget in a chunk.

## Where next

- The how-to guides on the [package
  website](https://janithwanni.github.io/gputracer/articles/).
- [`vignette("architecture")`](https://janithwanni.github.io/gputracer/articles/architecture.md)
  for how R and the browser divide the work.
- [`?gputracer`](https://janithwanni.github.io/gputracer/reference/gputracer.md)
  for every argument.
