// Canvas 2D drawing. No physics here: every value drawn is passed in, computed elsewhere.
// Axis and canvas helpers adapted from builds/uv-catastrophe/src/plot.ts.

import { HOME_ERR } from './reversal';

export interface Theme {
  bg: string;
  fg: string;
  muted: string;
  grid: string;
  accent: string;
  disk: string;
  warm: string;
  hot: string;
  font: string;
}

export function readTheme(): Theme {
  const s = getComputedStyle(document.documentElement);
  const v = (name: string) => s.getPropertyValue(name).trim();
  return {
    bg: v('--panel'),
    fg: v('--fg'),
    muted: v('--muted'),
    grid: v('--grid'),
    accent: v('--accent'),
    disk: v('--disk'),
    warm: v('--warm'),
    hot: v('--hot'),
    font: v('--font-ui') || 'system-ui, sans-serif',
  };
}

/** Size the backing store to the CSS box at the device pixel ratio; returns a context in CSS pixels. */
export function fitCanvas(canvas: HTMLCanvasElement): { ctx: CanvasRenderingContext2D; w: number; h: number } {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const bw = Math.max(1, Math.round(w * dpr));
  const bh = Math.max(1, Math.round(h * dpr));
  if (canvas.width !== bw || canvas.height !== bh) {
    canvas.width = bw;
    canvas.height = bh;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

/** Round tick positions covering [min, max], steps of 1, 2 or 5 × 10^k. */
export function niceTicks(min: number, max: number, count = 5): number[] {
  const span = max - min;
  if (!(span > 0)) return [min];
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const r = raw / mag;
  const step = (r < 1.5 ? 1 : r < 3.5 ? 2 : r < 7.5 ? 5 : 10) * mag;
  const out: number[] = [];
  for (let t = Math.ceil(min / step - 1e-9) * step; t <= max + step * 1e-9; t += step) {
    out.push(Math.abs(t) < step * 1e-9 ? 0 : t);
  }
  return out;
}

const SUP: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '-': '⁻',
};
export const superscript = (n: number) => String(n).split('').map((c) => SUP[c] ?? c).join('');

/** "8.38 × 10⁻¹⁶" */
export function sci(v: number, digits = 2): string {
  if (v === 0) return '0';
  if (!Number.isFinite(v)) return '–';
  const e = Math.floor(Math.log10(Math.abs(v)));
  const m = v / 10 ** e;
  if (e >= -2 && e <= 2) return v.toFixed(Math.max(0, digits - e));
  return `${m.toFixed(digits)} × 10${superscript(e)}`;
}

function tickLabel(t: number): string {
  if (t === 0) return '0';
  return String(Number(t.toPrecision(6))).replace('-', '−');
}

interface Frame {
  left: number;
  right: number;
  top: number;
  bottom: number;
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
}
const X = (f: Frame, v: number) => f.left + ((v - f.xMin) / (f.xMax - f.xMin)) * (f.right - f.left);
const Y = (f: Frame, v: number) => f.bottom - ((v - f.yMin) / (f.yMax - f.yMin)) * (f.bottom - f.top);

const MARGIN = { left: 50, right: 14, top: 30, bottom: 40 };

function makeFrame(w: number, h: number, xMin: number, xMax: number, yMin: number, yMax: number): Frame {
  return { left: MARGIN.left, right: w - MARGIN.right, top: MARGIN.top, bottom: h - MARGIN.bottom, xMin, xMax, yMin, yMax };
}

function clear(ctx: CanvasRenderingContext2D, w: number, h: number, th: Theme) {
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = th.bg;
  ctx.fillRect(0, 0, w, h);
}

function drawAxes(ctx: CanvasRenderingContext2D, f: Frame, th: Theme, xTitle: string, yTitle: string, xCount = 8, yCount = 5) {
  ctx.font = `12px ${th.font}`;
  ctx.lineWidth = 1;
  const xt = niceTicks(f.xMin, f.xMax, xCount);
  const yt = niceTicks(f.yMin, f.yMax, yCount);
  ctx.strokeStyle = th.grid;
  ctx.beginPath();
  for (const t of xt) {
    const x = Math.round(X(f, t)) + 0.5;
    ctx.moveTo(x, f.top);
    ctx.lineTo(x, f.bottom);
  }
  for (const t of yt) {
    const y = Math.round(Y(f, t)) + 0.5;
    ctx.moveTo(f.left, y);
    ctx.lineTo(f.right, y);
  }
  ctx.stroke();

  ctx.strokeStyle = th.muted;
  ctx.beginPath();
  ctx.moveTo(f.left + 0.5, f.top);
  ctx.lineTo(f.left + 0.5, f.bottom + 0.5);
  ctx.lineTo(f.right, f.bottom + 0.5);
  ctx.stroke();

  ctx.fillStyle = th.muted;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (const t of xt) ctx.fillText(tickLabel(t), X(f, t), f.bottom + 5);
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (const t of yt) ctx.fillText(tickLabel(t), f.left - 6, Y(f, t));

  ctx.fillStyle = th.fg;
  ctx.font = `500 12px ${th.font}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText(xTitle, (f.left + f.right) / 2, f.bottom + 36);
  ctx.save();
  ctx.translate(13, (f.top + f.bottom) / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textBaseline = 'middle';
  ctx.fillText(yTitle, 0, 0);
  ctx.restore();
}

function withClip(ctx: CanvasRenderingContext2D, f: Frame, draw: () => void) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(f.left, f.top - 1, f.right - f.left, f.bottom - f.top + 2);
  ctx.clip();
  draw();
  ctx.restore();
}

/** Polyline through (x0 + k dx, ys[k]) for k < n; non-finite values break the line. */
function series(ctx: CanvasRenderingContext2D, f: Frame, x: (k: number) => number, y: (k: number) => number, n: number) {
  ctx.beginPath();
  let pen = false;
  for (let k = 0; k < n; k++) {
    const v = y(k);
    if (!Number.isFinite(v)) {
      pen = false;
      continue;
    }
    const px = X(f, x(k));
    const py = Y(f, v);
    if (pen) ctx.lineTo(px, py);
    else ctx.moveTo(px, py);
    pen = true;
  }
  ctx.stroke();
}

/** Dashed horizontal reference line; its label is drawn later with refLabel, on top of the data. */
function hRef(ctx: CanvasRenderingContext2D, f: Frame, y: number, color: string) {
  const py = Math.round(Y(f, y)) + 0.5;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(f.left, py);
  ctx.lineTo(f.right, py);
  ctx.stroke();
  ctx.setLineDash([]);
}

/** Text with a halo in the panel colour, so it stays legible where a series crosses it. */
function haloText(ctx: CanvasRenderingContext2D, th: Theme, text: string, x: number, y: number, color: string) {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 4;
  ctx.strokeStyle = th.bg;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  ctx.restore();
}

/** Label for a reference line at value y, at the left or right end, just above the line. */
function refLabel(ctx: CanvasRenderingContext2D, f: Frame, th: Theme, y: number, label: string, side: 'left' | 'right') {
  ctx.font = `12px ${th.font}`;
  ctx.textAlign = side;
  ctx.textBaseline = 'bottom';
  const x = side === 'left' ? f.left + 6 : f.right - 6;
  haloText(ctx, th, label, x, Math.round(Y(f, y)) - 3, th.muted);
}

function legend(ctx: CanvasRenderingContext2D, f: Frame, th: Theme, items: { label: string; color: string; width: number; alpha?: number }[]) {
  ctx.font = `12px ${th.font}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  let x = f.left;
  const y = 14;
  for (const it of items) {
    ctx.save();
    ctx.globalAlpha = it.alpha ?? 1;
    ctx.strokeStyle = it.color;
    ctx.lineWidth = it.width;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 16, y);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = th.fg;
    ctx.fillText(it.label, x + 20, y);
    x += 30 + ctx.measureText(it.label).width;
  }
}

