# Fractal Explorer

Zoom into infinity, in real time, in your browser. A static WebGL2 explorer of the Mandelbrot and Julia sets with no backend and no runtime dependencies.

```bash
npm install
npm run dev     # local server
npm test        # math checks against a high-precision reference
npm run build   # static site in dist/
```

## Features

- Drag, scroll, pinch, double-click and arrow keys, with inertia
- Space starts and stops a steady zoom into the center of the view
- Julia preview on Shift or long-press; click or tap it to open
- Perturbation deep zoom to 10^34
- Smooth coloring, six cosine palettes, color cycling
- Shareable URLs, eight curated places, 4K PNG export
- Burning Ship and Multibrot variants (float precision only)

## The math

Both sets iterate `z → z² + c`. The Mandelbrot set varies `c` with `z₀ = 0`; a Julia set fixes `c` and varies `z₀`. The smooth escape count `ν = n + 1 − log(log|z|)/log 2` removes color bands.

**Deep zoom.** Beyond about 10³, the CPU (in a Web Worker, using BigInt fixed point) computes one reference orbit `Zₙ`. Each pixel iterates only its offset, `δₙ₊₁ = 2Zₙδₙ + δₙ² + δc`, which fits in a 32-bit float. When `|Zₙ + δₙ| < |δₙ|`, the pixel rebases onto the start of the orbit of 0 (Zhuoran, 2021).

**Rendering.** One pass writes `ν` into a float texture in horizontal strips; a second pass colors it, reprojected onto the current view so panning stays responsive while the next frame computes.

## Design choices

- No emulated-double tier: perturbation takes over directly from float32.
- BigInt fixed point, so there is no big-number library.

## Deploy

`.github/workflows/deploy.yml` tests, builds and publishes on every push to `main`. In the repository settings, set Pages → Source to "GitHub Actions".
