import type { Palette } from '../math/palettes';
import { COLOR, VERT, iterateShader } from './shaders';

export interface Target { tex: WebGLTexture; fbo: WebGLFramebuffer; w: number; h: number }

export interface IterParams {
  formula: number;
  perturb: boolean;
  offsetX: number;
  offsetY: number;
  pix: number;
  iter: number;
  julia: boolean;
  cx: number;
  cy: number;
}

interface Program { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> }

export class Renderer {
  private programs = new Map<string, Program>();
  private refTex: WebGLTexture;
  private refInfo = { len: 0, critStart: 0, critLen: 0 };
  readonly maxSize: number;

  static create(canvas: HTMLCanvasElement): Renderer | null {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false });
    if (!gl || !gl.getExtension('EXT_color_buffer_float')) return null;
    return new Renderer(gl);
  }

  private constructor(readonly gl: WebGL2RenderingContext) {
    this.maxSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    this.refTex = this.texture();
  }

  private texture(): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    return tex;
  }

  private program(key: string, frag: () => string): Program {
    let prog = this.programs.get(key);
    if (prog) return prog;
    const gl = this.gl;
    const p = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag()]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) {
        throw new Error(gl.getShaderInfoLog(s) ?? 'shader compile failed');
      }
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    const u: Program['u'] = {};
    const count = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const name = gl.getActiveUniform(p, i)!.name;
      u[name] = gl.getUniformLocation(p, name);
    }
    prog = { p, u };
    this.programs.set(key, prog);
    return prog;
  }

  createTarget(w: number, h: number, format: 'float' | 'rgba' = 'float'): Target {
    const gl = this.gl;
    const tex = this.texture();
    gl.texStorage2D(gl.TEXTURE_2D, 1, format === 'float' ? gl.R32F : gl.RGBA8, w, h);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fbo, w, h };
  }

  deleteTarget(t: Target): void {
    this.gl.deleteTexture(t.tex);
    this.gl.deleteFramebuffer(t.fbo);
  }

  setReference(ref: Float32Array, crit: Float32Array | null): void {
    const gl = this.gl;
    const len = ref.length / 2;
    const critLen = crit ? crit.length / 2 : len;
    const total = len + (crit ? critLen : 0);
    const rows = Math.ceil(total / 2048);
    const data = new Float32Array(2048 * rows * 2);
    data.set(ref);
    if (crit) data.set(crit, ref.length);
    gl.bindTexture(gl.TEXTURE_2D, this.refTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG32F, 2048, rows, 0, gl.RG, gl.FLOAT, data);
    this.refInfo = { len, critStart: crit ? len : 0, critLen };
  }

  /** Render rows [y0, y0 + rows) of the target. */
  iterate(t: Target, o: IterParams, y0: number, rows: number): void {
    const gl = this.gl;
    const { p, u } = this.program(`${o.formula}:${o.perturb}`, () => iterateShader(o.formula, o.perturb));
    gl.useProgram(p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
    gl.viewport(0, 0, t.w, t.h);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, y0, t.w, rows);
    gl.uniform2f(u.uRes, t.w, t.h);
    gl.uniform2f(u.uOffset, o.offsetX, o.offsetY);
    gl.uniform1f(u.uPix, o.pix);
    gl.uniform1i(u.uIter, o.iter);
    gl.uniform1i(u.uJulia, o.julia ? 1 : 0);
    if (u.uC) gl.uniform2f(u.uC, o.cx, o.cy);
    if (o.perturb) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.refTex);
      gl.uniform1i(u.uRef, 0);
      gl.uniform1i(u.uRefLen, this.refInfo.len);
      gl.uniform1i(u.uCritStart, this.refInfo.critStart);
      gl.uniform1i(u.uCritLen, this.refInfo.critLen);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);
    gl.flush();
  }

  colorize(
    data: Target, out: Target | null,
    x: number, y: number, w: number, h: number,
    scale: number, shiftX: number, shiftY: number,
    pal: Palette, phase: number,
  ): void {
    const gl = this.gl;
    const { p, u } = this.program('color', () => COLOR);
    gl.useProgram(p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, out?.fbo ?? null);
    gl.viewport(x, y, w, h);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, data.tex);
    gl.uniform1i(u.uData, 0);
    gl.uniform2f(u.uRes, w, h);
    gl.uniform2f(u.uOrigin, x, y);
    gl.uniform1f(u.uScale, scale);
    gl.uniform2f(u.uShift, shiftX, shiftY);
    gl.uniform3fv(u.uA, pal.a);
    gl.uniform3fv(u.uB, pal.b);
    gl.uniform3fv(u.uC, pal.c);
    gl.uniform3fv(u.uD, pal.d);
    gl.uniform1f(u.uPhase, phase);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
