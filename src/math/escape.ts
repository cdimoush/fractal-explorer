// CPU mirror of the fragment shader in render/shaders.ts. Keep the two in step.
import { BAILOUT } from './orbit';

const B2 = BAILOUT * BAILOUT;

export function smooth(n: number, r2: number, power = 2): number {
  return n + 1 - Math.log(0.5 * Math.log(r2)) / Math.log(power);
}

/** Direct iteration. Returns the smooth escape count, or -1 for interior. */
export function direct(zx: number, zy: number, cx: number, cy: number, maxIter: number): number {
  for (let n = 1; n <= maxIter; n++) {
    const x = zx * zx - zy * zy + cx;
    zy = 2 * zx * zy + cy;
    zx = x;
    const r2 = zx * zx + zy * zy;
    if (r2 > B2) return smooth(n, r2);
  }
  return -1;
}

/**
 * Perturbation with Zhuoran rebasing. `ref` is the orbit through the reference
 * point; `crit` is the orbit of 0 under the same c (for Mandelbrot both are the
 * same array). d is the pixel's offset in z, dc its offset in c.
 */
export function perturb(
  ref: Float32Array, crit: Float32Array,
  dx: number, dy: number, dcx: number, dcy: number, maxIter: number,
): number {
  let orbit = ref;
  let m = 0;
  for (let n = 1; n <= maxIter; n++) {
    const Zx = orbit[m * 2], Zy = orbit[m * 2 + 1];
    const x = 2 * (Zx * dx - Zy * dy) + dx * dx - dy * dy + dcx;
    dy = 2 * (Zx * dy + Zy * dx) + 2 * dx * dy + dcy;
    dx = x;
    m++;
    const zx = orbit[m * 2] + dx, zy = orbit[m * 2 + 1] + dy;
    const r2 = zx * zx + zy * zy;
    if (r2 > B2) return smooth(n, r2);
    // Max norm, not squares: squares of deep-zoom deltas underflow in float32.
    const small = Math.max(Math.abs(zx), Math.abs(zy)) < Math.max(Math.abs(dx), Math.abs(dy));
    if (small || m === orbit.length / 2 - 1) {
      dx = zx;
      dy = zy;
      m = 0;
      orbit = crit;
    }
  }
  return -1;
}
