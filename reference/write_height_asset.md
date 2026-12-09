# Write a compressed f16 height asset

`write_height_asset()` writes the same normalised little-endian f16 grid
that
[`gputracer()`](https://janithwanni.github.io/gputracer/reference/gputracer.md)
embeds, but as a standalone gzip file. Pass the resulting path or URL to
`height_url` to keep large DEMs out of the HTML page.

## Usage

``` r
write_height_asset(
  x,
  path,
  max_resolution = 1024L,
  extent = NULL,
  crs = NULL,
  transpose = FALSE,
  overwrite = FALSE
)
```

## Arguments

- x:

  A numeric matrix,
  [`terra::SpatRaster`](https://rspatial.github.io/terra/reference/SpatRaster-class.html),
  or `raster::RasterLayer`.

- path:

  Destination path. A `.gz` extension is conventional; the renderer only
  needs to know whether the payload is gzip-compressed.

- max_resolution:

  Maximum grid edge for raster inputs. Matrices are written as supplied;
  resample them explicitly if needed.

- extent:

  Optional `c(xmin, xmax, ymin, ymax)` for a matrix.

- crs:

  Optional CRS for a matrix.

- transpose:

  Transpose the matrix before writing.

- overwrite:

  Overwrite an existing file.

## Value

Invisibly, a list with `path`, `ncol`, `nrow`, `min`, `max`, and
`bytes`. The same metadata is written next to the asset as
`<path>.json`;
[`gputracer()`](https://janithwanni.github.io/gputracer/reference/gputracer.md)
reads it to check that the grid it sends matches the asset and to use
the asset's exact elevation range.

## See also

The `height_file` argument of
[`gputracer()`](https://janithwanni.github.io/gputracer/reference/gputracer.md),
which writes the asset and points the widget at it in one step.

## Examples

``` r
m <- outer(1:8, 1:8, function(i, j) i + j)
f <- tempfile(fileext = ".f16.gz")
info <- write_height_asset(m, f)
str(info)
#> List of 6
#>  $ path : chr "/tmp/RtmpxWEVKk/file2bae3f34d1df.f16.gz"
#>  $ ncol : int 8
#>  $ nrow : int 8
#>  $ min  : num 2
#>  $ max  : num 16
#>  $ bytes: int 62
gputracer(m, height_url = f)

{"x":{"spec":{"version":1,"kind":"terrain","generator":"gputracer 0.1.1","width":8,"aspect":1,"height":{"encoding":"f16","url":"/tmp/RtmpxWEVKk/file2bae3f34d1df.f16.gz","gzip":true,"naCount":0,"ncol":8,"nrow":8},"extent":{"xmin":0,"xmax":8,"ymin":0,"ymax":8,"crs":null,"geographic":false},"heightScale":0.15,"exaggeration":1,"elevation":{"min":2,"max":16,"units":"m","naCount":0},"water":{"enabled":true,"level":2,"levelNorm":0,"color":"#2f6f8f","depth":0.04},"sun":{"mode":"solar","time":18,"day_of_year":355,"latitude":null,"longitude":null,"daylight":[6,20],"playing":false,"path":{"t":[6,6.25,6.5,6.75,7,7.25,7.5,7.75,8,8.25,8.5,8.75,9,9.25,9.5,9.75,10,10.25,10.5,10.75,11,11.25,11.5,11.75,12,12.25,12.5,12.75,13,13.25,13.5,13.75,14,14.25,14.5,14.75,15,15.25,15.5,15.75,16,16.25,16.5,16.75,17,17.25,17.5,17.75,18,18.25,18.5,18.75,19,19.25,19.5,19.75,20],"az":[90,87.1875,84.375,81.5625,78.75,75.9375,73.125,70.3125,67.5,64.6875,61.875,59.0625,56.25,53.4375,50.625,47.8125,45,42.1875,39.375,36.5625,33.75,30.9375,28.125,25.3125,22.5,19.6875,16.875,14.0625,11.25,8.4375,5.625,2.8125,0,11.25,22.5,33.75,45,56.25,67.5,78.75,90,101.25,112.5,123.75,135,146.25,157.5,168.75,180,191.25,202.5,213.75,225,236.25,247.5,258.75,270],"el":[0,2.523170125673631,5.038401424648853,7.537780048713138,10.01344202803415,12.45759801411822,14.86255778798252,17.22075445642904,19.52476826029012,21.76734991973579,23.94144344319015,26.04020832809126,28.05704108364301,29.98559600784018,31.81980515339464,33.55389741974246,35.18241671106134,36.7002391031667,38.10258896527279,39.38505398589392,40.54359905560886,41.5745789630079,42.47474986387654,43.24127948752948,43.87175604818206,44.36419583332061,44.71704944519592,44.92920667580174,45,44.92920667580174,44.71704944519592,44.36419583332061,43.87175604818206,43.24127948752948,42.47474986387655,41.5745789630079,40.54359905560886,39.38505398589392,38.10258896527279,36.70023910316671,35.18241671106134,33.55389741974246,31.81980515339464,29.98559600784018,28.05704108364301,26.04020832809126,23.94144344319015,21.76734991973579,19.52476826029012,17.22075445642905,14.86255778798252,12.45759801411823,10.01344202803415,7.537780048713143,5.03840142464886,2.523170125673636,5.51091059616309e-15]}},"overlay":{"mode":"palette","width":256,"height":1,"mime":"image/png","data":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAAABCAYAAAAxWXB3AAAAn0lEQVQ4jZWSyxHDMAhE36qxHNNH+u8hORhLC8afHDSGZT8wY70+7y+AFC9qpNRvTySuQCj4rjes6MUTbs1W8dlM6s5PdIqgmn+ts71R1rJ8Hedmvte0nD6DDkepp8G8jzNOOVx474zzfMV/o7jBMSaGz53TYa1X5jJry0BIY/E1Dhga5jnWF5vPfUfmseZ/edmt1L6Zuab2idf53WkkflZ3A9/IaQhDAAAAAElFTkSuQmCC"},"palette":"natural","quality":"balanced","camera":{"yaw":0,"pitch":20,"distance":1.9,"target":[0.5,0.05,0.5]},"background":"#0b1020","ariaLabel":"Interactive 3D map","debug":false,"preview":{"mime":"image/png","data":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAY0lEQVQYlXXJMRLCQAwEwbk9rXRgO3BiCqgi4v9fhBeo0x6P7+tnD9KDskiLnCJDXOeBuswRlAJ1mZqUF+rSkaQX6tKRuDbUZeSNqB216TtzLuI6D0pBeZFeuDaiduZcPN8f/i3CBWQ4IE80AAAAAElFTkSuQmCC"}}},"evals":[],"jsHooks":[]}unlink(c(f, paste0(f, ".json")))
```
