// Event-driven hard-disk gas in a hard-walled square box.
// Units: sigma = 1 (diameter), m = 1. No timestep: disks fly freely between
// exactly predicted events, so the only error is roundoff.
//
// Hard rule: state (x, y, vx, vy, t) mutates only at events and at a reversal.
// runUntil(t) stops at the last event <= t; every read goes through positionsAt.

export const SIGMA = 1;
const SIGMA2 = SIGMA * SIGMA;
const HALF = SIGMA / 2;

/** Called after each event: time, disk i, partner j (-1 for a wall). */
export type EventHook = (t: number, i: number, j: number) => void;

export class Gas {
  readonly N: number;
  readonly L: number;
  /** Centre bounds: [lo, hi] = [sigma/2, L - sigma/2]. */
  readonly lo: number;
  readonly hi: number;

  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly vx: Float64Array;
  readonly vy: Float64Array;
  /** Time of the stored state (the last event, or the reversal). */
  t: number;

  pairCollisions = 0;
  wallHits = 0;
  /** Sum of 2 m |v_n| over wall hits. */
  wallImpulse = 0;
  onEvent?: EventHook;

  // Predicted absolute collision time of each pair, +Infinity if none (symmetric).
  private readonly T: Float64Array;
  private readonly best: Float64Array;
  private readonly bestPartner: Int32Array;
  private readonly tw: Float64Array;
  private readonly twAxis: Int8Array;

  // Scratch for the next event.
  private nextTime = Infinity;
  private nextDisk = -1;
  private nextIsWall = false;

  constructor(L: number, x: ArrayLike<number>, y: ArrayLike<number>, vx: ArrayLike<number>, vy: ArrayLike<number>, t0 = 0) {
    const N = x.length;
    if (y.length !== N || vx.length !== N || vy.length !== N) throw new Error('Gas: array lengths differ');
    this.N = N;
    this.L = L;
    this.lo = HALF;
    this.hi = L - HALF;
    this.x = Float64Array.from(x);
    this.y = Float64Array.from(y);
    this.vx = Float64Array.from(vx);
    this.vy = Float64Array.from(vy);
    this.t = t0;
    this.T = new Float64Array(N * N).fill(Infinity);
    this.best = new Float64Array(N).fill(Infinity);
    this.bestPartner = new Int32Array(N).fill(-1);
    this.tw = new Float64Array(N).fill(Infinity);
    this.twAxis = new Int8Array(N).fill(-1);
    this.rebuild();
  }

  // ---------- prediction ----------

  /** Absolute time at which i and j touch, or +Infinity. */
  private pairTime(i: number, j: number): number {
    const dx = this.x[j] - this.x[i];
    const dy = this.y[j] - this.y[i];
    const dvx = this.vx[j] - this.vx[i];
    const dvy = this.vy[j] - this.vy[i];
    const b = dx * dvx + dy * dvy;
    if (b >= 0) return Infinity;
    const vv = dvx * dvx + dvy * dvy;
    const c = dx * dx + dy * dy - SIGMA2;
    const D = b * b - vv * c;
    if (D <= 0) return Infinity;
    // c / (-b + sqrt D): no cancellation when the disks are nearly touching.
    let tau = c / (-b + Math.sqrt(D));
    if (tau < 0) tau = 0; // touching or slightly overlapping, approaching: collide now
    return this.t + tau;
  }

  private wallPredict(i: number): void {
    let tx = Infinity;
    let ty = Infinity;
    const vxi = this.vx[i];
    const vyi = this.vy[i];
    if (vxi > 0) tx = (this.hi - this.x[i]) / vxi;
    else if (vxi < 0) tx = (this.lo - this.x[i]) / vxi;
    if (vyi > 0) ty = (this.hi - this.y[i]) / vyi;
    else if (vyi < 0) ty = (this.lo - this.y[i]) / vyi;
    if (tx < 0) tx = 0;
    if (ty < 0) ty = 0;
    if (tx <= ty) {
      this.tw[i] = tx === Infinity ? Infinity : this.t + tx;
      this.twAxis[i] = tx === Infinity ? -1 : 0;
    } else {
      this.tw[i] = this.t + ty;
      this.twAxis[i] = 1;
    }
  }

