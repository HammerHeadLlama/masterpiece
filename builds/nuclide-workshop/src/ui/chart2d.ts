import { cfont, TEACHER_EVENT } from './teacher';
import { NUCLIDES } from '../physics/nuclides';
import type { ChainStep } from '../physics/chains';
import { AXES, axisTitle, range, ticks, type AxisKey } from './axes';

const MAGIC = [2, 8, 20, 28, 50, 82, 126];
const M = { l: 62, r: 16, t: 14, b: 46 };

export interface Chart2DEvents {
  hover(i: number | null, clientX: number, clientY: number): void;
  pick(i: number): void;
}

export class Chart2D {
  private ctx: CanvasRenderingContext2D;
  private x: AxisKey = 'n';
  private y: AxisKey = 'z';
  private col: Uint8ClampedArray = new Uint8ClampedArray(NUCLIDES.length * 3);
  private sx = new Float32Array(NUCLIDES.length);
  private sy = new Float32Array(NUCLIDES.length);
  private selected = -1;
  private hovered = -1;
  private chainSteps: ChainStep[] = [];
  private chainShown = 0;
  /** one-step decay arrows of the selected nuclide, drawn faintly when no chain is active */
  private preview: ChainStep[] = [];
  /** data window [x0, x1, y0, y1]; null = auto */
  private win: [number, number, number, number] | null = null;
  private dpr = 1;
  private w = 0;
  private h = 0;
  private drag: { x: number; y: number; win: [number, number, number, number]; moved: boolean } | null = null;

