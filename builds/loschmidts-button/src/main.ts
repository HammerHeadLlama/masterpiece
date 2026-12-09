import '@fontsource-variable/source-serif-4';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import { buildPalette, drawBox, drawDelta, drawEntropy, readTheme, sci, superscript } from './draw';
import type { Gas } from './gas';
import measured from './measured.json';
import { cellEntropy, kurtosisRatio, sIdeal } from './observables';
import { ForwardTape, homeCount, linearFit, nudgeDirections, quantise } from './reversal';
import { blob, L_BOX, N_DISKS } from './setup';

// Spec parameters for the run and the controls (SPEC.md, UI section). Not readouts.
const DT_SNAP = 0.25;
const T_MAX = 400;
const NUDGES = [0, 1e-12, 1e-9, 1e-6, 1e-3];
const SPEED_MIN = 2;
const SPEED_MAX = 40;
const SPEED_DEFAULT = 8;
const FIT_LO = 1e-9;
const FIT_HI = 1e-2;
const HORIZON = 0.1;
const M_CELLS = 64;

const W = L_BOX - 1;
const S_IDEAL = sIdeal(N_DISKS, M_CELLS);
const LN4 = Math.log(4);

interface Fit {
  slopeS: number;
  interceptS: number;
  s0: number;
  s1: number;
  digitsPerCollision: number;
}

/** One run of the demo: the blob forward, then (optionally) the reversal and the return. */
class Run {
  readonly seed: number;
  readonly gas: Gas;
  readonly E0: number;
  readonly tape: ForwardTape;
  /** S at each forward tape frame. */
  readonly sFwd: number[] = [];
  target = 0;
  reversed = false;
  tr = 0;
  kr = 0;
  eps = 0;
  private cpdAtReversal = 0;
  // Return samples at s = k * DT_SNAP.
  readonly delta: number[] = [];
  readonly logD: number[] = [];
  readonly sRet: number[] = [];
  readonly cRet: number[] = [];
  /** Per-disk return error at the latest return sample. */
  readonly e: Float64Array;
  private readonly sx: Float64Array;
  private readonly sy: Float64Array;

  constructor(seed: number) {
    this.seed = seed;
    this.gas = blob(seed);
    this.E0 = this.gas.energy();
    this.tape = new ForwardTape(this.gas.N, DT_SNAP);
    this.e = new Float64Array(this.gas.N);
    this.sx = new Float64Array(this.gas.N);
    this.sy = new Float64Array(this.gas.N);
    this.advanceTo(0);
  }

  get end(): number {
    return this.reversed ? 2 * this.tr : T_MAX;
  }

  get done(): boolean {
    return this.target >= this.end;
  }

  /** Move the displayed time to t. Recording happens on the grid; the state only mutates at events. */
  advanceTo(t: number): void {
    const tt = Math.min(t, this.end);
    if (this.reversed) this.recordReturn(tt);
    else this.recordForward(tt);
    this.gas.runUntil(tt);
    this.target = tt;
  }

  private recordForward(t: number): void {
    const before = this.tape.length;
    this.tape.recordUpTo(this.gas, t);
    for (let k = before; k < this.tape.length; k++) {
      this.sFwd.push(cellEntropy(this.tape.frameX(k), this.tape.frameY(k), this.gas.lo, W));
    }
  }

  private recordReturn(t: number): void {
    for (;;) {
      const k = this.delta.length;
      if (k > this.kr) return;
      const tk = this.tr + k * DT_SNAP;
      if (tk > t) return;
      this.gas.runUntil(tk);
      this.gas.positionsAt(tk, this.sx, this.sy);
      const d = this.tape.compare(this.kr - k, this.sx, this.sy, this.e);
      this.delta.push(d);
      this.logD.push(d > 0 ? Math.log10(d) : -Infinity);
      this.sRet.push(cellEntropy(this.sx, this.sy, this.gas.lo, W));
      this.cRet.push(this.gas.collisionsPerDisk() - this.cpdAtReversal);
    }
  }

  /** Reverse at the next snapshot-grid point at or after the displayed time, with nudge eps. */
  reverse(eps: number): void {
    if (this.reversed) return;
    // Round up, never down: the state may already sit at an event after the displayed time's grid point.
    const tr = Math.ceil(this.target / DT_SNAP) * DT_SNAP;
    this.recordForward(tr);
    const { ux, uy } = nudgeDirections(this.seed, this.gas.N);
    this.gas.reverseAt(tr, eps, ux, uy);
    this.reversed = true;
    this.tr = tr;
    this.kr = Math.round(tr / DT_SNAP);
    this.eps = eps;
    this.target = tr;
    this.cpdAtReversal = this.gas.collisionsPerDisk();
    this.recordReturn(tr);
  }

