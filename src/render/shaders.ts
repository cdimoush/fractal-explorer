export const VERT = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

// Pass 1: write the smooth escape count (-1 = interior) into a float texture.
// FORMULA: 0 Mandelbrot/Julia, 1 Burning Ship, 3 or 4 Multibrot. PERTURB: deep zoom.
export const iterateShader = (formula: number, perturb: boolean) => `#version 300 es
#define FORMULA ${formula}
${perturb ? '#define PERTURB' : ''}
precision highp float;
precision highp int;
precision highp sampler2D;

uniform vec2 uRes;      // target size in pixels
uniform vec2 uOffset;   // view center (minus reference center when perturbing)
uniform float uPix;     // plane units per pixel
uniform int uIter;
uniform bool uJulia;
uniform vec2 uC;        // Julia constant
#ifdef PERTURB
uniform sampler2D uRef; // reference orbit(s), 2048 texels wide
uniform int uRefLen;
uniform int uCritStart;
uniform int uCritLen;
vec2 orbit(int i) { return texelFetch(uRef, ivec2(i & 2047, i >> 11), 0).xy; }
#endif
out vec4 outColor;

const float B2 = 65536.0;
const float POWER = ${formula >= 3 ? formula : 2}.0;

float smoothCount(int n, float r2) {
  return max(0.0, float(n) + 1.0 - log(0.5 * log(r2)) / log(POWER));
}

void main() {
  vec2 p = uOffset + (gl_FragCoord.xy - 0.5 * uRes) * uPix;
  float nu = -1.0;
#ifdef PERTURB
  vec2 d = uJulia ? p : vec2(0.0);
  vec2 dc = uJulia ? vec2(0.0) : p;
  int base = 0, len = uRefLen, m = 0;
  vec2 Z = orbit(0);
  for (int n = 1; n <= uIter; n++) {
    d = 2.0 * vec2(Z.x * d.x - Z.y * d.y, Z.x * d.y + Z.y * d.x)
      + vec2(d.x * d.x - d.y * d.y, 2.0 * d.x * d.y) + dc;
    m++;
    Z = orbit(base + m);
    vec2 z = Z + d;
    float r2 = dot(z, z);
    if (r2 > B2) { nu = smoothCount(n, r2); break; }
    // Rebase onto the orbit of 0 (max norm avoids float underflow).
    if (max(abs(z.x), abs(z.y)) < max(abs(d.x), abs(d.y)) || m == len - 1) {
      d = z;
      m = 0;
      base = uCritStart;
      len = uCritLen;
      Z = orbit(base);
    }
  }
#else
  vec2 c = uJulia ? uC : p;
  vec2 z = uJulia ? p : vec2(0.0);
  bool inside = false;
#if FORMULA == 0
  if (!uJulia) { // main cardioid and period-2 bulb never escape
    float q = (c.x - 0.25) * (c.x - 0.25) + c.y * c.y;
    inside = q * (q + c.x - 0.25) < 0.25 * c.y * c.y || (c.x + 1.0) * (c.x + 1.0) + c.y * c.y < 0.0625;
  }
#endif
  for (int n = 1; n <= uIter && !inside; n++) {
#if FORMULA == 1
    z = abs(z);
#endif
    vec2 s = vec2(z.x * z.x - z.y * z.y, 2.0 * z.x * z.y);
#if FORMULA == 3
    s = vec2(s.x * z.x - s.y * z.y, s.x * z.y + s.y * z.x);
#elif FORMULA == 4
    s = vec2(s.x * s.x - s.y * s.y, 2.0 * s.x * s.y);
#endif
    z = s + c;
    float r2 = dot(z, z);
    if (r2 > B2) { nu = smoothCount(n, r2); break; }
  }
#endif
  outColor = vec4(nu, 0.0, 0.0, 1.0);
}`;

// Pass 2: color the counts, reprojecting the last finished frame onto the current view.
export const COLOR = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D uData;
uniform vec2 uRes;     // output viewport size
uniform vec2 uOrigin;  // output viewport origin
uniform float uScale;  // data texels per output pixel
uniform vec2 uShift;   // view movement since the data was rendered, in texels
uniform vec3 uA, uB, uC, uD;
uniform float uPhase;
out vec4 outColor;
const vec3 INTERIOR = vec3(0.016, 0.016, 0.027);
void main() {
  ivec2 size = textureSize(uData, 0);
  vec2 t = (gl_FragCoord.xy - uOrigin - 0.5 * uRes) * uScale + uShift + 0.5 * vec2(size);
  vec3 col = INTERIOR;
  if (all(greaterThanEqual(t, vec2(0.0))) && all(lessThan(t, vec2(size)))) {
    float nu = texelFetch(uData, ivec2(t), 0).r;
    if (nu >= 0.0) col = uA + uB * cos(6.2831853 * (uC * (sqrt(nu) * 0.17 + uPhase) + uD));
  }
  outColor = vec4(col, 1.0);
}`;