  constructor(private canvas: HTMLCanvasElement, private ev: Chart2DEvents) {
    this.ctx = canvas.getContext('2d')!;
    new ResizeObserver(() => this.resize()).observe(canvas);
    addEventListener(TEACHER_EVENT, () => this.draw());
    canvas.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      this.drag = { x: e.offsetX, y: e.offsetY, win: this.window(), moved: false };
    });
    canvas.addEventListener('pointermove', (e) => this.onMove(e));
    canvas.addEventListener('pointerup', (e) => {
      const d = this.drag;
      this.drag = null;
      if (d && !d.moved) { const i = this.nearest(e.offsetX, e.offsetY); if (i >= 0) this.ev.pick(i); }
    });
    canvas.addEventListener('pointerleave', () => { this.hovered = -1; this.ev.hover(null, 0, 0); this.draw(); });
    canvas.addEventListener('dblclick', () => { this.win = null; this.draw(); });
  }

  setAxes(x: AxisKey, y: AxisKey) { this.x = x; this.y = y; this.win = null; this.draw(); }
  setColours(c: Uint8ClampedArray) { this.col = c; this.draw(); }
  setSelected(i: number) { this.selected = i; this.draw(); }
  setChain(steps: ChainStep[], shown = steps.length) { this.chainSteps = steps; this.chainShown = shown; this.draw(); }
  setPreview(steps: ChainStep[]) { this.preview = steps; this.draw(); }
  resetView() { this.win = null; this.draw(); }

  /** Screen position of a nuclide (CSS px), for overlays. */
  screenOf(i: number): [number, number] | null {
    return Number.isNaN(this.sx[i]) ? null : [this.sx[i], this.sy[i]];
  }

  private resize() {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = window.devicePixelRatio || 1;
    this.w = r.width; this.h = r.height;
    this.canvas.width = Math.round(r.width * this.dpr);
    this.canvas.height = Math.round(r.height * this.dpr);
    this.draw();
  }

  private auto(): [number, number, number, number] {
    const [x0, x1] = range(AXES[this.x], (i) => !Number.isNaN(AXES[this.y].values[i]));
    const [y0, y1] = range(AXES[this.y], (i) => !Number.isNaN(AXES[this.x].values[i]));
    const px = (x1 - x0) * 0.02 + (AXES[this.x].integer ? 1 : 0);
    const py = (y1 - y0) * 0.03 + (AXES[this.y].integer ? 1 : 0);
    return [x0 - px, x1 + px, y0 - py, y1 + py];
  }
  private window(): [number, number, number, number] { return this.win ?? this.auto(); }

  private onWheel(e: WheelEvent) {
    e.preventDefault();
    const [x0, x1, y0, y1] = this.window();
    const f = Math.exp(e.deltaY * 0.0015);
    const pw = this.w - M.l - M.r, ph = this.h - M.t - M.b;
    const fx = (e.offsetX - M.l) / pw, fy = 1 - (e.offsetY - M.t) / ph;
    const cx = x0 + fx * (x1 - x0), cy = y0 + fy * (y1 - y0);
    this.win = [cx - (cx - x0) * f, cx + (x1 - cx) * f, cy - (cy - y0) * f, cy + (y1 - cy) * f];
    this.draw();
  }

  private onMove(e: PointerEvent) {
    if (this.drag) {
      const dx = e.offsetX - this.drag.x, dy = e.offsetY - this.drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) this.drag.moved = true;
      if (this.drag.moved) {
        const [x0, x1, y0, y1] = this.drag.win;
        const pw = this.w - M.l - M.r, ph = this.h - M.t - M.b;
        const ux = (dx / pw) * (x1 - x0), uy = (dy / ph) * (y1 - y0);
        this.win = [x0 - ux, x1 - ux, y0 + uy, y1 + uy];
        this.draw();
        return;
      }
    }
    const i = this.nearest(e.offsetX, e.offsetY);
    if (i !== this.hovered) { this.hovered = i; this.draw(); }
    this.ev.hover(i >= 0 ? i : null, e.clientX, e.clientY);
  }

  private nearest(px: number, py: number): number {
    let best = -1, bd = 10 * 10;
    for (let i = 0; i < NUCLIDES.length; i++) {
      const dx = this.sx[i] - px, dy = this.sy[i] - py;
      const d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  draw() {
    if (!this.w) return;
    const ctx = this.ctx, css = getComputedStyle(this.canvas);
    const fg = css.getPropertyValue('--fg').trim() || '#111';
    const muted = css.getPropertyValue('--muted').trim() || '#666';
    const grid = css.getPropertyValue('--grid').trim() || '#ddd';
    const accent = css.getPropertyValue('--accent').trim() || '#c2410c';
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    const [x0, x1, y0, y1] = this.window();
    const pw = this.w - M.l - M.r, ph = this.h - M.t - M.b;
    const X = (v: number) => M.l + ((v - x0) / (x1 - x0)) * pw;
    const Y = (v: number) => M.t + (1 - (v - y0) / (y1 - y0)) * ph;
    const ax = AXES[this.x], ay = AXES[this.y];

    // grid + ticks
    ctx.font = cfont(11, 'ui-monospace, Menlo, monospace');
    ctx.lineWidth = 1;
    ctx.strokeStyle = grid; ctx.fillStyle = muted;
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    for (const t of ticks(x0, x1, Math.max(3, pw / 90))) {
      const p = Math.round(X(t)) + 0.5;
      ctx.beginPath(); ctx.moveTo(p, M.t); ctx.lineTo(p, M.t + ph); ctx.stroke();
      ctx.fillText(fmtTick(t), p, M.t + ph + 5);
    }
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    for (const t of ticks(y0, y1, Math.max(3, ph / 60))) {
      const p = Math.round(Y(t)) + 0.5;
      ctx.beginPath(); ctx.moveTo(M.l, p); ctx.lineTo(M.l + pw, p); ctx.stroke();
      ctx.fillText(fmtTick(t), M.l - 6, p);
    }
    ctx.fillStyle = fg;
    ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    ctx.font = cfont(12, 'system-ui, sans-serif');
    ctx.fillText(axisTitle(ax), M.l + pw / 2, this.h - 4);
    ctx.save(); ctx.translate(14, M.t + ph / 2); ctx.rotate(-Math.PI / 2);
    ctx.textBaseline = 'middle'; ctx.fillText(axisTitle(ay), 0, 0); ctx.restore();

    ctx.save();
    ctx.beginPath(); ctx.rect(M.l, M.t, pw, ph); ctx.clip();

    // magic numbers on N–Z charts
    const magicX = this.x === 'n' || this.x === 'z', magicY = this.y === 'z' || this.y === 'n';
    if (magicX || magicY) {
      ctx.setLineDash([4, 4]); ctx.strokeStyle = muted; ctx.globalAlpha = 0.45;
      for (const m of MAGIC) {
        if (magicX) { const p = X(m); ctx.beginPath(); ctx.moveTo(p, M.t); ctx.lineTo(p, M.t + ph); ctx.stroke(); }
        if (magicY && (this.y === 'z' ? m <= 82 : true)) { const p = Y(m); ctx.beginPath(); ctx.moveTo(M.l, p); ctx.lineTo(M.l + pw, p); ctx.stroke(); }
      }
      ctx.setLineDash([]); ctx.globalAlpha = 1;
    }
    if (this.y === 'resid' || this.y === 'qa' || this.y === 'qbm' || this.y === 'nmz') {
      ctx.strokeStyle = muted; ctx.beginPath(); ctx.moveTo(M.l, Y(0)); ctx.lineTo(M.l + pw, Y(0)); ctx.stroke();
    }

    // points
    const cellX = ax.integer ? pw / (x1 - x0) : 0;
    const cellY = ay.integer ? ph / (y1 - y0) : 0;
    const square = ax.integer && ay.integer;
    const sz = square ? Math.max(1.5, Math.min(cellX, cellY) * 0.92) : Math.max(2.5, Math.min(6, 900 / Math.sqrt(pw * ph) * 3));
    for (let i = 0; i < NUCLIDES.length; i++) {
      const vx = ax.values[i], vy = ay.values[i];
      if (Number.isNaN(vx) || Number.isNaN(vy)) { this.sx[i] = NaN; this.sy[i] = NaN; continue; }
      const px = X(vx), py = Y(vy);
      this.sx[i] = px; this.sy[i] = py;
      if (px < M.l - sz || px > M.l + pw + sz || py < M.t - sz || py > M.t + ph + sz) continue;
      const c = `rgb(${this.col[i * 3]},${this.col[i * 3 + 1]},${this.col[i * 3 + 2]})`;
      const hollow = NUCLIDES[i].sys;
      if (square) {
        if (hollow) { ctx.strokeStyle = c; ctx.lineWidth = Math.max(0.8, sz * 0.18); ctx.strokeRect(px - sz / 2, py - sz / 2, sz, sz); }
        else { ctx.fillStyle = c; ctx.fillRect(px - sz / 2, py - sz / 2, sz, sz); }
      } else {
        ctx.beginPath(); ctx.arc(px, py, sz / 2, 0, 2 * Math.PI);
        if (hollow) { ctx.strokeStyle = c; ctx.lineWidth = 1; ctx.stroke(); } else { ctx.fillStyle = c; ctx.fill(); }
      }
    }

    // decay preview (faint, dashed): where the selected nuclide goes in one step
    if (this.preview.length) {
      ctx.save();
      ctx.strokeStyle = accent; ctx.fillStyle = accent; ctx.lineWidth = 2;
      ctx.globalAlpha = 0.55; ctx.setLineDash([5, 4]);
      for (const s of this.preview) {
        const a = this.screenOf(s.from.i), b = this.screenOf(s.to.i);
        if (a && b) arrow(ctx, a[0], a[1], b[0], b[1], Math.max(4, sz * 0.3));
      }
      ctx.restore();
    }

    // chain arrows
    ctx.strokeStyle = accent; ctx.fillStyle = accent; ctx.lineWidth = 2;
    for (let k = 0; k < Math.min(this.chainShown, this.chainSteps.length); k++) {
      const s = this.chainSteps[k];
      const a = this.screenOf(s.from.i), b = this.screenOf(s.to.i);
      if (!a || !b) continue;
      arrow(ctx, a[0], a[1], b[0], b[1], s.mode === 'IT' ? 0 : Math.max(5, sz * 0.6));
    }

    // selection + hover rings
    for (const [i, colr, r] of [[this.hovered, muted, 1.0], [this.selected, accent, 1.6]] as [number, string, number][]) {
      if (i < 0 || Number.isNaN(this.sx[i])) continue;
      ctx.strokeStyle = colr; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(this.sx[i], this.sy[i], Math.max(6, sz * r), 0, 2 * Math.PI); ctx.stroke();
    }
    ctx.restore();
    ctx.strokeStyle = grid; ctx.lineWidth = 1; ctx.strokeRect(M.l + 0.5, M.t + 0.5, pw, ph);
  }
}

function fmtTick(v: number): string {
  if (Math.abs(v) >= 1e4 || (Math.abs(v) < 1e-3 && v !== 0)) return v.toExponential(1);
  return String(+v.toPrecision(6));
}

function arrow(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, inset: number) {
  const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy);
  if (L < 1) return;
  const ux = dx / L, uy = dy / L;
  const ex = x1 - ux * inset, ey = y1 - uy * inset;
  ctx.beginPath(); ctx.moveTo(x0 + ux * inset * 0.5, y0 + uy * inset * 0.5); ctx.lineTo(ex, ey); ctx.stroke();
  const hs = 7;
  ctx.setLineDash([]);
  ctx.beginPath(); ctx.moveTo(ex, ey);
  ctx.lineTo(ex - ux * hs - uy * hs * 0.5, ey - uy * hs + ux * hs * 0.5);
  ctx.lineTo(ex - ux * hs + uy * hs * 0.5, ey - uy * hs - ux * hs * 0.5);
  ctx.closePath(); ctx.fill();
}