  /** Live straight-line fit of log10 Delta over FIT_LO < Delta < FIT_HI. */
  fit(): Fit | null {
    const s: number[] = [];
    const c: number[] = [];
    const y: number[] = [];
    for (let k = 0; k < this.delta.length; k++) {
      const d = this.delta[k];
      if (d > FIT_LO && d < FIT_HI) {
        s.push(k * DT_SNAP);
        c.push(this.cRet[k]);
        y.push(this.logD[k]);
      }
    }
    if (y.length < 3) return null;
    const fs = linearFit(s, y);
    const fc = linearFit(c, y);
    if (!Number.isFinite(fs.slope) || !Number.isFinite(fc.slope)) return null;
    return { slopeS: fs.slope, interceptS: fs.intercept, s0: s[0], s1: s[s.length - 1], digitsPerCollision: fc.slope };
  }

  /** Disks home at the end of the return, or null before then. */
  home(): number | null {
    return this.reversed && this.delta.length === this.kr + 1 ? homeCount(this.e) : null;
  }
}

// ---------------------------------------------------------------- DOM

const $ = <T extends HTMLElement>(id: string) => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`missing #${id}`);
  return el as T;
};

const boxCanvas = $<HTMLCanvasElement>('box');
const entropyCanvas = $<HTMLCanvasElement>('entropy');
const deltaCanvas = $<HTMLCanvasElement>('delta');
const reverseBtn = $<HTMLButtonElement>('reverse');
const pauseBtn = $<HTMLButtonElement>('pause');
const resetBtn = $<HTMLButtonElement>('reset');
const nudgeSel = $<HTMLSelectElement>('nudge');
const speedInput = $<HTMLInputElement>('speed');
const seedInput = $<HTMLInputElement>('seed');

function nudgeLabel(eps: number): string {
  return eps === 0 ? 'none (roundoff only)' : `10${superscript(Math.round(Math.log10(eps)))} σ`;
}
for (const eps of NUDGES) {
  const o = document.createElement('option');
  o.value = String(eps);
  o.textContent = nudgeLabel(eps);
  nudgeSel.append(o);
}
Object.assign(speedInput, { min: String(SPEED_MIN), max: String(SPEED_MAX), step: '1', value: String(SPEED_DEFAULT) });

// URL parameters: ?seed=&tr=&kick=&t=
const params = new URLSearchParams(window.location.search);
const num = (name: string): number | null => {
  const raw = params.get(name);
  if (raw === null || raw.trim() === '') return null;
  const v = Number(raw);
  return Number.isFinite(v) ? v : null;
};
const seed0 = Math.max(0, Math.round(num('seed') ?? 1)) >>> 0;
const kick0 = NUDGES.find((e) => e === num('kick')) ?? 0;
const trParam = num('tr');
const tParam = num('t');
seedInput.value = String(seed0);
nudgeSel.value = String(kick0);

$('caption').textContent =
  `${N_DISKS} hard disks, released from a ${Math.round(Math.sqrt(N_DISKS))} × ${Math.round(Math.sqrt(N_DISKS))} lattice in a box of side ${L_BOX}σ. ` +
  `Exact event-driven dynamics in float64: the only error is the last bit of each number. Reverse flips every velocity.`;
$('gate10').textContent =
  `Measured over ${measured.seeds} seeds: ${(1 / measured.backwardCollisionsPerDecade).toFixed(2)} digits per collision per disk ` +
  `(${measured.backwardTimePerDecade.toFixed(2)} σ/v₀ of un-running per decade of precision)`;

let run = new Run(seed0);
let paused = false;
let autoTr: number | null = null;
let dirty = true;

function setPaused(p: boolean) {
  paused = p;
  pauseBtn.textContent = paused ? 'Play' : 'Pause';
  dirty = true;
}

function doReverse() {
  if (run.reversed) return;
  run.reverse(Number(nudgeSel.value));
  setPaused(false);
}

function reset(seed: number) {
  run = new Run(seed);
  autoTr = null;
  setPaused(false);
}

if (tParam !== null) {
  // Deterministic still: the state at elapsed time t, computed from scratch.
  const t = Math.max(0, tParam);
  if (trParam !== null && t > trParam) {
    const trq = quantise(Math.max(0, Math.min(T_MAX, trParam)), DT_SNAP);
    run.advanceTo(trq);
    run.reverse(kick0);
  }
  run.advanceTo(t);
  setPaused(true);
} else if (trParam !== null) {
  autoTr = quantise(Math.max(0, Math.min(T_MAX, trParam)), DT_SNAP);
}
// With reduced motion, open on a still frame; Play (or Space) starts it.
if (tParam === null && window.matchMedia('(prefers-reduced-motion: reduce)').matches) setPaused(true);

/** Run a user action and repaint at once, without waiting for the next animation frame. */
const act = (f: () => void) => () => {
  f();
  render();
  dirty = false;
};
reverseBtn.addEventListener('click', act(doReverse));
pauseBtn.addEventListener('click', act(() => setPaused(!paused)));
resetBtn.addEventListener('click', act(() => reset(run.seed)));
seedInput.addEventListener(
  'change',
  act(() => {
    const s = Math.max(0, Math.round(Number(seedInput.value)));
    if (!Number.isFinite(s)) return;
    seedInput.value = String(s);
    reset(s >>> 0);
  }),
);
speedInput.addEventListener('input', () => (dirty = true));
window.addEventListener('keydown', (ev) => {
  const tag = (ev.target as HTMLElement | null)?.tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || ev.metaKey || ev.ctrlKey || ev.altKey) return;
  if (ev.key === ' ') {
    ev.preventDefault();
    if (!run.done) setPaused(!paused);
  } else if (ev.key === 'r' || ev.key === 'R') doReverse();
});

