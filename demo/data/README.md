# Demo data

`portphillip_dem_1024.tif` is a small elevation fixture for the Port Phillip /
Melbourne demo. It is a crop of the **Mapzen Terrain Tiles** dataset, derived
from the AWS Open Data mirror:

- Source: <https://registry.opendata.aws/terrain-tiles/>
- Tiles: `https://s3.amazonaws.com/elevation-tiles-prod/geotiff/11/{x}/{y}.tif`
- Tiles used: `x = 1843:1850`, `y = 1255:1260` (48 tiles)
- Processing: mosaic in Web Mercator, reproject to EPSG:4326, crop to
  144.316–145.371 E / 38.411–37.579 S, then 3x mean aggregation.
- Final grid: 869 rows x 1102 columns, 2.58 MB GeoTIFF, elevation about
  -76 to 627 m.
- Licence: **CC-BY 4.0**, Mapzen / AWS Open Data.

`dandenong_dem_4096.tif` is the high-detail fixture used by the "Detail zoom"
section. It is also derived from Mapzen Terrain Tiles, but at zoom 13 and
covers a deliberately wider regional block:

- Tiles: `https://s3.amazonaws.com/elevation-tiles-prod/geotiff/13/{x}/{y}.tif`
- Tiles used: `x = 7395:7409`, `y = 5020:5035` (240 tiles)
- Processing: mosaic in Web Mercator, reproject to EPSG:4326, crop to
  145.0-145.6 E / 38.1-37.6 S (negative latitude), resample bilinear to a
  4096 x 4096 grid.
  Negative bathymetry/edge fill is clamped to sea level.
- Final grid: 4096 x 4096, about 56.7 MB GeoTIFF, elevation 0-870.3 m,
  about 12 m per pixel over a 52 km square.
- Licence: **CC-BY 4.0**, Mapzen / AWS Open Data.

The fixtures are checked in so the Quarto demo renders offline. To regenerate
them from the source tiles, run `demo/prepare-data.R` and
`demo/prepare-detail.R` from the `demo` directory.

`nc.shp` used by the `sf` demo is shipped with the `sf` package (US Census,
public domain); it is not redistributed here.

`sri_lanka_dem_8192.tif` is the whole-island fixture used by the Sri Lanka
demo. It is built from 1-arcsecond SRTM tiles:

- Source: <https://registry.opendata.aws/terrain-tiles/>
- Tiles: `https://s3.amazonaws.com/elevation-tiles-prod/skadi/N{lat}/N{lat}E{lon}.hgt.gz`
- Tiles used: latitude 5–9 N, longitude 78–82 E (25 tiles)
- Processing: mosaic, reproject to EPSG:4326, crop to 78–83 E / 5–10 N,
  resample bilinear to 8192 x 8192, clamp sub-sea SRTM voids to -10 m.
- Final grid: 8192 x 8192, 63.5 MB GeoTIFF, elevation -10 to 2,518 m,
  about 67 m per pixel.
- Browser payload: `sri_lanka_dem_8192.f16.gz` (28.9 MB), streamed via
  `height_url`; the HTML does not embed it.
- Licence: **CC-BY 4.0**, Mapzen / AWS Open Data.
