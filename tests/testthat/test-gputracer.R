test_that("matrix input produces a widget and JSON-safe spec", {
  m <- matrix(seq(0, 1, length.out = 30), 5, 6)
  w <- gputracer(m, width = 320, height = 240, max_resolution = 64)

  expect_s3_class(w, "gputracer")
  expect_s3_class(w, "htmlwidget")
  expect_equal(w$width, 320)
  expect_equal(w$height, 240)

  s <- w$x$spec
  expect_identical(s$version, 1L)
  expect_identical(s$kind, "terrain")
  expect_equal(s$width, 6L)
  expect_equal(s$height$ncol, 6L)
  expect_equal(s$height$nrow, 5L)
  expect_identical(s$height$encoding, "f16")
  expect_equal(s$height$byteLength, 2L * 30L)
  expect_identical(s$overlay$mode, "palette")
  expect_match(s$preview$data, "^data:image/png;base64,")
  expect_equal(s$elevation$min, 0)
  expect_equal(s$elevation$max, 1)

  json <- jsonlite::toJSON(s, auto_unbox = TRUE, null = "null", digits = NA)
  expect_type(json, "character")
  parsed <- jsonlite::fromJSON(json, simplifyVector = FALSE)
  expect_equal(parsed$height$ncol, 6)
})

test_that("water is enabled by default and can be disabled", {
  m <- matrix(1:20, 4, 5)
  wet <- gputracer(m)$x$spec
  dry <- gputracer(m, water = FALSE)$x$spec
  expect_true(wet$water$enabled)
  expect_false(dry$water$enabled)
  expect_null(dry$water$level)
})

test_that("fixed sun is passed through and hides the slider", {
  s <- gputracer(matrix(1:20, 4, 5),
                 sun_azimuth = 315, sun_elevation = 20)$x$spec
  expect_identical(s$sun$mode, "fixed")
  expect_identical(s$sun$azimuth, 315)
  expect_identical(s$sun$elevation, 20)
  expect_false(s$sun$playing)
})

test_that("invalid arguments fail loudly", {
  m <- matrix(1:20, 4, 5)
  expect_error(gputracer(m, palette = "not-a-palette"), "Unknown palette")
  expect_error(gputracer(m, water_level = NA_real_), "water_level")
  expect_error(gputracer(m, sun_azimuth = 315), "both")
  expect_error(gputracer(m, max_resolution = 4), "max_resolution")
  expect_error(gputracer(m, quality = "ultra"), "arg")
})

test_that("SpatRaster input builds a terrain spec", {
  skip_if_not_installed("terra")
  r <- terra::rast(nrows = 60, ncols = 80,
                   xmin = 144, xmax = 145, ymin = -38, ymax = -37)
  terra::values(r) <- seq_len(terra::ncell(r))
  terra::crs(r) <- "EPSG:4326"

  s <- gputracer(r, max_resolution = 32)$x$spec
  expect_identical(s$kind, "terrain")
  expect_equal(s$width, 32L)
  expect_equal(s$height$ncol, 32L)
  expect_true(s$extent$geographic)
  expect_equal(s$sun$latitude, -37.5)
})

test_that("sf input builds an extruded overlay", {
  skip_if_not_installed("sf")
  skip_if_not_installed("terra")
  nc <- sf::st_read(system.file("shape/nc.shp", package = "sf"),
                    quiet = TRUE)
  s <- gputracer(nc, height_col = "SID74", fill_col = "SID74",
                 max_resolution = 64, overlay_resolution = 128,
                 day_of_year = 172, time_of_day = 12)$x$spec

  expect_identical(s$kind, "sf")
  expect_identical(s$overlay$mode, "texture")
  expect_match(s$overlay$data, "^data:image/png;base64,")
  expect_equal(s$overlay$width, 128L)
  expect_gt(s$elevation$max, 0)
  expect_equal(s$sun$day_of_year, 172)
})

test_that("gputracerOutput returns a Shiny output binding", {
  skip_if_not_installed("shiny")
  out <- gputracerOutput("map")
  expect_true(inherits(out, "shiny.tag") || inherits(out, "shiny.tag.list"))
})