const markDirty = () => (dirty = true);
for (const c of [boxCanvas, entropyCanvas, deltaCanvas]) new ResizeObserver(markDirty).observe(c);
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', markDirty);
// Canvas text uses the web fonts; repaint once they have loaded.
document.fonts.ready.then(markDirty);

// ---------------------------------------------------------------- render

const dx = new Float64Array(N_DISKS);
const dy = new Float64Array(N_DISKS);

function setText(id: string, text: string) {
  const el = $(id);
  if (el.textContent !== text) el.textContent = text;
}

function render() {
  const g = run.gas;
  const th = readTheme();
  g.positionsAt(run.target, dx, dy);
  drawBox(boxCanvas, { L: g.L, px: dx, py: dy, e: run.reversed ? run.e : null }, th, buildPalette(th));

  const xMax = run.reversed ? Math.max(2 * run.tr, 1) : Math.max(40, Math.ceil(run.target / 20) * 20);
  drawEntropy(
    entropyCanvas,
    {
      dt: DT_SNAP,
      sFwd: run.sFwd,
      nFwd: run.sFwd.length,
      tr: run.reversed ? run.tr : null,
      sRet: run.sRet,
      nRet: run.sRet.length,
      sIdeal: S_IDEAL,
      ln4: LN4,
      xMax,
      yMin: 1,
      yMax: 4.5,
    },
    th,
  );

  const fit = run.reversed ? run.fit() : null;
  drawDelta(
    deltaCanvas,
    {
      active: run.reversed,
      dt: DT_SNAP,
      logD: run.logD,
      n: run.logD.length,
      sMax: run.tr,
      thresholdLog: Math.log10(HORIZON),
      fit: fit ? { slope: fit.slopeS, intercept: fit.interceptS, s0: fit.s0, s1: fit.s1 } : null,
    },
    th,
  );

  // Readouts, all from the simulation.
  const s = run.target - run.tr;
  setText('r-t', run.target.toFixed(2));
  setText('r-tr', run.reversed ? run.tr.toFixed(2) : '–');
  setText('r-sret', run.reversed ? s.toFixed(2) : '–');
  setText('r-c', g.collisionsPerDisk().toFixed(1));
  setText('r-e', sci(Math.abs(g.energy() / run.E0 - 1), 1));
  setText('r-s', cellEntropy(dx, dy, g.lo, W).toFixed(4));
  setText('r-k', kurtosisRatio(g.vx, g.vy).toFixed(4));
  const d = run.delta.length ? run.delta[run.delta.length - 1] : NaN;
  setText('r-d', run.reversed ? `${sci(d, 2)} σ` : '–');
  setText('r-fit', fit ? fit.digitsPerCollision.toFixed(2) : '–');
  const home = run.home();
  setText('r-home', home === null ? '–' : `${home} of ${N_DISKS} disks home`);
  $('r-home').classList.toggle('big', home !== null);

  let status: string;
  if (!run.reversed) {
    status = run.done ? `Paused at t = ${T_MAX}. Press Reverse.` : autoTr !== null ? `Running forward; Reverse at t = ${autoTr}.` : 'Running forward. Press Reverse at any time.';
  } else {
    const nudge = run.eps === 0 ? 'no nudge' : `nudge ${nudgeLabel(run.eps)}`;
    status = run.done ? `Back at s = tᵣ = ${run.tr.toFixed(2)} (${nudge}).` : `Un-running from tᵣ = ${run.tr.toFixed(2)} (${nudge}).`;
  }
  if (paused && !run.done) status += ' Paused.';
  setText('status', status);

  reverseBtn.disabled = run.reversed;
  nudgeSel.disabled = run.reversed;
  pauseBtn.disabled = run.done;
  setText('speed-out', `${speedInput.value} σ/v₀ per second`);
  setText('reverse', run.reversed ? `Reversed at tᵣ = ${run.tr.toFixed(2)}` : 'Reverse');
}

function frame() {
  if (!paused && !run.done) {
    const inc = Number(speedInput.value) / 60; // fixed step per frame, never wall-clock time
    if (!run.reversed && autoTr !== null && run.target + inc >= autoTr) {
      run.advanceTo(autoTr);
      doReverse();
    } else run.advanceTo(run.target + inc);
    if (run.done) setPaused(true);
    dirty = true;
  }
  if (dirty) {
    render();
    dirty = false;
  }
  requestAnimationFrame(frame);
}

// First paint synchronously, so a ?t= still is complete even before (or without) an animation frame.
render();
dirty = false;
requestAnimationFrame(frame);
