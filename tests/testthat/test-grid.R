test_that("matrix grids normalise their extent", {
  g <- gputracer:::.gp_matrix_grid(matrix(1:20, 4, 5))
  expect_equal(dim(g$matrix), c(4L, 5L))
  expect_equal(g$extent$geographic, FALSE)
  expect_equal(g$extent$xmin, 0)
  # One unit per cell, so the aspect ratio follows the matrix shape.
  expect_equal(g$extent$xmax, 5)
  expect_equal(g$extent$ymax, 4)
})

test_that("matrix grids honour transpose and CRS", {
  g <- gputracer:::.gp_matrix_grid(
    matrix(1:20, 4, 5), extent = c(144, 145, -38, -37),
    crs = "EPSG:4326", transpose = TRUE
  )
  expect_equal(dim(g$matrix), c(5L, 4L))
  expect_true(g$extent$geographic)
  expect_equal(unname(g$extent$xmin), 144)
})

test_that("matrix grids reject degenerate input", {
  expect_error(gputracer:::.gp_matrix_grid(matrix(1:2, 1, 2)),
               "at least 2 rows")
})

test_that("raster resampling preserves extent and respects max_resolution", {
  skip_if_not_installed("terra")
  r <- terra::rast(nrows = 200, ncols = 260,
                   xmin = 144, xmax = 145, ymin = -38, ymax = -37)
  terra::values(r) <- seq_len(terra::ncell(r))
  terra::crs(r) <- "EPSG:4326"

  g <- gputracer:::.gp_resample_raster(r, max_resolution = 64)
  expect_equal(max(g$nrow, g$ncol), 64L)
  expect_equal(unname(g$extent$xmin), 144)
  expect_true(g$extent$geographic)
  expect_equal(dim(g$matrix), c(g$nrow, g$ncol))
})

test_that("raster resampling accepts a SpatRaster without value loss", {
  skip_if_not_installed("terra")
  r <- terra::rast(nrows = 4, ncols = 5)
  terra::values(r) <- 1:20
  g <- gputracer:::.gp_resample_raster(r, max_resolution = 32)
  expect_true(any(g$matrix > 0))
})

test_that("height scale honours zscale and clamps", {
  expect_equal(gputracer:::.gp_height_scale(1, NULL, 500, 100), 0.15)
  expect_equal(gputracer:::.gp_height_scale(2, NULL, 500, 100), 0.3)
  expect_equal(gputracer:::.gp_height_scale(1, 1000, 500, 100), 0.02)
  expect_equal(gputracer:::.gp_height_scale(1, 100, 500, 100), 0.05)
})

test_that("camera yaw wraps instead of erroring", {
  cam <- gputracer:::.gp_camera(list(yaw = 725), 1)
  expect_equal(cam$yaw, 5)
  expect_equal(gputracer:::.gp_camera(list(yaw = -190), 1)$yaw, 170)
})
