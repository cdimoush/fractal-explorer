import { fromNumber } from '../math/fixed';

export interface View {
  x: bigint;
  y: bigint;
  zoom: number;      // 1 = the short side of the screen spans SPAN units
  julia: boolean;
  cx: number;        // Julia constant
  cy: number;
  formula: number;   // 0, 1 (Burning Ship), 3, 4 (Multibrot)
  palette: number;
  iter: number;      // 0 = automatic
}

export const SPAN = 3;
export const MIN_ZOOM = 0.4;
export const DEEP_ZOOM = 1e34;    // float32 deltas underflow beyond this
export const SHALLOW_ZOOM = 5e4;  // variants have no perturbation path
export const PERTURB_FROM = 1e3;

export const maxZoom = (v: View) => (v.formula === 0 ? DEEP_ZOOM : SHALLOW_ZOOM);
export const clampZoom = (v: View, z: number) => Math.min(maxZoom(v), Math.max(MIN_ZOOM, z));

export function autoIter(zoom: number): number {
  const depth = Math.max(0, Math.log10(zoom));
  return Math.min(20000, Math.round(250 + 90 * depth ** 1.5));
}
export const iterations = (v: View) => v.iter || autoIter(v.zoom);

export function home(julia = false, formula = 0): View {
  return {
    x: fromNumber(julia || formula ? 0 : -0.6),
    y: 0n,
    zoom: julia ? 0.9 : 1,
    julia,
    cx: -0.8,
    cy: 0.156,
    formula,
    palette: 0,
    iter: 0,
  };
}
