# Methods

The current renderer rasterises a displaced, level-of-detail
height-field mesh and ray-marches only the sun shadow map. The sections
below on ray-marching and the max-height mip chain describe the earlier
primary pass; the shadow-map, normal, water, sky and solar equations
still apply. This note records the equations and the approximations; the
WGSL is in `inst/htmlwidgets/lib/gputracer/shaders.js`.

## 1. Height field

R normalises the elevation grid to

``` math
h_{ij} = \frac{z_{ij} - z_{\min}}{z_{\max} - z_{\min}} \in [0,1]
```

and stores it as little-endian IEEE 754 binary16, row-major (row 0 =
north). The shader reconstructs metres for the readout with

``` math
z = z_{\min} + h (z_{\max} - z_{\min}).
```

The vertical scale in world units is `heightScale`. Without `zscale` it
is a visual choice, `0.15 * exaggeration`; with `zscale` it is
`elev_range / zscale / ncol`, clamped to 0.002–0.5 to keep the camera
usable. The height field is not a mesh: there are no triangles, normals
or UVs in the payload.

## 2. Ray-march

For a pixel, the camera ray is

``` math
\mathbf{o} = \mathbf{c}, \qquad
\mathbf{d} = \text{normalize}(\mathbf{r}),
```

where $`\mathbf{c}`$ is the orbit camera and $`\mathbf{r}`$ the ray
through the pixel. The height is sampled at a world $`x,z`$ as
$`y = h(x,z)\,\text{heightScale}`$. The ray starts at the terrain
bounding box and advances with an adaptive step:

``` math
t_{k+1} = t_k + \max(\Delta t_{\min}, \alpha\,(y_k - h(x_k,z_k))).
```

If the ray goes below the surface, the previous and current samples are
bisected a few times. This is the standard height-field march used by
raymarching demos; it can miss thin spikes and is not a watertight
intersection. At the hit, the surface point is the bisected $`t`$.

The maximum-height mip chain is a compute pass:

``` math
M_0 = h, \qquad M_{k+1}(i,j) = \max_{2\times2} M_k.
```

The march skips a mip level when the ray’s current height is above that
level’s maximum, which avoids stepping through empty space over valleys.

## 3. Normals

Finite differences on the height texture:

``` math
\mathbf{n} = \text{normalize}\left(
  -\frac{\partial h}{\partial x}, 1, -\frac{\partial h}{\partial z}
\right).
```

The shader computes this with central differences and scales the
horizontal terms by `heightScale` and the grid aspect. Near-vertical
side walls have a small $`n_y`$; the `sf` path uses

``` math
w = \text{smoothstep}(0.30, 0.75, n_y), \qquad
\text{color} \leftarrow \text{color} \cdot \text{mix}(0.38, 1.0, w)
```

to darken them. This is a raster trick, not real side-wall geometry.

## 4. Shadow map

A sun-space depth map is rendered from the same height field. The light
direction is

``` math
\mathbf{l} = (\cos e \sin a,\ \sin e,\ \cos e \cos a),
```

where $`a`$ is the azimuth from north and $`e`$ the elevation. The
shadow pass writes the maximum height seen along the light ray into an
`r32float` texture. The primary pass projects the surface point into
light space and compares its height with the stored maximum, with a
small bias and a 3x3 PCF kernel:

``` math
S(\mathbf{p}) = \frac{1}{9}\sum_{i,j} \left[ h(\mathbf{p}) \le M(\mathbf{p}_{ij}) + \epsilon \right].
```

This is a height-field shadow map, not a ray-traced shadow. It cannot
capture self-shadowing from overhangs (there are none) or transparent
objects, and the bias trades acne against contact-shadow loss.

## 5. Ambient occlusion

The renderer uses a curvature term rather than ray-traced AO. For the
local height Laplacian $`L = \nabla^2 h`$,

``` math
AO = \text{clamp}\left(1 - k\,\max(0, -L), 0, 1\right).
```

Valleys (negative Laplacian with this sign convention) darken; ridges
stay bright. This is cheap and stable, but it is not a visibility
integral and it does not produce long-range occlusion.

## 6. Water

The water plane is at `water_level`, converted to the same normalised
height. For a ray that hits the plane before the terrain:

- the view direction is refracted with a fixed index ratio;
- the water colour is absorbed with depth: $`\exp(-\sigma_d\,d)`$
  between the surface and the terrain hit;
