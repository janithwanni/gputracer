# Save a gputracer widget as an HTML file

A wrapper around
[`htmlwidgets::saveWidget()`](https://rdrr.io/pkg/htmlwidgets/man/saveWidget.html)
that also copies any streamed height asset (`height_url` / `height_file`
pointing at a local file) next to the HTML and rewrites the widget to
load it from there, so the folder can be opened or uploaded as it is.

## Usage

``` r
save_gputracer(widget, file, selfcontained = TRUE, title = "gputracer", ...)
```

## Arguments

- widget:

  A
  [`gputracer()`](https://janithwanni.github.io/gputracer/reference/gputracer.md)
  widget.

- file:

  Output `.html` path.

- selfcontained:

  Inline JavaScript and CSS into the HTML (needs pandoc). Streamed
  height assets always stay separate files.

- title:

  Page title.

- ...:

  Passed to
  [`htmlwidgets::saveWidget()`](https://rdrr.io/pkg/htmlwidgets/man/saveWidget.html).

## Value

The HTML path, invisibly.

## Examples

``` r
w <- gputracer(volcano, water = FALSE)
out <- file.path(tempdir(), "volcano.html")
save_gputracer(w, out, selfcontained = FALSE)
file.exists(out)
#> [1] TRUE
unlink(c(out, file.path(tempdir(), "volcano_files")), recursive = TRUE)
```
