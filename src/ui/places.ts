import { parseDecimal } from '../math/fixed';

export interface Place { name: string; caption: string; x: bigint; y: bigint; zoom: number }

const at = (name: string, x: string, y: string, zoom: number, caption: string): Place =>
  ({ name, caption, zoom, x: parseDecimal(x)!, y: parseDecimal(y)! });

export const PLACES: Place[] = [
  at('The whole set', '-0.6', '0', 1, 'Every point here is one c in z² + c.'),
  at('Seahorse Valley', '-0.743643887', '0.131825904', 400, 'Rows of seahorse tails curl between the two largest bulbs.'),
  at('Elephant Valley', '0.2819', '0.0092', 120, 'A parade of trunks marches out of the main cardioid.'),
  at('Galaxy Spiral', '-0.761574', '-0.0847596', 1500, 'One arm of seahorses winds inward like a galaxy.'),
  at('Needle Minibrot', '-1.7548776662', '0', 45, 'A near-perfect copy of the whole set, hiding on the antenna.'),
  at('Antenna Island', '-0.16070135', '1.0375665', 60, 'A tiny sibling of the set, strung on filaments of lightning.'),
  at('Endless Spiral', '-0.775683768009053797469483503934741045728246504',
    '0.136467368294690124733274409617848765197772111', 1e20,
    'A hundred quintillion times magnification, and the spiral never ends.'),
  at('Lightning at i', '0', '1', 1e30, 'At 10³⁰ the dendrite at c = i still forks. Floats gave up long ago.'),
];

export const SEAHORSE = PLACES[1];
