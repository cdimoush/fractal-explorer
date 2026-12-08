import { referenceOrbit } from '../math/orbit';

export interface OrbitRequest {
  x: bigint; y: bigint; julia: boolean; cx: bigint; cy: bigint; iter: number;
}
export interface OrbitResult extends OrbitRequest {
  ref: Float32Array; crit: Float32Array | null;
}

self.onmessage = (e: MessageEvent<OrbitRequest>) => {
  const q = e.data;
  const ref = q.julia
    ? referenceOrbit(q.x, q.y, q.cx, q.cy, q.iter)
    : referenceOrbit(0n, 0n, q.x, q.y, q.iter);
  const crit = q.julia ? referenceOrbit(0n, 0n, q.cx, q.cy, q.iter) : null;
  const result: OrbitResult = { ...q, ref, crit };
  const buffers = crit ? [ref.buffer, crit.buffer] : [ref.buffer];
  (self as unknown as Worker).postMessage(result, buffers as ArrayBuffer[]);
};
