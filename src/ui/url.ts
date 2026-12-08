import { parseDecimal, toDecimal } from '../math/fixed';
import { PALETTES } from '../math/palettes';
import { View, clampZoom, home } from './view';

export function encode(v: View): string {
  const digits = Math.min(56, Math.max(8, Math.ceil(Math.log10(v.zoom)) + 6));
  const q = new URLSearchParams({
    x: toDecimal(v.x, digits),
    y: toDecimal(v.y, digits),
    z: v.zoom.toPrecision(8),
    p: String(v.palette),
    m: v.julia ? 'j' : 'm',
  });
  if (v.julia) {
    q.set('cx', String(v.cx));
    q.set('cy', String(v.cy));
  }
  if (v.formula) q.set('f', String(v.formula));
  if (v.iter) q.set('i', String(v.iter));
  return q.toString();
}

/** Returns null when the query holds no view. Bad fields fall back to defaults. */
export function decode(search: string): View | null {
  const q = new URLSearchParams(search);
  if (!q.has('x') && !q.has('m')) return null;
  const f = Number(q.get('f'));
  const formula = [1, 3, 4].includes(f) ? f : 0;
  const v = home(q.get('m') === 'j', formula);
  const num = (key: string, fallback: number) => {
    const n = parseFloat(q.get(key) ?? '');
    return Number.isFinite(n) ? n : fallback;
  };
  const coord = (key: string, fallback: bigint) => parseDecimal(q.get(key) ?? '') ?? fallback;
  v.x = coord('x', v.x);
  v.y = coord('y', v.y);
  v.zoom = clampZoom(v, num('z', v.zoom));
  v.cx = num('cx', v.cx);
  v.cy = num('cy', v.cy);
  v.palette = Math.min(PALETTES.length - 1, Math.max(0, Math.floor(num('p', 0))));
  const i = Math.floor(num('i', 0));
  v.iter = i > 0 ? Math.min(20000, Math.max(50, i)) : 0;
  return v;
}
