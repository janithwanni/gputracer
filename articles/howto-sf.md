# How to extrude sf polygons

The `sf` method turns polygons into a 3D map: each polygon is raised by
a numeric column and coloured by another. It works for choropleths that
read better as a skyline (population, income, counts) and for simple
massing of footprints.

``` r
library(gputracer)
library(sf)
#> Linking to GEOS 3.14.1, GDAL 3.12.2, PROJ 9.7.1; sf_use_s2() is TRUE
nc <- st_read(system.file("shape/nc.shp", package = "sf"), quiet = TRUE)
```

## Height, colour and labels

``` r
gputracer(
  nc,
  height_col = "BIR74",     # extrusion height
  fill_col = "SID74",       # colour
  label_col = "NAME",       # text drawn on each polygon
  max_resolution = 768,
  overlay_resolution = 1536
)
#> Warning: st_point_on_surface assumes attributes are constant over geometries
```

- `height_col`: a numeric column name, or a numeric vector with one
  value per row. `NA` and values below `base_height` sit at
  `base_height`.
- `fill_col`: numeric (coloured with `palette`), categorical (one colour
  per level), or a column of colours (`"#rrggbb"` or R colour names).
  Without it, the fill follows the height.
- `border_col`, `border_lwd`: polygon outlines. Use `NA` for none.
- `label_col`: labels drawn at each polygon’s
  [`st_point_on_surface()`](https://r-spatial.github.io/sf/reference/geos_unary.html).

## Colour by category

``` r
nc$region <- ifelse(st_coordinates(st_centroid(st_geometry(nc)))[, 1] < -80,
                    "west", "east")
gputracer(nc, height_col = "BIR74", fill_col = "region",
          border_col = "white", max_resolution = 768)
```

To pick the colours yourself, make a colour column:

``` r
nc$colour <- c(west = "#1b9e77", east = "#d95f02")[nc$region]
gputracer(nc, height_col = "BIR74", fill_col = "colour", max_resolution = 768)
```

## Projection

Longitude/latitude data are projected to the local UTM zone before
rasterising, so shapes are not stretched. Data that are already
projected are kept as they are. To choose the projection yourself, pass
`crs`:

``` r
gputracer(nc, height_col = "BIR74", crs = "EPSG:32119")   # NC State Plane
```

## Scale

Heights are normalised, so only relative heights matter. `exaggeration`
(default 1) makes the tallest polygon taller or shorter. Skewed data
often reads better on a transformed scale:

``` r
gputracer(nc, height_col = log1p(nc$BIR74), fill_col = "BIR74",
          exaggeration = 1.5, max_resolution = 768)
```

## Detail and size

The polygons become a raster of at most `max_resolution` cells on the
long edge, and the fills, borders and labels a PNG of
`overlay_resolution` (default 2048). Small polygons and thin borders
need more of both; larger values make the page bigger. 1024 and 2048
suit a state or county map.

## Limits

- Only `POLYGON` and `MULTIPOLYGON` geometries; convert lines and points
  with
  [`st_buffer()`](https://r-spatial.github.io/sf/reference/geos_unary.html)
  first.
- Walls are steep raster steps, darkened by the shader, not true
  vertical faces. Close up, they show cell-sized stairs; raise
  `max_resolution` if that matters.
- Labels are drawn into the image, so they scale with the map and are
  not selectable text.
