import { FRAC, fromNumber, mul, toNumber } from './fixed';

export const BAILOUT = 256;
const LIMIT = fromNumber(BAILOUT);

/**
 * High-precision orbit z -> z^2 + c, returned as interleaved floats
 * [re0, im0, re1, im1, ...]. Stops after the first point past the bailout.
 */
export function referenceOrbit(
  zx: bigint, zy: bigint, cx: bigint, cy: bigint, maxIter: number,
): Float32Array {
  const out = new Float32Array((maxIter + 1) * 2);
  const shift = BigInt(FRAC - 1);
  let n = 0;
  for (;;) {
    out[n * 2] = toNumber(zx);
    out[n * 2 + 1] = toNumber(zy);
    n++;
    if (n > maxIter) break;
    if (n > 1 && (zx > LIMIT || zx < -LIMIT || zy > LIMIT || zy < -LIMIT)) break;
    const x = mul(zx, zx) - mul(zy, zy) + cx;
    zy = ((zx * zy) >> shift) + cy;
    zx = x;
  }
  return out.slice(0, n * 2);
}
