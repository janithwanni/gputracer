## Submission

This is the first CRAN submission of gputracer.

## Test environments

* local macOS (aarch64), R release: 0 errors, 0 warnings, 1 note
* TODO before submitting: GitHub Actions (ubuntu, macOS, Windows; the
  R-CMD-check workflow), `devtools::check_win_devel()`, and
  `rhub::rhub_check()`. Update this list with their results.

## R CMD check results

0 errors | 0 warnings | 1 note

* checking CRAN incoming feasibility ... NOTE
  New submission.

## Notes for the reviewer

* The widget renders with 'WebGPU' in the browser. Examples, tests and
  vignettes only build the widget object and its HTML; nothing requires a GPU
  or a browser during checks.
* 'rayshader' (Suggests) is used only by the `ggplot` method. Its tests are
  skipped when it is not installed.
* The bundled example DEM (inst/extdata, 60 KB) is CC-BY 4.0; attribution is in
  inst/COPYRIGHTS and in ?gputracer_example.
