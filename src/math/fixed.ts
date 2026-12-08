// BigInt fixed point: a value v is stored as v * 2^FRAC.
// 192 fraction bits is about 57 decimal digits, well past the 10^34 zoom cap.
export const FRAC = 192;
const F = BigInt(FRAC);

const view = new DataView(new ArrayBuffer(8));

/** Exact conversion of a double (including very small ones) to fixed point. */
export function fromNumber(x: number): bigint {
  if (x === 0 || !Number.isFinite(x)) return 0n;
  view.setFloat64(0, x);
  const bits = view.getBigUint64(0);
  const exp = Number((bits >> 52n) & 0x7ffn);
  let mant = bits & 0xfffffffffffffn;
  if (exp) mant |= 1n << 52n;
  const shift = (exp || 1) - 1075 + FRAC;
  const v = shift >= 0 ? mant << BigInt(shift) : mant >> BigInt(-shift);
  return bits >> 63n ? -v : v;
}

export function toNumber(v: bigint): number {
  const neg = v < 0n;
  let a = neg ? -v : v;
  if (a === 0n) return 0;
  const extra = Math.max(0, a.toString(2).length - 64);
  a >>= BigInt(extra);
  const n = Number(a) * 2 ** (extra - FRAC);
  return neg ? -n : n;
}

export const mul = (a: bigint, b: bigint): bigint => (a * b) >> F;

export function parseDecimal(s: string): bigint | null {
  const m = /^(-)?(\d{1,6})(?:\.(\d{0,80}))?$/.exec(s.trim());
  if (!m) return null;
  const frac = m[3] ?? '';
  const den = 10n ** BigInt(frac.length);
  const num = BigInt(m[2] + frac);
  const v = ((num << F) + den / 2n) / den;
  return m[1] ? -v : v;
}

export function toDecimal(v: bigint, digits: number): string {
  const neg = v < 0n;
  const a = neg ? -v : v;
  const scale = 10n ** BigInt(digits);
  const r = (a * scale + (1n << (F - 1n))) >> F;
  const s = r.toString().padStart(digits + 1, '0');
  const out = `${s.slice(0, -digits)}.${s.slice(-digits)}`.replace(/\.?0+$/, '');
  return neg && r !== 0n ? `-${out}` : out;
}

/** a + (b - a) * t, without losing precision in a or b. */
export function lerp(a: bigint, b: bigint, t: number): bigint {
  return a + mul(b - a, fromNumber(t));
}
