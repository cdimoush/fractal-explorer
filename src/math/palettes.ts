export type Vec3 = [number, number, number];
export interface Palette { name: string; a: Vec3; b: Vec3; c: Vec3; d: Vec3 }

// color(t) = a + b * cos(2pi * (c*t + d))
export const PALETTES: Palette[] = [
  { name: 'Ocean', a: [0.5, 0.5, 0.5], b: [0.5, 0.5, 0.5], c: [1, 1, 1], d: [0.0, 0.1, 0.2] },
  { name: 'Ember', a: [0.5, 0.3, 0.2], b: [0.5, 0.35, 0.25], c: [1, 1, 1], d: [0.5, 0.6, 0.7] },
  { name: 'Spectrum', a: [0.5, 0.5, 0.5], b: [0.5, 0.5, 0.5], c: [1, 1, 1], d: [0.0, 0.33, 0.67] },
  { name: 'Dusk', a: [0.5, 0.5, 0.5], b: [0.5, 0.5, 0.5], c: [2, 1, 0], d: [0.5, 0.2, 0.25] },
  { name: 'Moss', a: [0.35, 0.5, 0.35], b: [0.3, 0.45, 0.3], c: [1, 1, 0.5], d: [0.8, 0.9, 0.3] },
  { name: 'Ink', a: [0.55, 0.55, 0.58], b: [0.45, 0.45, 0.42], c: [1, 1, 1], d: [0.5, 0.5, 0.5] },
];
