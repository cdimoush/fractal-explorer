export interface InputHandlers {
  interact(): void;
  pan(dx: number, dy: number): void;
  zoomAt(x: number, y: number, factor: number): void;
  dive(x: number, y: number): void;
  preview(x: number, y: number): void;
  endPreview(): void;
  promote(x: number, y: number): void;
  toggleZoom(): void;
}

export function attachInput(el: HTMLElement, h: InputHandlers): { step(dt: number): void; stop(): void } {
  const pointers = new Map<number, { x: number; y: number }>();
  let vx = 0, vy = 0, lastMove = 0, travelled = 0;
  let hover = { x: 0, y: 0 };
  let longPress = 0;
  let previewing = false;

  const stop = () => { vx = vy = 0; };
  const cancelLongPress = () => { clearTimeout(longPress); longPress = 0; };

  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    h.interact();
    stop();
    el.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    travelled = pointers.size > 1 ? 100 : 0;
    cancelLongPress();
    if (e.pointerType !== 'mouse' && pointers.size === 1) {
      longPress = window.setTimeout(() => {
        previewing = true;
        h.preview(e.clientX, e.clientY);
      }, 450);
    }
  });

  el.addEventListener('pointermove', (e) => {
    hover = { x: e.clientX, y: e.clientY };
    const p = pointers.get(e.pointerId);
    if (!p) {
      if (e.shiftKey) h.preview(e.clientX, e.clientY);
      return;
    }
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    if (previewing) {
      h.preview(e.clientX, e.clientY);
    } else if (pointers.size === 1) {
      travelled += Math.hypot(dx, dy);
      if (travelled > 8) cancelLongPress();
      h.pan(dx, dy);
      const now = performance.now();
      const dt = Math.max(8, now - lastMove);
      lastMove = now;
      vx = dx / dt;
      vy = dy / dt;
    } else if (pointers.size === 2) {
      cancelLongPress();
      const other = [...pointers].find(([id]) => id !== e.pointerId)![1];
      const before = Math.hypot(p.x - other.x, p.y - other.y);
      const after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      h.pan(dx / 2, dy / 2);
      if (before > 0 && after > 0) {
        h.zoomAt((e.clientX + other.x) / 2, (e.clientY + other.y) / 2, after / before);
      }
    }
    p.x = e.clientX;
    p.y = e.clientY;
  });

  const release = (e: PointerEvent) => {
    if (!pointers.delete(e.pointerId)) return;
    cancelLongPress();
    if (previewing) {
      previewing = false; // the preview stays up so it can be tapped
      stop();
      return;
    }
    if (e.type === 'pointerup' && e.shiftKey && travelled < 5) h.promote(e.clientX, e.clientY);
    else if (e.pointerType !== 'mouse' && travelled < 5) h.endPreview();
    if (performance.now() - lastMove > 80 || pointers.size) stop();
  };
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);

  el.addEventListener('wheel', (e) => {
    e.preventDefault();
    h.interact();
    stop();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    const rate = e.ctrlKey ? 0.01 : 0.0018; // ctrlKey = trackpad pinch
    h.zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * unit * rate));
  }, { passive: false });

  el.addEventListener('dblclick', (e) => {
    if (!e.shiftKey) h.dive(e.clientX, e.clientY);
  });

  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (e.key === ' ') {
      if (e.target instanceof HTMLButtonElement) return; // Space presses a focused button
      e.preventDefault();
      if (!e.repeat) h.toggleZoom();
      return;
    }
    const cx = window.innerWidth / 2, cy = window.innerHeight / 2;
    const pans: Record<string, [number, number]> = {
      ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60],
    };
    if (e.key === 'Shift') h.preview(hover.x || cx, hover.y || cy);
    else if (e.key in pans) { h.interact(); h.pan(...pans[e.key]); }
    else if (e.key === '+' || e.key === '=') { h.interact(); h.zoomAt(cx, cy, 1.5); }
    else if (e.key === '-') { h.interact(); h.zoomAt(cx, cy, 1 / 1.5); }
  });
  window.addEventListener('keyup', (e) => { if (e.key === 'Shift') h.endPreview(); });

  return {
    stop,
    step(dt) {
      if (pointers.size || Math.hypot(vx, vy) < 0.02) return;
      h.pan(vx * dt, vy * dt);
      const decay = Math.exp(-dt / 220);
      vx *= decay;
      vy *= decay;
    },
  };
}
