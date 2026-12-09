test_that("tiny values flush to zero instead of NA", {
  bits <- gputracer:::to_half_bits(c(1e-10, -1e-30, 6e-8))
  expect_false(anyNA(bits))
  expect_equal(bits[1:2], c(0L, 0x8000L))
})

test_that("gunzip reads payloads in full", {
  x <- as.raw(rep(1:200, length.out = 3e6))
  expect_identical(gputracer:::.gp_gunzip(gputracer:::.gp_gzip(x)), x)
})

test_that("projected WGS84 strings are not lon/lat", {
  f <- gputracer:::.gp_is_lonlat
  expect_true(f("EPSG:4326"))
  expect_true(f("+proj=longlat +datum=WGS84"))
  expect_false(f("+proj=utm +zone=55 +south +datum=WGS84"))
  expect_false(f("EPSG:32755"))
  expect_false(f(NA_character_))
})

test_that("write_height_asset writes a sidecar and gputracer checks it", {
  m <- outer(1:16, 1:16, function(i, j) i + j)
  f <- tempfile(fileext = ".f16.gz")
  on.exit(unlink(c(f, paste0(f, ".json"))), add = TRUE)
  write_height_asset(m, f)
  meta <- jsonlite::fromJSON(paste0(f, ".json"))
  expect_equal(c(meta$ncol, meta$nrow), c(16L, 16L))

  w <- gputracer(m, height_url = f)
  expect_equal(w$x$spec$height$url, f)
  expect_equal(attr(w, "gputracer_assets"), f)
  expect_error(gputracer(m[1:8, 1:8], height_url = f), "16x16")
})

test_that("height_file writes and streams in one call", {
  m <- outer(1:12, 1:10, function(i, j) i * j)
  f <- tempfile(fileext = ".f16.gz")
  on.exit(unlink(c(f, paste0(f, ".json"))), add = TRUE)
  w <- gputracer(m, height_file = f)
  expect_true(file.exists(f))
  expect_null(w$x$spec$height$data)
  expect_equal(w$x$spec$height$url, f)
  expect_error(gputracer(m, height_file = f, height_url = f), "not both")
})

test_that("save_gputracer copies streamed assets next to the page", {
  skip_if_not_installed("htmlwidgets")
  m <- outer(1:12, 1:12, function(i, j) i + j)
  src <- tempfile(fileext = ".f16.gz")
  out <- file.path(tempfile("site"), "map.html")
  on.exit(unlink(c(src, paste0(src, ".json"), dirname(out)), recursive = TRUE), add = TRUE)
  w <- gputracer(m, height_file = src)
  suppressWarnings(save_gputracer(w, out, selfcontained = FALSE))
  expect_true(file.exists(out))
  expect_true(file.exists(file.path(dirname(out), basename(src))))
  html <- paste(readLines(out, warn = FALSE), collapse = "\n")
  expect_match(html, basename(src), fixed = TRUE)
})

test_that("gputracer_example returns a usable DEM", {
  dem <- gputracer_example()
  expect_true(is.matrix(dem))
  expect_gt(ncol(dem), 100)
  w <- gputracer(dem, extent = attr(dem, "extent"), crs = attr(dem, "crs"))
  expect_s3_class(w, "gputracer")
  expect_true(w$x$spec$extent$geographic)
})

test_that("gputracer_update sends one message", {
  sent <- NULL
  session <- list(ns = function(x) x, sendCustomMessage = function(type, msg) sent <<- list(type, msg))
  proxy <- structure(list(id = "map", session = session), class = "gputracer_proxy")
  gputracer_update(proxy, time_of_day = 7.5, water_level = FALSE, camera = list(yaw = 30))
  expect_equal(sent[[1]], "gputracer-update")
  expect_equal(sent[[2]]$time, 7.5)
  expect_false(sent[[2]]$water)
  expect_equal(sent[[2]]$camera$yaw, 30)
  expect_error(gputracer_update(proxy, time_of_day = 30), "between")
})

test_that("matrix extent and crs attributes are used when not given", {
  dem <- gputracer_example()
  w <- gputracer(dem)
  expect_equal(w$x$spec$extent$xmin, attr(dem, "extent")[1])
  expect_true(w$x$spec$extent$geographic)
  expect_false(is.null(w$x$spec$sun$latitude))
  w2 <- gputracer(dem, extent = c(0, 1, 0, 1))
  expect_equal(w2$x$spec$extent$xmax, 1)
})
