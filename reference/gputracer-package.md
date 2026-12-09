# gputracer: interactive WebGPU terrain from R

gputracer turns an elevation grid into an interactive 3D landscape that
renders in the reader's browser with 'WebGPU'. R prepares a compact,
compressed height field, a colour overlay and a solar path; the browser
builds a level-of-detail terrain mesh on the GPU, casts sun shadows, and
lets the reader orbit, zoom and move the sun.

## Main functions

- [`gputracer()`](https://janithwanni.github.io/gputracer/reference/gputracer.md)
  renders a matrix,
  [`terra::SpatRaster`](https://rspatial.github.io/terra/reference/SpatRaster-class.html),
  `raster::RasterLayer`, `sf` polygons, or a `ggplot`.

- [`gputracer_example()`](https://janithwanni.github.io/gputracer/reference/gputracer_example.md)
  returns a small bundled elevation model.

- [`save_gputracer()`](https://janithwanni.github.io/gputracer/reference/save_gputracer.md)
  writes a widget to an HTML file.

- [`write_height_asset()`](https://janithwanni.github.io/gputracer/reference/write_height_asset.md)
  writes a large grid to a side file that the page streams, instead of
  embedding it.

- [`gputracerOutput()`](https://janithwanni.github.io/gputracer/reference/gputracerOutput.md),
  [`renderGputracer()`](https://janithwanni.github.io/gputracer/reference/gputracerOutput.md),
  [`gputracerProxy()`](https://janithwanni.github.io/gputracer/reference/gputracerProxy.md)
  and
  [`gputracer_update()`](https://janithwanni.github.io/gputracer/reference/gputracerProxy.md)
  use the widget in Shiny.

## Browser support

Viewing the widget needs a browser with 'WebGPU': Chrome or Edge 113+,
Safari 18+, or Firefox with 'WebGPU' enabled. Without it the widget
shows a static shaded preview and explains how to enable 'WebGPU'.

## Learn more

- [`vignette("gputracer")`](https://janithwanni.github.io/gputracer/articles/gputracer.md):
  getting started.

- [`vignette("architecture")`](https://janithwanni.github.io/gputracer/articles/architecture.md):
  how R and the browser divide the work.

- The how-to guides on the package website.

## See also

Useful links:

- <https://github.com/janithwanni/gputracer>

- <https://janithwanni.github.io/gputracer/>

- Report bugs at <https://github.com/janithwanni/gputracer/issues>

## Author

**Maintainer**: Janith Wanni <janithcwanni@gmail.com> \[copyright
holder\]

Authors:

- Janith Wanni <janithcwanni@gmail.com> \[copyright holder\]
