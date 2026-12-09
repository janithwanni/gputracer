test_that("ggplot input reuses the plot_gg height matrix", {
  testthat::skip_if(
    Sys.getenv("GPUTRACER_TEST_GGPLOT") != "true",
    "set GPUTRACER_TEST_GGPLOT=true to run the rgl/rayshader integration test"
  )
  testthat::skip_if_not_installed("ggplot2")
  testthat::skip_if_not_installed("rayshader")

  old <- Sys.getenv("RGL_USE_NULL", unset = NA)
  Sys.setenv(RGL_USE_NULL = "TRUE")
  on.exit({
    if (is.na(old)) Sys.unsetenv("RGL_USE_NULL") else Sys.setenv(RGL_USE_NULL = old)
  }, add = TRUE)

  grid <- expand.grid(x = 1:12, y = 1:9)
  grid$z <- grid$x + grid$y
  p <- ggplot2::ggplot(grid, ggplot2::aes(x, y, fill = z)) +
    ggplot2::geom_tile()

  w <- suppressWarnings(gputracer(
    p, plot_width = 2, plot_height = 2, max_resolution = 64
  ))
  expect_s3_class(w, "gputracer")
  expect_identical(w$x$spec$kind, "ggplot")
  expect_gt(w$x$spec$height$ncol, 1L)
  expect_gt(w$x$spec$height$nrow, 1L)
  expect_match(w$x$spec$overlay$mode, "texture")
})
