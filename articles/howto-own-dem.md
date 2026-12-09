# How to render your own elevation data

This guide takes a DEM (digital elevation model) file of your own to a
finished map: read it, choose a resolution, get the vertical scale
right, and colour it.

``` r
library(gputracer)
```

## 1. Read the raster

Any file `terra` can read works: GeoTIFF, ASCII grid, NetCDF, a VRT of
many tiles. Pass the `SpatRaster` straight to
[`gputracer()`](https://janithwanni.github.io/gputracer/reference/gputracer.md).
Its extent and CRS come along, so the aspect ratio and the solar path
are right automatically.

``` r
dem <- gputracer_example(as = "SpatRaster")   # stand-in for terra::rast("my_dem.tif")
dem
#> class       : SpatRaster
#> size        : 174, 221, 1  (nrow, ncol, nlyr)
#> resolution  : 0.004785663, 0.004785663  (x, y)
#> extent      : 144.3161, 145.3737, -38.41212, -37.57941  (xmin, xmax, ymin, ymax)
#> coord. ref. : lon/lat WGS 84 (EPSG:4326)
#> source(s)   : memory
#> name        : lyr.1
#> min value   :   -76
#> max value   :   593
gputracer(dem)
```

Only the first layer is used. If your file has several bands, select one
first: `dem[[1]]` or `dem[["elevation"]]`.

If you do not have a DEM yet, packages such as `elevatr` (worldwide
tiles by bounding box or point set) or national mapping agency downloads
are good sources. Crop to your area of interest **before** passing it
in, so the resolution budget goes to the place you care about:

``` r
dem <- terra::rast("big_dem.tif")
area <- terra::ext(144.8, 145.1, -38.0, -37.7)   # xmin, xmax, ymin, ymax
gputracer(terra::crop(dem, area))
```

## 2. Choose the resolution

`max_resolution` (default 1024) caps the longest edge of the grid sent
to the browser. Rasters larger than that are resampled; smaller ones are
left alone.

| `max_resolution` | Typical use | Embedded size (approx.) |
|---:|----|---:|
| 512 | quick looks, many maps on one page | 0.3–0.5 MB |
| 1024 | default; most reports | 1–2 MB |
| 2048 | detailed close-ups | 4–8 MB |
| 4096–8192 | large areas viewed up close; stream with `height_file` | 15–130 MB |

Above about 2048, write the heights to a side file instead of embedding
them (see the publishing guide). Older or mobile GPUs may limit textures
to 4096 or 8192 pixels per edge; the widget says so if the grid is too
big.

## 3. Get the vertical scale right

There are two ways to set height:

- **`exaggeration`** (default 1) is a visual multiplier on a fixed
  default scale. It is the quickest control: 1–2 for mountains, 3–10 for
  gentle terrain.
- **`zscale`** gives true proportions. Set it to the horizontal size of
  one cell in the same units as the elevation values. For a grid with 30
  m cells and heights in metres, `zscale = 30` shows the land at its
  real shape; `zscale = 10` exaggerates it three times.

``` r
# Cell size in metres: project to a metric CRS (here UTM zone 55S).
cell <- mean(terra::res(terra::project(dem, "EPSG:32755")))
gputracer(dem, zscale = cell / 3)                            # 3x exaggeration
```

To keep the camera usable, the resulting height is kept between 2% and
50% of the map width, so very flat or very steep terrain is gently
clamped.

## 4. Colour it

**A palette** maps colour to height. Use a built-in name or any vector
of colours, from low to high:

``` r
gputracer(dem, palette = c("#24452a", "#6b8f47", "#d9c99a", "#ffffff"),
          exaggeration = 2)
```

**A texture** drapes an image instead: an aerial photo, a land-cover
map, a hillshade you made in R. Give a PNG/JPEG path (JPEG needs
`magick`), or a `SpatRaster` with three RGB layers (0–255 or 0–1),
covering the same extent as the DEM:

``` r
photo <- terra::rast("aerial_rgb.tif")
gputracer(dem, texture = photo, overlay_resolution = 2048)
```

A single-layer raster texture is coloured with `palette`, which is a
quick way to colour terrain by another variable (slope, temperature,
land value):

``` r
slope <- terra::terrain(dem, "slope")
gputracer(dem, texture = slope, palette = "viridis", exaggeration = 2)
```

## 5. Water

`water = TRUE` (the default for rasters) draws a flat water plane at
`water_level`, in the DEM’s units (default 0, sea level). Use a number
to flood to a different level, or `water = FALSE` to turn it off:

``` r
gputracer(dem, water_level = 40, exaggeration = 2)   # 40 m of sea-level rise
```

The level is clamped to the elevation range, so on land that is entirely
above 0 the default plane sits at the lowest point.

## 6. Missing values

Cells that are `NA` are drawn at the lowest elevation. For ocean cells
that is often what you want. For holes in land data, fill them before
rendering, for example with
`terra::focal(dem, 5, "mean", na.policy = "only", na.rm = TRUE)`.

## Checklist

- Crop first, then pick `max_resolution`.
- Use `exaggeration` for a quick look and `zscale` when true proportions
  matter.
- Set `water = FALSE` for inland areas that have no sea.
- Save with
  [`save_gputracer()`](https://janithwanni.github.io/gputracer/reference/save_gputracer.md),
  and stream grids above 2048 with `height_file`.
