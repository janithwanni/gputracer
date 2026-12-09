# How to control the sun and the camera

Light and viewpoint make or break a terrain map. This guide shows how to
set the starting sun and view, pin them, and reproduce a view exactly.

``` r
library(gputracer)
dem <- gputracer_example()
```

## The sun follows the real sky

When the data has a CRS, gputracer computes the sun’s path for the map’s
centre on `day_of_year`, and `time_of_day` sets where it starts. Times
are **local solar time**: 12 is when the sun is highest, regardless of
time zone or daylight saving.

``` r
gputracer(dem, time_of_day = 19, day_of_year = 355, exaggeration = 2)
```

- Long, raking shadows: a time near sunrise or sunset, or a winter day.
  The time is clamped to daylight; a warning says so.
- Flat, even light: midday in summer.
- `animate_sun = TRUE` starts the daylight cycle playing.

Some useful days: 80 (March equinox), 172 (June solstice), 266
(September equinox), 355 (December solstice).

If the data has no CRS (a plain matrix), give the place yourself with
`latitude` and `longitude`, or accept a generic 06:00–20:00 arc:

``` r
gputracer(volcano, latitude = -36.9, longitude = 174.8,  # Auckland
          time_of_day = 16, day_of_year = 172, water = FALSE)
```

## Pin the sun

Give both `sun_azimuth` (degrees clockwise from north) and
`sun_elevation` (degrees above the horizon) for a fixed light, for
example the cartographic convention of light from the north-west at 45°.
The time slider is hidden.

``` r
gputracer(dem, sun_azimuth = 315, sun_elevation = 45, exaggeration = 2)
#> Input to asJSON(keep_vec_names=TRUE) is a named vector. In a future version of jsonlite, this option will not be supported, and named vectors will be translated into arrays instead of objects. If you want JSON object output, please use a named list instead. See ?toJSON.
#> Input to asJSON(keep_vec_names=TRUE) is a named vector. In a future version of jsonlite, this option will not be supported, and named vectors will be translated into arrays instead of objects. If you want JSON object output, please use a named list instead. See ?toJSON.
```

## Set the starting view

`camera` takes any of:

| Field      | Meaning                                    | Range               |
|------------|--------------------------------------------|---------------------|
| `yaw`      | rotation around the vertical axis, degrees | any (wrapped)       |
| `pitch`    | angle above the horizon, degrees           | 1–89                |
| `distance` | distance from the target, in map units     | 0.02–12             |
| `target`   | point looked at, `c(x, y, z)` in map units | x: 0–aspect, z: 0–1 |

Map units: the map’s north–south extent is 1, and its east–west extent
is its aspect ratio (width / height). `y` is height above the lowest
point.

Missing fields keep their defaults (`yaw = 0`, `pitch = 20`,
`distance = 1.9`, target at the map centre):

``` r
gputracer(dem, camera = list(pitch = 70, distance = 1.4))   # nearly overhead
```

## Copy a view from the widget

The easiest way to get numbers is to find the view interactively:

1.  Orbit, pan and zoom to the view you want.
2.  Press **Camera** in the toolbar. Code like
    `camera = list(yaw = -41.2, pitch = 33.5, distance = 0.82, target = c(0.62, 0.05, 0.38))`
    is copied to the clipboard.
3.  Paste it into your
    [`gputracer()`](https://janithwanni.github.io/gputracer/reference/gputracer.md)
    call.

## The same look every time

For a figure that must not change between renders, pin both:

``` r
gputracer(
  dem,
  exaggeration = 2,
  sun_azimuth = 300, sun_elevation = 20,
  camera = list(yaw = -41.2, pitch = 33.5, distance = 0.82,
                target = c(0.62, 0.05, 0.38)),
  quality = "high"
)
#> Input to asJSON(keep_vec_names=TRUE) is a named vector. In a future version of jsonlite, this option will not be supported, and named vectors will be translated into arrays instead of objects. If you want JSON object output, please use a named list instead. See ?toJSON.
#> Input to asJSON(keep_vec_names=TRUE) is a named vector. In a future version of jsonlite, this option will not be supported, and named vectors will be translated into arrays instead of objects. If you want JSON object output, please use a named list instead. See ?toJSON.
```

Readers can still explore; **Reset view** (or the **Home** key) returns
to this view. Press **PNG** to download a still of the current view.

## Quality

`quality` trades sharpness for speed: `"performance"` for many maps on
one page or weak GPUs, `"balanced"` (default), `"high"` for a single
hero image. The renderer also lowers its internal resolution
automatically if frames get slow, and raises it again when they recover.