  private rescanRow(k: number): void {
    const N = this.N;
    const row = k * N;
    let bt = Infinity;
    let bp = -1;
    for (let j = 0; j < N; j++) {
      if (j === k) continue;
      const v = this.T[row + j];
      if (v < bt) {
        bt = v;
        bp = j;
      }
    }
    this.best[k] = bt;
    this.bestPartner[k] = bp;
  }

  private setPair(i: number, j: number, v: number): void {
    this.T[i * this.N + j] = v;
    this.T[j * this.N + i] = v;
  }

  /** Recompute every prediction from the current state. O(N^2). */
  private rebuild(): void {
    const N = this.N;
    for (let i = 0; i < N; i++) {
      this.T[i * N + i] = Infinity;
      for (let j = i + 1; j < N; j++) this.setPair(i, j, this.pairTime(i, j));
    }
    for (let i = 0; i < N; i++) {
      this.wallPredict(i);
      this.rescanRow(i);
    }
  }

  /** After disks a (and b, or -1) changed velocity: refresh their rows and patch the rest. */
  private update(a: number, b: number): void {
    const N = this.N;
    for (let j = 0; j < N; j++) if (j !== a) this.setPair(a, j, this.pairTime(a, j));
    if (b >= 0) for (let j = 0; j < N; j++) if (j !== b && j !== a) this.setPair(b, j, this.pairTime(b, j));
    this.wallPredict(a);
    this.rescanRow(a);
    if (b >= 0) {
      this.wallPredict(b);
      this.rescanRow(b);
    }
    for (let k = 0; k < N; k++) {
      if (k === a || k === b) continue;
      const p = this.bestPartner[k];
      if (p === a || (b >= 0 && p === b)) {
        this.rescanRow(k);
        continue;
      }
      const va = this.T[k * N + a];
      if (va < this.best[k]) {
        this.best[k] = va;
        this.bestPartner[k] = a;
      }
      if (b >= 0) {
        const vb = this.T[k * N + b];
        if (vb < this.best[k]) {
          this.best[k] = vb;
          this.bestPartner[k] = b;
        }
      }
    }
  }

  // ---------- events ----------

  private findNext(): void {
    let tmin = Infinity;
    let who = -1;
    let wall = false;
    for (let i = 0; i < this.N; i++) {
      if (this.best[i] < tmin) {
        tmin = this.best[i];
        who = i;
        wall = false;
      }
      if (this.tw[i] < tmin) {
        tmin = this.tw[i];
        who = i;
        wall = true;
      }
    }
    this.nextTime = tmin;
    this.nextDisk = who;
    this.nextIsWall = wall;
  }

  /** Time of the next event, +Infinity if there is none. */
  nextEventTime(): number {
    this.findNext();
    return this.nextTime;
  }

  private advance(dt: number): void {
    const { x, y, vx, vy, N } = this;
    for (let i = 0; i < N; i++) {
      x[i] += vx[i] * dt;
      y[i] += vy[i] * dt;
    }
  }

  /** Resolve the event found by the last findNext(). */
  private resolve(): void {
    const te = this.nextTime;
    const i = this.nextDisk;
    this.advance(te - this.t);
    this.t = te;
    if (this.nextIsWall) {
      if (this.twAxis[i] === 0) {
        this.wallImpulse += 2 * Math.abs(this.vx[i]);
        this.vx[i] = -this.vx[i];
      } else {
        this.wallImpulse += 2 * Math.abs(this.vy[i]);
        this.vy[i] = -this.vy[i];
      }
      this.wallHits++;
      this.update(i, -1);
      this.onEvent?.(te, i, -1);
    } else {
      const j = this.bestPartner[i];
      const dx = this.x[j] - this.x[i];
      const dy = this.y[j] - this.y[i];
      // Normalise by the actual separation so n is a unit vector to roundoff.
      const r = Math.sqrt(dx * dx + dy * dy);
      const nx = dx / r;
      const ny = dy / r;
      const q = (this.vx[j] - this.vx[i]) * nx + (this.vy[j] - this.vy[i]) * ny;
      this.vx[i] += q * nx;
      this.vy[i] += q * ny;
      this.vx[j] -= q * nx;
      this.vy[j] -= q * ny;
      this.pairCollisions++;
      this.update(i, j);
      this.onEvent?.(te, i, j);
    }
  }

