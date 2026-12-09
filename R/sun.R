# Solar path. All times are local solar time: 12 = solar noon. The browser
# never needs a timezone database; it interpolates the arrays shipped here.

.gp_solar_declination <- function(day_of_year) {
  # Cooper's approximation, accurate to about a degree.
  23.44 * sin(2 * pi * (284 + day_of_year) / 365)
}

.gp_sun_position <- function(time, latitude, declination) {
  lat <- latitude * pi / 180
  dec <- declination * pi / 180
  hour <- (time - 12) * pi / 12
  sin_alt <- sin(lat) * sin(dec) + cos(lat) * cos(dec) * cos(hour)
  alt <- asin(pmax(-1, pmin(1, sin_alt)))
  az <- atan2(
    sin(hour),
    cos(hour) * sin(lat) - tan(dec) * cos(lat)
  ) + pi
  az <- az * 180 / pi
  az <- az %% 360
  c(azimuth = az, elevation = alt * 180 / pi)
}

.gp_solar_daylight <- function(latitude, declination) {
  lat <- latitude * pi / 180
  dec <- declination * pi / 180
  cos_h0 <- -tan(lat) * tan(dec)
  if (cos_h0 >= 1) {
    return(c(sunrise = 12, sunset = 12)) # polar night
  }
  if (cos_h0 <= -1) {
    return(c(sunrise = 0, sunset = 24)) # polar day
  }
  h0 <- acos(cos_h0) * 12 / pi
  c(sunrise = max(0, 12 - h0), sunset = min(24, 12 + h0))
}

.gp_synthetic_path <- function() {
  t <- seq(6, 20, by = 0.25)
  u <- (t - 6) / 14
  el <- 45 * sin(pi * u)
  az <- ifelse(
    t <= 14,
    90 * (1 - (t - 6) / 8),
    270 * ((t - 14) / 6)
  )
  list(t = t, az = az, el = el, daylight = c(6, 20))
}

#' Solar path used by the widget
#'
#' Internal helper. Returns a JSON-safe list with a 15-minute path, or a fixed
#' sun when both `sun_azimuth` and `sun_elevation` are supplied.
#'
#' @param latitude,longitude Map centre in WGS84. If either is `NULL`, a
#'   documented synthetic arc is used.
#' @param day_of_year Integer day of year (1-366).
#' @param time_of_day Local solar time (0-24, 12 = solar noon).
#' @param animate_sun Whether the browser should start the daylight cycle.
#' @param sun_azimuth,sun_elevation Optional fixed sun in degrees.
#' @return A list with `mode`, `time`, `daylight`, `playing` and either a
#'   `path` or fixed `azimuth`/`elevation`.
#' @noRd
sun_path <- function(latitude = NULL, longitude = NULL,
                     day_of_year = 355, time_of_day = 18,
                     animate_sun = FALSE,
                     sun_azimuth = NULL, sun_elevation = NULL) {
  day_of_year <- .gp_scalar_number(day_of_year, "day_of_year", 1, 366)
  time_of_day <- .gp_scalar_number(time_of_day, "time_of_day", 0, 24)
  animate_sun <- .gp_scalar_flag(animate_sun, "animate_sun")

  fixed <- !is.null(sun_azimuth) || !is.null(sun_elevation)
  if (fixed) {
    if (is.null(sun_azimuth) || is.null(sun_elevation)) {
      .gp_stop("Supply both `sun_azimuth` and `sun_elevation`, or neither.")
    }
    az <- .gp_scalar_number(sun_azimuth, "sun_azimuth", 0, 360)
    el <- .gp_scalar_number(sun_elevation, "sun_elevation", -90, 90)
    if (animate_sun) {
      .gp_warn("`animate_sun` is ignored when the sun is fixed.")
    }
    return(list(
      mode = "fixed",
      time = time_of_day,
      day_of_year = day_of_year,
      latitude = latitude,
      longitude = longitude,
      daylight = c(0, 24),
      playing = FALSE,
      azimuth = az,
      elevation = el
    ))
  }

  synthetic <- is.null(latitude) || is.null(longitude)
  if (synthetic) {
    sp <- .gp_synthetic_path()
    daylight <- sp$daylight
    time <- min(max(time_of_day, daylight[1]), daylight[2])
    if (!isTRUE(all.equal(time, time_of_day))) {
      .gp_warn("`time_of_day` was clamped to the synthetic daylight window.")
    }
    return(list(
      mode = "solar",
      time = time,
      day_of_year = day_of_year,
      latitude = NULL,
      longitude = NULL,
      daylight = unname(daylight),
      playing = animate_sun,
      path = list(
        t = unname(sp$t),
        az = unname(sp$az),
        el = unname(sp$el)
      )
    ))
  }

  latitude <- .gp_scalar_number(latitude, "latitude", -90, 90)
  longitude <- .gp_scalar_number(longitude, "longitude", -180, 360)
  declination <- .gp_solar_declination(day_of_year)
  daylight <- unname(.gp_solar_daylight(latitude, declination))
  time <- min(max(time_of_day, daylight[1]), daylight[2])
  if (!isTRUE(all.equal(time, time_of_day))) {
    .gp_warn("`time_of_day` was clamped to sunrise/sunset (",
             round(daylight[1], 2), "-", round(daylight[2], 2), " solar time).")
  }

  step <- 0.25
  t <- seq(
    max(0, floor(daylight[1] / step) * step),
    min(24, ceiling(daylight[2] / step) * step),
    by = step
  )
  t <- sort(unique(c(t, daylight[1], daylight[2])))
  pos <- t(vapply(t, function(tt) {
    .gp_sun_position(tt, latitude, declination)
  }, numeric(2)))
  list(
    mode = "solar",
    time = time,
    day_of_year = day_of_year,
    latitude = latitude,
    longitude = longitude,
    daylight = daylight,
    playing = animate_sun,
    path = list(
      t = unname(t),
      az = unname(pos[, "azimuth"]),
      el = unname(pos[, "elevation"])
    )
  )
}