function centreNote(ctx: CanvasRenderingContext2D, f: Frame, th: Theme, text: string) {
  ctx.fillStyle = th.muted;
  ctx.font = `13px ${th.font}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, (f.left + f.right) / 2, (f.top + f.bottom) / 2);
}

// ---------------------------------------------------------------- error palette

export const LOG_E_MIN = -14;
/** Top of the graded part of the ramp: the home cutoff. Errors at or above it get one colour, --hot. */
export const LOG_E_HOME = Math.log10(HOME_ERR);
const STEPS = 64;

function parseColor(c: string): [number, number, number] {
  const m = c.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return [128, 128, 128];
  const h = m[1].length === 3 ? m[1].replace(/./g, (d) => d + d) : m[1];
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/**
 * STEPS - 1 graded colours from --disk (log10 e = -14) to --warm (e just under the home cutoff),
 * then one last entry, --hot, for every disk that is not home (e >= HOME_ERR, as homeCount counts it).
 */
export function buildPalette(th: Theme): string[] {
  const a = parseColor(th.disk);
  const b = parseColor(th.warm);
  const out: string[] = [];
  for (let i = 0; i < STEPS - 1; i++) {
    const u = i / (STEPS - 2);
    const c = a.map((v, k) => Math.round(v + u * (b[k] - v)));
    out.push(`rgb(${c[0]}, ${c[1]}, ${c[2]})`);
  }
  out.push(th.hot);
  return out;
}

function paletteIndex(e: number): number {
  if (e >= HOME_ERR) return STEPS - 1;
  if (!(e > 0)) return 0;
  const u = (Math.log10(e) - LOG_E_MIN) / (LOG_E_HOME - LOG_E_MIN);
  return Math.max(0, Math.min(STEPS - 2, Math.round(u * (STEPS - 2))));
}

// ---------------------------------------------------------------- box

export interface BoxView {
  L: number;
  px: Float64Array;
  py: Float64Array;
  /** Per-disk return error, or null on the forward path (one neutral colour). */
  e: Float64Array | null;
}

export function drawBox(canvas: HTMLCanvasElement, v: BoxView, th: Theme, palette: string[]) {
  const { ctx, w, h } = fitCanvas(canvas);
  clear(ctx, w, h, th);
  const s = w / v.L;
  const r = 0.5 * s;
  const N = v.px.length;
  const disk = (i: number) => {
    const x = v.px[i] * s;
    const y = h - v.py[i] * s;
    ctx.moveTo(x + r, y);
    ctx.arc(x, y, r, 0, 2 * Math.PI);
  };
  if (!v.e) {
    ctx.fillStyle = th.disk;
    ctx.beginPath();
    for (let i = 0; i < N; i++) disk(i);
    ctx.fill();
    return;
  }
  const buckets: number[][] = Array.from({ length: palette.length }, () => []);
  for (let i = 0; i < N; i++) buckets[paletteIndex(v.e[i])].push(i);
  // Coolest first, so the disks that went astray sit on top.
  for (let b = 0; b < buckets.length; b++) {
    if (buckets[b].length === 0) continue;
    ctx.fillStyle = palette[b];
    ctx.beginPath();
    for (const i of buckets[b]) disk(i);
    ctx.fill();
  }
}

// ---------------------------------------------------------------- entropy

export interface EntropyView {
  dt: number;
  /** S at forward grid points k = 0 .. nFwd - 1. */
  sFwd: ArrayLike<number>;
  nFwd: number;
  /** Reversal time, or null before Reverse. */
  tr: number | null;
  /** S at return grid points s = k dt, k = 0 .. nRet - 1. */
  sRet: ArrayLike<number>;
  nRet: number;
  sIdeal: number;
  ln4: number;
  xMax: number;
  yMin: number;
  yMax: number;
}

export function drawEntropy(canvas: HTMLCanvasElement, v: EntropyView, th: Theme) {
  const { ctx, w, h } = fitCanvas(canvas);
  clear(ctx, w, h, th);
  const f = makeFrame(w, h, 0, v.xMax, v.yMin, v.yMax);
  drawAxes(ctx, f, th, 'elapsed time t (σ / v₀)', 'coarse-grained entropy S');

  withClip(ctx, f, () => {
    hRef(ctx, f, v.sIdeal, th.muted);
    hRef(ctx, f, v.ln4, th.muted);

    if (v.tr !== null) {
      const tr = v.tr;
      const kr = Math.round(tr / v.dt);
      // Mirror image of the forward curve: a perfect reversal runs along it.
      ctx.save();
      ctx.globalAlpha = 0.28;
      ctx.strokeStyle = th.accent;
      ctx.lineWidth = 6;
      ctx.lineJoin = 'round';
      series(ctx, f, (k) => tr + k * v.dt, (k) => v.sFwd[kr - k], Math.min(kr + 1, v.nFwd));
      ctx.restore();

      const xr = Math.round(X(f, tr)) + 0.5;
      ctx.strokeStyle = th.fg;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(xr, f.top);
      ctx.lineTo(xr, f.bottom);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.lineWidth = 1.75;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = th.accent;
    series(ctx, f, (k) => k * v.dt, (k) => v.sFwd[k], v.nFwd);
    if (v.tr !== null) {
      const tr = v.tr;
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = th.hot;
      series(ctx, f, (k) => tr + k * v.dt, (k) => v.sRet[k], v.nRet);
    }
  });

  // Labels last, with a halo, so no curve hides them.
  refLabel(ctx, f, th, v.sIdeal, `ideal-gas S = ${v.sIdeal.toFixed(3)}`, 'left');
  refLabel(ctx, f, th, v.ln4, `ln 4 = ${v.ln4.toFixed(3)}`, 'right');
  if (v.tr !== null) {
    ctx.font = `12px ${th.font}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    haloText(ctx, th, `Reverse at tᵣ = ${v.tr.toFixed(2)}`, X(f, v.tr) + 5, f.bottom - 5, th.fg);
  }

  const items: { label: string; color: string; width: number; alpha?: number }[] = [
    { label: 'forward', color: th.accent, width: 1.75 },
  ];
  if (v.tr !== null) {
    items.push({ label: 'after Reverse', color: th.hot, width: 2.5 });
    items.push({ label: 'mirror of forward', color: th.accent, width: 6, alpha: 0.28 });
  }
  legend(ctx, f, th, items);
}