- a Fresnel term mixes the deep colour with a sky reflection:
  $`F = F_0 + (1-F_0)(1-\cos\theta)^5`$;
- a sun glint is added from the reflection of the light direction.

The reflection is a single sky sample, not a reflected scene render. The
water is therefore convincing at a distance and in the demo’s low-sun
view, but it does not reflect the terrain or labels.

## 7. Sky, fog and tonemap

The sky is a two-colour gradient plus a sun disc:

``` math
\text{sky}(\mathbf{d}) = \text{mix}(\text{horizon},\text{zenith}, |d_y|^{\gamma})
+ \text{sunColor}\cdot\max(0,\mathbf{d}\cdot\mathbf{l})^p.
```

Distance fog blends the surface colour toward the horizon colour with
$`1-\exp(-\rho t)`$. The HDR result is tone-mapped with the ACES fitted
curve and then encoded to the canvas. The canvas is `bgra8unorm`; the
compute output is `rgba16float`.

## 8. Solar path

`R/sun.R` uses the standard spherical-astronomy solar-position equations
(a simplified form of those in NOAA’s solar calculator, without the
equation of time):

- declination from the day angle (Cooper’s approximation),
- hour angle from local solar time,
- elevation and azimuth from latitude, declination and hour angle.

The path is sampled every 15 minutes between sunrise and sunset, with
the endpoints inserted exactly. The slider is in **local solar time**,
not civil time; there is no timezone or DST correction in v1. When the
input has no CRS and no latitude/longitude, a synthetic arc is used:
sunrise 06:00 at azimuth 90°, solar noon at elevation 45°, sunset 20:00
at azimuth 270°.

## 9. Color overlay

A palette is a 256x1 PNG; a user texture or `sf` overlay is a PNG at
`overlay_resolution`. The shader samples the overlay with the terrain’s
normalised $`x,z`$ coordinates. The overlay’s top row is north, so the
sample is `uv`, not `1 - uv`. A mip chain is built with a 2x2 average;
`textureSampleLevel` uses a distance-based LOD.

The `sf` overlay is drawn in R with
[`sf::plot`](https://r-spatial.github.io/sf/reference/plot.html) at the
same extent as the height grid, with a transparent background. Borders
and labels are anti-aliased into the PNG; they are not vector geometry.

## 10. `plot_gg` reuse

For a ggplot,
`rayshader::plot_gg(plot = FALSE, save_height_matrix = TRUE)` returns
the same height matrix it would use for its own mesh. The adapter strips
the returned `rayimg` class, applies

``` math
h = 1 - H^\top
```

to convert from the plot’s image orientation to the terrain’s top-left
orientation, and clamps to $`[0,1]`$. The colour raster is the same plot
with `theme_void()` and no legend, rendered at the same pixel
dimensions. This is why the method can reuse rayshader’s exact height
extraction without depending on `rgl` at widget runtime.

## 11. Approximations and limits

| Approximation          | Consequence                              |
|------------------------|------------------------------------------|
| Height field, no mesh  | no overhangs, caves, true vertical walls |
| One shadow map         | hard-ish shadows, no multi-bounce light  |
| Curvature AO           | no long-range occlusion                  |
| Single sky reflection  | water does not reflect terrain           |
| Real-time              | no path-traced GI, DOF or bloom          |
| Rasterised `sf` labels | labels are not vector text               |
| Local solar time       | no timezone/DST                          |

These are deliberate: the goal is a small, interactive web widget, not
an offline path tracer.
[`rayshader::render_highquality()`](https://www.rayshader.com/reference/render_highquality.html)
remains the right tool for final stills.

## References

- Inigo Quilez, “Raymarching” and “Terrain raymarching” notes,
  <https://iquilezles.org/articles/>.
- Peter Shirley, *Ray Tracing in One Weekend* (ray–surface intersection
  and normals).
- NOAA Global Monitoring Laboratory, solar position equations,
  <https://gml.noaa.gov/grad/solcalc/calcdetails.html>.
- Tyler Morgan-Wall, `rayshader` and `plot_gg`,
  <https://www.rayshader.com/>.
- Mapzen Terrain Tiles, <https://registry.opendata.aws/terrain-tiles/>.
- Krzysztof Narkowicz, “ACES Filmic Tone Mapping Curve”,
  <https://knarkowicz.wordpress.com/2016/01/06/aces-filmic-tone-mapping-curve/>.
