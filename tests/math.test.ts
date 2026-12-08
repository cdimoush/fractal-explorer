import { describe, expect, it } from 'vitest';
import { direct, perturb } from '../src/math/escape';
import { FRAC, fromNumber, mul, parseDecimal, toDecimal, toNumber } from '../src/math/fixed';
import { referenceOrbit } from '../src/math/orbit';
import { decode, encode } from '../src/ui/url';
import { home } from '../src/ui/view';

/** Ground truth: iterate entirely in high precision. */
function exact(zx: bigint, zy: bigint, cx: bigint, cy: bigint, maxIter: number): number {
  for (let n = 1; n <= maxIter; n++) {
    const x = mul(zx, zx) - mul(zy, zy) + cx;
    zy = 2n * mul(zx, zy) + cy;
    zx = x;
    const r2 = toNumber(mul(zx, zx) + mul(zy, zy));
    if (r2 > 65536) return n + 1 - Math.log(0.5 * Math.log(r2)) / Math.LN2;
  }
  return -1;
}

const offsets = [[0.31, 0.17], [-0.42, 0.05], [0.08, -0.47], [-0.23, -0.29], [0.5, 0.5]];

describe('fixed point', () => {
  it('round-trips doubles, including tiny ones', () => {
    for (const x of [0, 1, -2.5, 0.1, -0.743643887, 1e-30, -3.7e-33]) {
      expect(toNumber(fromNumber(x))).toBe(x);
    }
  });
  it('round-trips long decimals', () => {
    const s = '-0.775683768009053797469483503934741045728246504';
    expect(toDecimal(parseDecimal(s)!, 45)).toBe(s);
    expect(parseDecimal('nope')).toBeNull();
    expect(FRAC).toBeGreaterThanOrEqual(192);
  });
});

describe('perturbation matches the high-precision reference', () => {
  const spots = [
    { name: 'seahorse 1e6', x: '-0.743643887', y: '0.131825904', span: 3e-6 },
    { name: 'spiral 1e20', x: '-0.775683768009053797469483503934741045728246504', y: '0.136467368294690124733274409617848765197772111', span: 3e-20 },
    { name: 'dendrite 1e30', x: '0', y: '1', span: 3e-30 },
  ];
  for (const s of spots) {
    it(s.name, () => {
      const x = parseDecimal(s.x)!, y = parseDecimal(s.y)!;
      // Float32 orbit, as the GPU receives it.
      const ref = referenceOrbit(0n, 0n, x, y, 4000);
      for (const [u, v] of offsets) {
        const dx = u * s.span, dy = v * s.span;
        const truth = exact(0n, 0n, x + fromNumber(dx), y + fromNumber(dy), 4000);
        expect(perturb(ref, ref, 0, 0, dx, dy, 4000)).toBeCloseTo(truth, 0);
      }
    });
  }

  it('Julia sets, rebasing onto the critical orbit', () => {
    const cx = fromNumber(-0.8), cy = fromNumber(0.156);
    const zx = fromNumber(0.1), zy = fromNumber(0.2);
    const ref = referenceOrbit(zx, zy, cx, cy, 2000);
    const crit = referenceOrbit(0n, 0n, cx, cy, 2000);
    for (const [u, v] of offsets) {
      const dx = u * 1e-6, dy = v * 1e-6;
      const truth = exact(zx + fromNumber(dx), zy + fromNumber(dy), cx, cy, 2000);
      expect(perturb(ref, crit, dx, dy, 0, 0, 2000)).toBeCloseTo(truth, 0);
    }
  });

  it('agrees with direct iteration at shallow depth', () => {
    const ref = referenceOrbit(0n, 0n, fromNumber(-0.5), fromNumber(0.5), 500);
    for (const [u, v] of offsets) {
      expect(perturb(ref, ref, 0, 0, u, v, 500)).toBeCloseTo(direct(0, 0, -0.5 + u, 0.5 + v, 500), 1);
    }
  });
});

describe('URL state', () => {
  it('reopens the same deep Julia view', () => {
    const v = {
      ...home(true), zoom: 3.5e24, cx: -0.123456789, cy: 0.745, palette: 3, iter: 900,
      x: parseDecimal('0.123456789012345678901234567890123')!,
    };
    const back = decode(`?${encode(v)}`)!;
    expect(back).toMatchObject({ julia: true, cx: v.cx, cy: v.cy, palette: 3, iter: 900 });
    // Within a thousandth of a screen.
    expect(Math.abs(toNumber(back.x - v.x))).toBeLessThan(3 / v.zoom / 1000);
  });
  it('ignores a bare URL and clamps nonsense', () => {
    expect(decode('')).toBeNull();
    expect(decode('?x=abc&y=0&z=1e99&p=42')).toMatchObject({ zoom: 1e34, palette: 5 });
  });
});