// ---------------------------------------------------------------- reversal error

export interface DeltaView {
  active: boolean;
  dt: number;
  /** log10 Delta at s = k dt, k < n (-Infinity where Delta = 0). */
  logD: ArrayLike<number>;
  n: number;
  sMax: number;
  thresholdLog: number;
  /** Live fit log10 Delta = intercept + slope s over [s0, s1], or null. */
  fit: { slope: number; intercept: number; s0: number; s1: number } | null;
}

export const LOG_D_MIN = -15;
export const LOG_D_MAX = 2;

export function drawDelta(canvas: HTMLCanvasElement, v: DeltaView, th: Theme) {
  const { ctx, w, h } = fitCanvas(canvas);
  clear(ctx, w, h, th);
  const f = makeFrame(w, h, 0, v.active ? Math.max(v.sMax, 1) : 10, LOG_D_MIN, LOG_D_MAX);
  drawAxes(ctx, f, th, 'return time s (σ / v₀)', 'log₁₀ Δ  (Δ in σ)', 8, 6);

  withClip(ctx, f, () => {
    hRef(ctx, f, v.thresholdLog, th.muted);
    if (!v.active) return;
    if (v.fit) {
      const { slope, intercept, s0, s1 } = v.fit;
      ctx.strokeStyle = th.fg;
      ctx.lineWidth = 1.25;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(X(f, s0), Y(f, intercept + slope * s0));
      ctx.lineTo(X(f, s1), Y(f, intercept + slope * s1));
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.strokeStyle = th.hot;
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    series(ctx, f, (k) => k * v.dt, (k) => v.logD[k], v.n);
  });
  refLabel(ctx, f, th, v.thresholdLog, `horizon: Δ = ${Number((10 ** v.thresholdLog).toPrecision(2))}σ`, 'left');

  if (!v.active) centreNote(ctx, f, th, 'Press Reverse to start this plot');
  legend(ctx, f, th, [
    { label: 'Δ(s) against forward at tᵣ − s', color: th.hot, width: 2.5 },
    ...(v.fit ? [{ label: 'live fit', color: th.fg, width: 1.25 }] : []),
  ]);
}
