test_that("write_height_asset writes a gzipped f16 grid", {
  m <- outer(1:8, 1:8, function(i, j) i + j)
  f <- tempfile(fileext = ".f16.gz")
  on.exit(unlink(f), add = TRUE)

  info <- write_height_asset(m, f)
  expect_true(file.exists(f))
  expect_equal(info$ncol, 8L)
  expect_equal(info$nrow, 8L)
  expect_equal(info$min, 2)
  expect_equal(info$max, 16)
  expect_gt(info$bytes, 0)

  magic <- readBin(f, "raw", n = 2)
  expect_equal(as.integer(magic), c(31L, 139L))
})

test_that("write_height_asset refuses to overwrite by default", {
  m <- matrix(1:4, 2, 2)
  f <- tempfile(fileext = ".f16.gz")
  on.exit(unlink(f), add = TRUE)
  write_height_asset(m, f)
  expect_error(write_height_asset(m, f), "already exists")
  expect_silent(write_height_asset(m, f, overwrite = TRUE))
})

test_that("write_height_asset stores row-major values", {
  m <- matrix(c(1, 2, 3, 4), nrow = 2, byrow = TRUE)
  f <- tempfile(fileext = ".f16.gz")
  on.exit(unlink(f), add = TRUE)
  write_height_asset(m, f)
  con <- gzfile(f, "rb")
  on.exit(close(con), add = TRUE)
  raw <- readBin(con, "raw", n = 8)
  expect_equal(gputracer:::f16_decode(raw), c(0, 1/3, 2/3, 1), tolerance = 1e-3)
})
