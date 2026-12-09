test_that("half-float encoding matches binary16 for representative values", {
  bits <- gputracer:::to_half_bits(c(0, 0.1, 0.5, 1, -2))
  expect_identical(bits, c(0L, 11878L, 14336L, 15360L, 49152L))

  decoded <- gputracer:::half_bits_to_numeric(bits)
  expect_equal(decoded, c(0, 0.0999755859375, 0.5, 1, -2))
})

test_that("half-float raw encoding round-trips", {
  x <- c(0, 0.0001, 0.25, 0.75, 1)
  raw <- gputracer:::f16_encode(x)
  expect_type(raw, "raw")
  expect_length(raw, 2L * length(x))
  expect_equal(gputracer:::f16_decode(raw), x, tolerance = 2.5e-4)
})

test_that("gzip and base64 helpers round-trip", {
  raw <- as.raw(rep(1:16, 400))
  gz <- gputracer:::`.gp_gzip`(raw)
  expect_type(gz, "raw")
  expect_lt(length(gz), length(raw))
  expect_identical(gputracer:::`.gp_gunzip`(gz), raw)

  b64 <- gputracer:::`.gp_base64`(gz)
  expect_false(grepl("[\r\n]", b64))
  expect_identical(gputracer:::`.gp_unbase64`(b64), gz)
})

test_that("aspect accounts for longitude convergence", {
  geographic <- list(xmin = 144, xmax = 145, ymin = -38, ymax = -37,
                     geographic = TRUE)
  planar <- geographic
  planar$geographic <- FALSE
  expect_lt(gputracer:::.gp_aspect(geographic), gputracer:::.gp_aspect(planar))
})

test_that("extent validation rejects inverted extents", {
  expect_error(gputracer:::.gp_normalise_extent(c(1, 0, 0, 1)),
               "xmax > xmin")
  expect_error(gputracer:::.gp_normalise_extent(c(0, 1, 1, 0)),
               "ymax > ymin")
})

test_that("a matrix without an extent keeps its shape", {
  w <- gputracer(volcano)                 # 87 rows x 61 columns
  expect_equal(w$x$spec$aspect, 61 / 87)
  sq <- gputracer(matrix(1:16, 4))
  expect_equal(sq$x$spec$aspect, 1)
  given <- gputracer(volcano, extent = c(0, 10, 0, 10))
  expect_equal(given$x$spec$aspect, 1)
})
