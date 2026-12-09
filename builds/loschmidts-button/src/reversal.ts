// Recorder and analysis for the reversal: forward tape, return errors, horizon,
// home count, collision-partner sequences, straight-line fits.
import { Gas, SIGMA } from './gas';
import { mulberry32, unitVector } from './prng';

/** Unit nudge directions from a stream separate from the initial-condition stream. */
export function nudgeDirections(seed: number, N: number): { ux: Float64Array; uy: Float64Array } {
  const rng = mulberry32((seed ^ 0x9e3779b9) >>> 0);
  const ux = new Float64Array(N);
  const uy = new Float64Array(N);
  for (let i = 0; i < N; i++) [ux[i], uy[i]] = unitVector(rng);
  return { ux, uy };
}

/** Snap t to the grid k * dt (nearest point). */
export function quantise(t: number, dt: number): number {
  return Math.round(t / dt) * dt;
}

/** Forward positions on the grid t_k = k * dt, each a pure positionsAt read. */
export class ForwardTape {
  readonly N: number;
  readonly dt: number;
  private readonly frames: Float64Array[] = [];

  constructor(N: number, dt: number) {
    this.N = N;
    this.dt = dt;
  }

  /** Number of recorded frames; the last one is at (length - 1) * dt. */
  get length(): number {
    return this.frames.length;
  }

  /**
   * Record every grid point up to time t, in order, running the gas to each one first.
   * Running in pieces does not change the trajectory: state only mutates at events.
   */
  recordUpTo(gas: Gas, t: number): void {
    for (;;) {
      const k = this.frames.length;
      const tk = k * this.dt;
      if (tk > t) return;
      gas.runUntil(tk);
      const f = new Float64Array(2 * this.N);
      gas.positionsAt(tk, f.subarray(0, this.N), f.subarray(this.N));
      this.frames.push(f);
    }
  }

  frameX(k: number): Float64Array {
    return this.frames[k].subarray(0, this.N);
  }

  frameY(k: number): Float64Array {
    return this.frames[k].subarray(this.N);
  }

  /**
   * Compare positions with frame k: fills e[i] = |r_i - r_i^tape(k)| (if given)
   * and returns Delta = sqrt(mean e_i^2), in units of sigma.
   */
  compare(k: number, px: ArrayLike<number>, py: ArrayLike<number>, e?: Float64Array): number {
    const f = this.frames[k];
    if (!f) throw new Error(`ForwardTape: no frame ${k}`);
    const N = this.N;
    let s = 0;
    for (let i = 0; i < N; i++) {
      const dx = px[i] - f[i];
      const dy = py[i] - f[N + i];
      const d2 = dx * dx + dy * dy;
      s += d2;
      if (e) e[i] = Math.sqrt(d2);
    }
    return Math.sqrt(s / N);
  }
}

/**
 * First time Delta exceeds the threshold, log-linearly interpolated between the
 * samples on either side. NaN if it never does.
 */
export function horizon(s: ArrayLike<number>, delta: ArrayLike<number>, threshold = 0.1): number {
  for (let k = 0; k < s.length; k++) {
    if (delta[k] <= threshold) continue;
    if (k === 0) return s[0];
    const d0 = delta[k - 1];
    if (!(d0 > 0)) return s[k]; // Delta exactly 0 before the crossing: no log to interpolate
    const a = Math.log(d0);
    const b = Math.log(delta[k]);
    return s[k - 1] + ((Math.log(threshold) - a) / (b - a)) * (s[k] - s[k - 1]);
  }
  return NaN;
}

/** A disk is home when its return error is below this (sigma/2). */
export const HOME_ERR = SIGMA / 2;

/** Disks whose return error is below sigma/2. */
export function homeCount(e: ArrayLike<number>): number {
  let n = 0;
  for (let i = 0; i < e.length; i++) if (e[i] < HOME_ERR) n++;
  return n;
}

/** Per-disk collision partners in order (-1 for a wall), forward and return. */
export class PartnerLog {
  readonly forward: number[][];
  readonly back: number[][];
  private current: number[][];

  constructor(gas: Gas) {
    this.forward = Array.from({ length: gas.N }, () => []);
    this.back = Array.from({ length: gas.N }, () => []);
    this.current = this.forward;
    gas.onEvent = (_t, i, j) => {
      this.current[i].push(j);
      if (j >= 0) this.current[j].push(i);
    };
  }

  /** Call right after the reversal. */
  startReturn(): void {
    this.current = this.back;
  }

  /** Disks whose return sequence is their forward sequence read backwards. */
  exactReversals(): number {
    let n = 0;
    for (let i = 0; i < this.forward.length; i++) {
      const f = this.forward[i];
      const b = this.back[i];
      if (f.length !== b.length) continue;
      let ok = true;
      for (let k = 0; k < f.length; k++) {
        if (b[k] !== f[f.length - 1 - k]) {
          ok = false;
          break;
        }
      }
      if (ok) n++;
    }
    return n;
  }
}

/** Ordinary least squares y = intercept + slope x, with R^2. */
export function linearFit(x: ArrayLike<number>, y: ArrayLike<number>): { slope: number; intercept: number; r2: number } {
  const n = x.length;
  let mx = 0;
  let my = 0;
  for (let i = 0; i < n; i++) {
    mx += x[i];
    my += y[i];
  }
  mx /= n;
  my /= n;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - mx;
    const dy = y[i] - my;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }
  const slope = sxy / sxx;
  return { slope, intercept: my - slope * mx, r2: (sxy * sxy) / (sxx * syy) };
}