  /** Resolve one event. Returns false if there are no events left. */
  step(): boolean {
    this.findNext();
    if (this.nextDisk < 0) return false;
    this.resolve();
    return true;
  }

  /** Resolve every event with time <= t. The state stays at the last event. */
  runUntil(t: number): void {
    for (;;) {
      this.findNext();
      if (this.nextDisk < 0 || this.nextTime > t) return;
      this.resolve();
    }
  }

  /** Pure read: positions at time t >= this.t, with no event in between. */
  positionsAt(t: number, outX: Float64Array, outY: Float64Array): void {
    const dt = t - this.t;
    const { x, y, vx, vy, N } = this;
    for (let i = 0; i < N; i++) {
      outX[i] = x[i] + vx[i] * dt;
      outY[i] = y[i] + vy[i] * dt;
    }
  }

  /**
   * Run to tr, move the state to tr, negate every velocity, then (if eps > 0)
   * move disk i by eps * (ux[i], uy[i]), and rebuild predictions once.
   */
  reverseAt(tr: number, eps = 0, ux?: ArrayLike<number>, uy?: ArrayLike<number>): void {
    this.runUntil(tr);
    if (tr < this.t) throw new Error('reverseAt: tr is before the stored state');
    this.advance(tr - this.t);
    this.t = tr;
    for (let i = 0; i < this.N; i++) {
      this.vx[i] = -this.vx[i];
      this.vy[i] = -this.vy[i];
    }
    if (eps !== 0) this.displace(eps, ux, uy);
    this.rebuild();
  }

  /** Move disk i by eps * (ux[i], uy[i]) without reversing, then rebuild predictions. */
  nudge(eps: number, ux: ArrayLike<number>, uy: ArrayLike<number>): void {
    if (eps !== 0) this.displace(eps, ux, uy);
    this.rebuild();
  }

  private displace(eps: number, ux?: ArrayLike<number>, uy?: ArrayLike<number>): void {
    if (!ux || !uy || ux.length !== this.N || uy.length !== this.N) throw new Error('nudge: need N direction components');
    for (let i = 0; i < this.N; i++) {
      this.x[i] += eps * ux[i];
      this.y[i] += eps * uy[i];
    }
  }

  /** Independent copy of the current state (predictions rebuilt, no hook, counters at 0), with its clock set to t0. */
  clone(t0 = this.t): Gas {
    return new Gas(this.L, this.x, this.y, this.vx, this.vy, t0);
  }

  /** Kinetic energy, m = 1. */
  energy(): number {
    let s = 0;
    for (let i = 0; i < this.N; i++) s += this.vx[i] * this.vx[i] + this.vy[i] * this.vy[i];
    return 0.5 * s;
  }

  /** Collisions per disk: 2 x pair collisions / N. */
  collisionsPerDisk(): number {
    return (2 * this.pairCollisions) / this.N;
  }

  /** Raw bytes of (x, y, vx, vy, t) for hashing. */
  stateBytes(): Uint8Array {
    const N = this.N;
    const buf = new Float64Array(4 * N + 1);
    buf.set(this.x, 0);
    buf.set(this.y, N);
    buf.set(this.vx, 2 * N);
    buf.set(this.vy, 3 * N);
    buf[4 * N] = this.t;
    return new Uint8Array(buf.buffer);
  }
}
