test_that("fixed sun mode is explicit and has no animated path", {
  s <- gputracer:::sun_path(sun_azimuth = 315, sun_elevation = 20, time_of_day = 18)
  expect_identical(s$mode, "fixed")
  expect_identical(s$azimuth, 315)
  expect_identical(s$elevation, 20)
  expect_false(s$playing)
  expect_null(s$path)
})

test_that("fixed sun requires both azimuth and elevation", {
  expect_error(gputracer:::sun_path(sun_azimuth = 315), "both")
  expect_error(gputracer:::sun_path(sun_elevation = 20), "both")
})

test_that("synthetic solar path spans the documented window", {
  s <- gputracer:::sun_path(time_of_day = 12)
  expect_identical(s$mode, "solar")
  expect_null(s$latitude)
  expect_equal(s$daylight, c(6, 20))
  expect_equal(s$time, 12)
  expect_true(all(s$path$el >= 0))
  expect_equal(s$path$el[which.max(s$path$el)], 45, tolerance = 0.2)
})

test_that("Port Phillip solar path peaks near noon and stays finite", {
  s <- gputracer:::sun_path(latitude = -37.8, longitude = 144.9,
                day_of_year = 355, time_of_day = 18)
  expect_identical(s$mode, "solar")
  expect_equal(s$time, 18)
  expect_true(all(is.finite(s$path$t)))
  expect_true(all(is.finite(s$path$az)))
  expect_true(all(is.finite(s$path$el)))

  noon <- which.min(abs(s$path$t - 12))
  expect_equal(s$path$el[noon], max(s$path$el), tolerance = 0.5)
  expect_true(s$path$el[noon] > 60)
})

test_that("time of day is clamped with a warning", {
  expect_warning(
    s <- gputracer:::sun_path(latitude = -37.8, longitude = 144.9,
                  day_of_year = 355, time_of_day = 23),
    "clamped"
  )
  expect_true(s$time <= s$daylight[2])
})

test_that("animate_sun is ignored for a fixed sun", {
  expect_warning(
    gputracer:::sun_path(sun_azimuth = 315, sun_elevation = 20, animate_sun = TRUE),
    "ignored"
  )
})
