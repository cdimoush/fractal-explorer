import './style.css';
import { fromNumber, lerp, toNumber } from './math/fixed';
import { PALETTES } from './math/palettes';
import { IterParams, Renderer, Target } from './render/renderer';
import { attachInput } from './ui/input';
import { PLACES, Place, SEAHORSE } from './ui/places';
import { decode, encode } from './ui/url';
import { PERTURB_FROM, SPAN, View, clampZoom, home, iterations, maxZoom } from './ui/view';
import type { OrbitRequest, OrbitResult } from './worker/orbit.worker';
import OrbitWorker from './worker/orbit.worker?worker';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('view');
const renderer = Renderer.create(canvas);
if (renderer) start(renderer);
else $('fallback').hidden = false;

const ZOOM_RATE = 0.00022; // per ms: doubles about every 3 s

function start(r: Renderer): void {
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const shared = decode(location.search);
  let view: View = shared ?? home();
  let mandelbrot: View | null = null; // where to return from a Julia set
  let touring = !shared && !reducedMotion;
  let flight: ((dt: number) => boolean) | null = null;
  let zooming = false; // toggled with the space bar
  let cycling = false;
  let phase = 0;

  // ---- geometry -----------------------------------------------------------
  let dpr = 1;
  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(canvas.clientWidth * dpr);
    canvas.height = Math.round(canvas.clientHeight * dpr);
  };
  new ResizeObserver(resize).observe(canvas);
  resize();

  /** Plane units per CSS pixel. */
  const unit = (zoom = view.zoom) => SPAN / zoom / Math.min(canvas.clientWidth, canvas.clientHeight);
  const planeAt = (px: number, py: number) => ({
    x: view.x + fromNumber((px - canvas.clientWidth / 2) * unit()),
    y: view.y - fromNumber((py - canvas.clientHeight / 2) * unit()),
  });

  function zoomAt(px: number, py: number, factor: number): void {
    const target = planeAt(px, py);
    const zoom = clampZoom(view, view.zoom * factor);
    const keep = view.zoom / zoom;
    view.x = lerp(target.x, view.x, keep);
    view.y = lerp(target.y, view.y, keep);
    view.zoom = zoom;
  }

  // ---- reference orbit (worker) --------------------------------------------
  const worker = new OrbitWorker();
  let reference: OrbitRequest | null = null;
  let pending = false;
  let refId = 0;
  worker.onmessage = (e: MessageEvent<OrbitResult>) => {
    const { ref, crit, ...request } = e.data;
    r.setReference(ref, crit);
    reference = request;
    pending = false;
    refId++;
    job = null; // anything half drawn used the old orbit
  };

  /** True when the loaded reference orbit can serve the current view. */
  function referenceReady(): boolean {
    const iter = iterations(view);
    const cx = fromNumber(view.cx), cy = fromNumber(view.cy);
    const reach = SPAN / view.zoom * 2;
    const usable = reference !== null
      && reference.julia === view.julia
      && (!view.julia || (reference.cx === cx && reference.cy === cy))
      && Math.abs(toNumber(view.x - reference.x)) < reach
      && Math.abs(toNumber(view.y - reference.y)) < reach;
    if ((!usable || reference!.iter < iter) && !pending) {
      pending = true;
      // Ask for headroom so zooming does not recompute on every frame.
      const request: OrbitRequest = {
        x: view.x, y: view.y, julia: view.julia, cx, cy, iter: Math.ceil(iter * 1.3),
      };
      worker.postMessage(request);
    }
    return usable;
  }

  // ---- progressive rendering -----------------------------------------------
  interface Frame { target: Target; x: bigint; y: bigint; pix: number; key: string; preview: boolean }
  interface Job extends Frame { params: IterParams; row: number }
  let front: Frame | null = null;
  let spare: Target | null = null;
  let job: Job | null = null;
  let budget = 3e8; // pixel-iterations per animation frame, adapted to the GPU
  let lastKey = '';
  let changedAt = 0;

  const renderKey = () => [view.x, view.y, view.zoom, view.julia, view.cx, view.cy,
    view.formula, iterations(view), canvas.width, canvas.height, refId].join();

  function makeJob(key: string, preview: boolean): Job | null {
    const perturb = view.formula === 0 && view.zoom >= PERTURB_FROM;
    if (perturb && !referenceReady()) return null;
    const iter = iterations(view);
    const area = canvas.width * canvas.height;
    const scale = preview ? Math.min(0.6, Math.max(0.15, Math.sqrt(budget / (area * iter)))) : 1;
    const w = Math.max(1, Math.round(canvas.width * scale));
    const h = Math.max(1, Math.round(canvas.height * scale));
    let target = spare;
    if (!target || target.w !== w || target.h !== h) {
      if (target) r.deleteTarget(target);
      target = r.createTarget(w, h);
    }
    spare = null;
    const pix = unit() * canvas.clientWidth / w;
    const params: IterParams = {
      formula: view.formula,
      perturb,
      offsetX: toNumber(perturb ? view.x - reference!.x : view.x),
      offsetY: toNumber(perturb ? view.y - reference!.y : view.y),
      pix,
      iter,
      julia: view.julia,
      cx: view.cx,
      cy: view.cy,
    };
    return { target, x: view.x, y: view.y, pix, key, preview, params, row: 0 };
  }

  function discardJob(): void {
    if (!job) return;
    if (spare) r.deleteTarget(job.target);
    else spare = job.target;
    job = null;
  }

  function render(now: number): void {
    const key = renderKey();
    if (key !== lastKey) { lastKey = key; changedAt = now; }
    const moving = now - changedAt < 100;
    if (view.formula === 0 && view.zoom >= PERTURB_FROM) referenceReady();
    // A stale full-resolution job is wasted work; a preview is worth finishing.
    if (job && !job.preview && job.key !== key) discardJob();
    if (!job && (!front || front.key !== key || (front.preview && !moving))) {
      job = makeJob(key, moving);
    }
    if (!job) return;
    const { target, params } = job;
    const rows = Math.min(target.h - job.row, Math.max(1, Math.floor(budget / (target.w * params.iter))));
    r.iterate(target, params, job.row, rows);
    job.row += rows;
    if (job.row >= target.h) {
      if (front) {
        if (spare) r.deleteTarget(front.target);
        else spare = front.target;
      }
      front = job;
      job = null;
    }
  }

  function present(): void {
    if (!front) return;
    const pix = unit() / dpr;
    r.colorize(front.target, null, 0, 0, canvas.width, canvas.height,
      pix / front.pix,
      toNumber(view.x - front.x) / front.pix,
      toNumber(view.y - front.y) / front.pix,
      PALETTES[view.palette], phase);
  }

  // ---- Julia preview and promotion -------------------------------------------
  let peek: { px: number; py: number; cx: number; cy: number } | null = null;
  let peekTarget: Target | null = null;
  const peekBox = $<HTMLButtonElement>('peek');

  function showPeek(px: number, py: number): void {
    if (view.julia || view.formula !== 0) return;
    const p = planeAt(px, py);
    peek = { px, py, cx: toNumber(p.x), cy: toNumber(p.y) };
  }
  function hidePeek(): void {
    peek = null;
    peekBox.hidden = true;
  }
  function drawPeek(): void {
    if (!peek) return;
    const size = 240;
    const side = Math.round(size * dpr);
    if (!peekTarget || peekTarget.w !== side) {
      if (peekTarget) r.deleteTarget(peekTarget);
      peekTarget = r.createTarget(side, side);
    }
    const pix = 3.2 / side;
    r.iterate(peekTarget, {
      formula: 0, perturb: false, offsetX: 0, offsetY: 0, pix, iter: 300,
      julia: true, cx: peek.cx, cy: peek.cy,
    }, 0, side);
    // Sit beside the cursor, flipping to stay on screen.
    const W = canvas.clientWidth, H = canvas.clientHeight, gap = 24;
    let left = peek.px + gap + size > W ? peek.px - gap - size : peek.px + gap;
    let top = peek.py + gap + size > H ? peek.py - gap - size : peek.py + gap;
    left = Math.max(8, Math.min(W - size - 8, left));
    top = Math.max(8, Math.min(H - size - 8, top));
    r.colorize(peekTarget, null, Math.round(left * dpr), canvas.height - Math.round(top * dpr) - side,
      side, side, 1, 0, 0, PALETTES[view.palette], phase);
    Object.assign(peekBox.style, { left: `${left}px`, top: `${top}px` });
    peekBox.hidden = false;
  }

  const fade = $<HTMLCanvasElement>('fade');
  function crossfade(change: () => void): void {
    present(); // draw and copy in the same task, while the buffer is still valid
    fade.width = canvas.width;
    fade.height = canvas.height;
    fade.getContext('2d')!.drawImage(canvas, 0, 0);
    change();
    discardJob();
    if (front) { spare ??= front.target; front = null; }
    fade.classList.remove('out');
    fade.hidden = false;
    // Start fading once the new view has had a frame to draw underneath.
    setTimeout(() => fade.classList.add('out'), 120);
    setTimeout(() => { fade.hidden = true; }, 800);
  }

  function openJulia(cx: number, cy: number): void {
    crossfade(() => {
      zooming = false;
      mandelbrot = { ...view };
      view = { ...home(true), cx, cy, palette: view.palette, iter: view.iter };
      hidePeek();
      syncPanel();
    });
  }
  const closeJulia = () => crossfade(() => {
    zooming = false;
    view = { ...(mandelbrot ?? home()), palette: view.palette, iter: view.iter };
    mandelbrot = null;
    syncPanel();
  });
  peekBox.onclick = () => { if (peek) openJulia(peek.cx, peek.cy); };
  $('back').onclick = closeJulia;

  // ---- flights ----------------------------------------------------------------
  const ease = (t: number) => t * t * (3 - 2 * t);

  /** Zoom out until both ends are in sight, pan across, zoom in. */
  function flyTo(place: Place): void {
    endTour();
    zooming = false;
    input.stop();
    hidePeek();
    if (view.julia || view.formula) view = { ...home(), palette: view.palette, iter: view.iter };
    syncPanel();
    $('caption').textContent = place.caption;
    $('caption').hidden = false;
    if (reducedMotion) {
      Object.assign(view, { x: place.x, y: place.y, zoom: place.zoom });
      return;
    }
    const from = { x: view.x, y: view.y, zoom: view.zoom };
    const dist = Math.hypot(toNumber(place.x - from.x), toNumber(place.y - from.y));
    const mid = Math.max(0.8, Math.min(from.zoom, place.zoom, dist ? 1 / dist : Infinity));
    const outTime = 120 + 260 * Math.log10(from.zoom / mid);
    const panTime = dist ? 900 : 0;
    const inTime = 120 + 260 * Math.log10(place.zoom / mid);
    let t = 0;
    flight = (dt) => {
      t += dt;
      if (t < outTime) {
        view.zoom = from.zoom * (mid / from.zoom) ** ease(t / outTime);
      } else if (t < outTime + panTime) {
        const k = ease((t - outTime) / panTime);
        view.zoom = mid;
        view.x = lerp(from.x, place.x, k);
        view.y = lerp(from.y, place.y, k);
      } else {
        const k = Math.min(1, (t - outTime - panTime) / inTime);
        view.x = place.x;
        view.y = place.y;
        view.zoom = mid * (place.zoom / mid) ** ease(k);
        return k >= 1;
      }
      return false;
    };
  }

  function autoTour(dt: number): void {
    if (view.zoom >= SEAHORSE.zoom * 8) { touring = false; return; }
    const factor = Math.exp(dt * ZOOM_RATE);
    view.zoom *= factor;
    // Close in on the target a little faster than the zoom, so it drifts to center.
    view.x = lerp(SEAHORSE.x, view.x, factor ** -1.6);
    view.y = lerp(SEAHORSE.y, view.y, factor ** -1.6);
  }

  function endTour(): void {
    touring = false;
    flight = null;
  }

  const input = attachInput(canvas, {
    interact: () => { endTour(); $('caption').hidden = true; $('hint').hidden = true; },
    pan: (dx, dy) => {
      view.x -= fromNumber(dx * unit());
      view.y += fromNumber(dy * unit());
    },
    zoomAt,
    dive: (px, py) => {
      if (reducedMotion) return zoomAt(px, py, 2);
      let done = 0;
      flight = (dt) => {
        const step = Math.min(1 - done, dt / 250);
        done += step;
        zoomAt(px, py, 2 ** step);
        return done >= 1;
      };
    },
    preview: showPeek,
    endPreview: hidePeek,
    toggleZoom: () => {
      // Space also stops whatever else is moving.
      if (touring || flight) endTour();
      else zooming = !zooming;
      input.stop();
      $('caption').hidden = true;
      $('hint').hidden = true;
    },
    promote: (px, py) => {
      if (view.julia || view.formula !== 0) return;
      const p = planeAt(px, py);
      openJulia(toNumber(p.x), toNumber(p.y));
    },
  });

  // ---- panel -------------------------------------------------------------------
  const iterSlider = $<HTMLInputElement>('iter');
  const iterAuto = $<HTMLInputElement>('iter-auto');
  const formula = $<HTMLSelectElement>('formula');
  const places = $<HTMLSelectElement>('places');

  PALETTES.forEach((p, i) => {
    const b = document.createElement('button');
    const stops = Array.from({ length: 9 }, (_, k) => {
      const [red, green, blue] = [0, 1, 2].map((j) =>
        Math.round(255 * Math.min(1, Math.max(0, p.a[j] + p.b[j] * Math.cos(6.283 * (p.c[j] * (k / 8) + p.d[j]))))));
      return `rgb(${red},${green},${blue})`;
    });
    b.style.background = `linear-gradient(90deg, ${stops.join(',')})`;
    b.title = p.name;
    b.setAttribute('aria-label', `${p.name} palette`);
    b.onclick = () => { view.palette = i; syncPanel(); };
    $('palettes').append(b);
  });
  PLACES.forEach((p, i) => places.add(new Option(p.name, String(i))));

  function syncPanel(): void {
    [...$('palettes').children].forEach((b, i) => b.setAttribute('aria-pressed', String(i === view.palette)));
    iterAuto.checked = view.iter === 0;
    iterSlider.value = String(Math.log10(iterations(view)));
    formula.value = String(view.formula);
    $('back').hidden = !view.julia;
  }

  places.onchange = () => {
    if (places.value) flyTo(PLACES[Number(places.value)]);
    places.value = '';
  };
  formula.onchange = () => {
    endTour();
    zooming = false;
    hidePeek();
    mandelbrot = null;
    view = { ...home(false, Number(formula.value)), palette: view.palette, iter: view.iter };
    syncPanel();
  };
  iterSlider.oninput = () => { view.iter = Math.round(10 ** Number(iterSlider.value)); iterAuto.checked = false; };
  iterAuto.onchange = () => { view.iter = iterAuto.checked ? 0 : iterations(view); syncPanel(); };
  const cycle = $<HTMLInputElement>('cycle');
  cycle.disabled = reducedMotion;
  cycle.onchange = () => { cycling = cycle.checked; };
  $('toggle').onclick = () => {
    const panel = $('panel');
    panel.hidden = !panel.hidden;
    $('toggle').setAttribute('aria-expanded', String(!panel.hidden));
  };
  $('home').onclick = () => {
    endTour();
    zooming = false;
    $('caption').hidden = true;
    view = { ...home(view.julia, view.formula), cx: view.cx, cy: view.cy, palette: view.palette, iter: view.iter };
    syncPanel();
  };

  // A mouse click should not leave a control focused, or Space would press it again.
  // Keyboard users (detail === 0) keep their focus.
  window.addEventListener('click', (e) => {
    if (e.detail > 0) (e.target as Element).closest<HTMLElement>('button, input')?.blur();
  });
  window.addEventListener('change', (e) => {
    if (e.target instanceof HTMLSelectElement) e.target.blur();
  });

  // ---- PNG export ---------------------------------------------------------------
  const save = $<HTMLButtonElement>('save');
  save.onclick = async () => {
    const perturb = view.formula === 0 && view.zoom >= PERTURB_FROM;
    if (perturb && !referenceReady()) return;
    endTour();
    save.disabled = true;
    const landscape = canvas.width >= canvas.height;
    const long = Math.min(3840, r.maxSize);
    const w = landscape ? long : Math.round(long * canvas.width / canvas.height);
    const h = landscape ? Math.round(long * canvas.height / canvas.width) : long;
    const data = r.createTarget(w, h);
    const rgba = r.createTarget(w, h, 'rgba');
    const params: IterParams = {
      formula: view.formula, perturb,
      offsetX: toNumber(perturb ? view.x - reference!.x : view.x),
      offsetY: toNumber(perturb ? view.y - reference!.y : view.y),
      pix: unit() * canvas.clientWidth / w,
      iter: iterations(view), julia: view.julia, cx: view.cx, cy: view.cy,
    };
    const palette = PALETTES[view.palette];
    const orbitUsed = refId;
    const rows = Math.max(1, Math.floor(budget / (w * params.iter)));
    for (let y = 0; y < h && refId === orbitUsed; y += rows) {
      r.iterate(data, params, y, Math.min(rows, h - y));
      save.textContent = `Rendering ${Math.round(100 * y / h)}%`;
      await new Promise(requestAnimationFrame);
    }
    if (refId === orbitUsed) {
      r.colorize(data, rgba, 0, 0, w, h, 1, 0, 0, palette, phase);
      const pixels = new Uint8ClampedArray(w * h * 4);
      r.gl.readPixels(0, 0, w, h, r.gl.RGBA, r.gl.UNSIGNED_BYTE, pixels);
      const out = document.createElement('canvas');
      out.width = w;
      out.height = h;
      const ctx = out.getContext('2d')!;
      const image = new ImageData(w, h);
      for (let y = 0; y < h; y++) {
        image.data.set(pixels.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
      }
      ctx.putImageData(image, 0, 0);
      out.toBlob((blob) => {
        if (!blob) return;
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'fractal.png';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      });
    }
    r.deleteTarget(data);
    r.deleteTarget(rgba);
    save.textContent = 'Save PNG';
    save.disabled = false;
  };

  // ---- main loop -------------------------------------------------------------
  let last = performance.now();
  let frameMs = 16.7;
  let hudAt = 0;
  let idleMs = 16.7;
  let urlTimer = 0;
  let url = '';

  function tick(now: number): void {
    const dt = Math.min(100, Math.max(0, now - last));
    last = now;
    frameMs += (dt - frameMs) * 0.1;
    // Judge GPU load against this display's own idle frame time, which may not be 60 Hz.
    if (!job) idleMs += (dt - idleMs) * 0.05;
    else budget = Math.min(3e9, Math.max(1e8, budget * (dt > idleMs * 1.5 + 4 ? 0.7 : 1.25)));
    if (touring) autoTour(dt);
    if (flight && flight(dt)) flight = null;
    input.step(dt);
    if (zooming) {
      view.zoom = clampZoom(view, view.zoom * Math.exp(dt * ZOOM_RATE));
      if (view.zoom >= maxZoom(view)) zooming = false;
    }
    if (cycling) phase = (phase + dt * 0.00006) % 1;
    render(now);
    present();
    drawPeek();

    if (now - hudAt > 200) {
      hudAt = now;
      const exp = Math.floor(Math.log10(view.zoom));
      $('hud-zoom').textContent = exp < 4
        ? `${view.zoom.toFixed(view.zoom < 10 ? 2 : 0)}×`
        : `${(view.zoom / 10 ** exp).toFixed(1)} × 10^${exp}`;
      $('hud-iter').textContent = String(iterations(view));
      $('hud-ms').textContent = `${frameMs.toFixed(1)} ms`;
      $('hud-tier').textContent = view.formula === 0 && view.zoom >= PERTURB_FROM ? 'perturbation' : 'float32';
      if (view.iter === 0) iterSlider.value = String(Math.log10(iterations(view)));
      // The URL follows the view once it stops changing.
      const next = `?${encode(view)}`;
      if (!touring && next !== url) {
        url = next;
        clearTimeout(urlTimer);
        urlTimer = window.setTimeout(() => history.replaceState(null, '', url), 300);
      }
    }
    requestAnimationFrame(tick);
  }

  canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
  canvas.addEventListener('webglcontextrestored', () => location.reload());
  syncPanel();
  requestAnimationFrame(tick);
}
