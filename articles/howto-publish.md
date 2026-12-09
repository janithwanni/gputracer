# How to publish maps: HTML files, Quarto and large DEMs

A gputracer widget is a static web page: HTML, a little JavaScript, and
the height data. This guide shows how to save one, put it in a document,
and handle grids too large to embed.

``` r
library(gputracer)
dem <- gputracer_example()
```

## A single HTML file

``` r
w <- gputracer(dem, exaggeration = 2)
save_gputracer(w, "port-phillip.html")
```

With pandoc available (it ships with RStudio and Quarto), the page is
one self-contained file you can email or upload anywhere. Without
pandoc, or with `selfcontained = FALSE`, it is an HTML file plus a
`port-phillip_files/` folder; keep the two together.

## In Quarto and R Markdown

Print the widget in a chunk:

```` markdown
``` r
library(gputracer)
gputracer(gputracer_example(), time_of_day = 19, day_of_year = 355,
          exaggeration = 2, height = 480)
```
````

`width` and `height` set the widget box in pixels; it fills the column
width in most themes. Each widget embeds its own heights, so for a page
with several maps, keep `max_resolution` modest (512–1024) or stream the
data as below.

## Large DEMs: stream the heights

Embedded heights are base64 text inside the HTML; that is fine to about
2048 × 2048 (a few MB). Beyond that, write the heights to a compressed
side file that the page fetches when it opens. `height_file` does it in
one step:

``` r
big <- terra::rast("big_dem.tif")
w <- gputracer(big, max_resolution = 8192, height_file = "big_dem.f16.gz")
save_gputracer(w, "site/map.html")
# site/map.html, site/big_dem.f16.gz, site/big_dem.f16.gz.json
```

[`save_gputracer()`](https://janithwanni.github.io/gputracer/reference/save_gputracer.md)
copies the height file (and its `.json` sidecar) next to the HTML and
points the widget at it, so the `site/` folder can be uploaded as it is.

To reuse one height file across several pages or documents, write it
once with
[`write_height_asset()`](https://janithwanni.github.io/gputracer/reference/write_height_asset.md)
and point each widget at it with `height_url`:

``` r
write_height_asset(big, "assets/big_dem.f16.gz", max_resolution = 8192)
gputracer(big, max_resolution = 8192, height_url = "assets/big_dem.f16.gz",
          time_of_day = 8)
```

The URL is resolved relative to the page, or can be absolute
(`https://example.org/data/big_dem.f16.gz`; the server must allow
cross-origin requests if it is on another domain). For a local path,
[`gputracer()`](https://janithwanni.github.io/gputracer/reference/gputracer.md)
reads the `.json` sidecar and stops with a clear message if the file and
the grid do not match, for example because `max_resolution` differs.

## Serve over HTTP

Pages with streamed heights must be opened over `http://` or `https://`.
Browsers block `fetch()` from `file://` pages, and some also disable
WebGPU there. For a local preview:

``` sh
cd site
python3 -m http.server 8000
# open http://localhost:8000/map.html
```

or from R: `servr::httd("site")`. GitHub Pages, Netlify, Quarto Pub and
any static host serve the folder as it is.

## Checklist

| Situation | Do this |
|----|----|
| One map, up to 2048 cells | [`save_gputracer()`](https://janithwanni.github.io/gputracer/reference/save_gputracer.md); one file |
| Several maps on one page | `max_resolution = 512`–`1024`, or stream |
| Grid above 2048 cells | `height_file =`, then [`save_gputracer()`](https://janithwanni.github.io/gputracer/reference/save_gputracer.md) |
| Same DEM on many pages | [`write_height_asset()`](https://janithwanni.github.io/gputracer/reference/write_height_asset.md) once, `height_url =` everywhere |
| Opening locally | serve the folder over HTTP |
