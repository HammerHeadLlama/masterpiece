// Rutherford scattering of α particles on a fixed point nucleus (non-relativistic, no recoil).
// Dimensionless units inside the integrator: lengths in d (head-on closest approach), speeds in v∞.
// There the equation of motion is universal: r'' = ½ r̂ / r², energy ½v² + ½/r = ½, L = b.
import { Rng } from '../../physics/rng';

/** e²/(4πε₀) in MeV fm */
export const KE2 = 1.439964;
export const Z_ALPHA = 2;
export const A_ALPHA = 4;

/** head-on distance of closest approach, fm */
export function headOnD(Z: number, E: number): number {
  return (2 * Z_ALPHA * Z * KE2) / (2 * E);
}
/** contact radius R = r0 (A^1/3 + 4^1/3), fm */
export function contactRadius(A: number, r0: number): number {
  return r0 * (Math.cbrt(A) + Math.cbrt(A_ALPHA));
}
/** energy at which a head-on α just reaches R, MeV */
export function contactEnergy(Z: number, R: number): number {
  return (Z_ALPHA * Z * KE2) / R;
}
/** analytic deflection for impact parameter bt = b/d */
export function thetaOfB(bt: number): number {
  return 2 * Math.atan(1 / (2 * bt));
}
/** analytic closest approach (in units of d) for bt = b/d */
export function rminOfB(bt: number): number {
  return 0.5 * (1 + Math.sqrt(1 + 4 * bt * bt));
}
/** closest approach inferred from θ alone (units of d): ρ = ½(1 + 1/sin(θ/2)) */
export function rhoOfTheta(theta: number): number {
  return 0.5 * (1 + 1 / Math.sin(theta / 2));
}
/** beam radius (units of d) such that every α scatters by at least thetaMin */
export function bMaxFor(thetaMin: number): number {
  return 0.5 / Math.tan(thetaMin / 2);
}

export interface TrajOpts {
  /** start / stop radius, units of d */
  R0: number;
  /** DP45 tolerance */
  tol: number;
  /** record (x, y) points inside this radius (units of d) */
  recordInside?: number;
  /** track energy and L conservation inside this radius */
  consInside?: number;
}
export interface TrajResult {
  theta: number;
  rmin: number;
  steps: number;
  maxDE: number;
  maxDL: number;
  path: number[] | null;
}

export const GATE_OPTS: TrajOpts = { R0: 1e6, tol: 1e-13, consInside: 1e3 };
export const LIVE_OPTS: TrajOpts = { R0: 1e4, tol: 1e-9 };

// Dormand–Prince 5(4) tableau
const A21 = 1 / 5;
const A31 = 3 / 40, A32 = 9 / 40;
const A41 = 44 / 45, A42 = -56 / 15, A43 = 32 / 9;
const A51 = 19372 / 6561, A52 = -25360 / 2187, A53 = 64448 / 6561, A54 = -212 / 729;
const A61 = 9017 / 3168, A62 = -355 / 33, A63 = 46732 / 5247, A64 = 49 / 176, A65 = -5103 / 18656;
const B1 = 35 / 384, B3 = 500 / 1113, B4 = 125 / 192, B5 = -2187 / 6784, B6 = 11 / 84;
const E1 = B1 - 5179 / 57600, E3 = B3 - 7571 / 16695, E4 = B4 - 393 / 640, E5 = B5 + 92097 / 339200, E6 = B6 - 187 / 2100, E7 = -1 / 40;

const k = new Float64Array(28); // 7 stages × (vx, vy, ax, ay)
const out = new Float64Array(8); // new state (4) + error (4)

function acc(x: number, y: number, kk: number): void {
  const r2 = x * x + y * y;
  const c = 0.5 / (r2 * Math.sqrt(r2));
  k[kk + 2] = c * x;
  k[kk + 3] = c * y;
}

/** one DP45 step from (x, y, vx, vy) with step h; writes new state and error estimate into `out` */
function dpStep(x: number, y: number, vx: number, vy: number, h: number): void {
  // stage 1
  k[0] = vx; k[1] = vy; acc(x, y, 0);
  let sx = x + h * A21 * k[0], sy = y + h * A21 * k[1];
  let svx = vx + h * A21 * k[2], svy = vy + h * A21 * k[3];
  k[4] = svx; k[5] = svy; acc(sx, sy, 4);
  sx = x + h * (A31 * k[0] + A32 * k[4]); sy = y + h * (A31 * k[1] + A32 * k[5]);
  svx = vx + h * (A31 * k[2] + A32 * k[6]); svy = vy + h * (A31 * k[3] + A32 * k[7]);
  k[8] = svx; k[9] = svy; acc(sx, sy, 8);
  sx = x + h * (A41 * k[0] + A42 * k[4] + A43 * k[8]); sy = y + h * (A41 * k[1] + A42 * k[5] + A43 * k[9]);
  svx = vx + h * (A41 * k[2] + A42 * k[6] + A43 * k[10]); svy = vy + h * (A41 * k[3] + A42 * k[7] + A43 * k[11]);
  k[12] = svx; k[13] = svy; acc(sx, sy, 12);
  sx = x + h * (A51 * k[0] + A52 * k[4] + A53 * k[8] + A54 * k[12]);
  sy = y + h * (A51 * k[1] + A52 * k[5] + A53 * k[9] + A54 * k[13]);
  svx = vx + h * (A51 * k[2] + A52 * k[6] + A53 * k[10] + A54 * k[14]);
  svy = vy + h * (A51 * k[3] + A52 * k[7] + A53 * k[11] + A54 * k[15]);
  k[16] = svx; k[17] = svy; acc(sx, sy, 16);
  sx = x + h * (A61 * k[0] + A62 * k[4] + A63 * k[8] + A64 * k[12] + A65 * k[16]);
  sy = y + h * (A61 * k[1] + A62 * k[5] + A63 * k[9] + A64 * k[13] + A65 * k[17]);
  svx = vx + h * (A61 * k[2] + A62 * k[6] + A63 * k[10] + A64 * k[14] + A65 * k[18]);
  svy = vy + h * (A61 * k[3] + A62 * k[7] + A63 * k[11] + A64 * k[15] + A65 * k[19]);
  k[20] = svx; k[21] = svy; acc(sx, sy, 20);
  // 5th-order solution (FSAL stage 7 is evaluated at it)
  const nx = x + h * (B1 * k[0] + B3 * k[8] + B4 * k[12] + B5 * k[16] + B6 * k[20]);
  const ny = y + h * (B1 * k[1] + B3 * k[9] + B4 * k[13] + B5 * k[17] + B6 * k[21]);
  const nvx = vx + h * (B1 * k[2] + B3 * k[10] + B4 * k[14] + B5 * k[18] + B6 * k[22]);
  const nvy = vy + h * (B1 * k[3] + B3 * k[11] + B4 * k[15] + B5 * k[19] + B6 * k[23]);
  k[24] = nvx; k[25] = nvy; acc(nx, ny, 24);
  out[0] = nx; out[1] = ny; out[2] = nvx; out[3] = nvy;
  for (let j = 0; j < 4; j++) {
    out[4 + j] = h * (E1 * k[j] + E3 * k[8 + j] + E4 * k[12 + j] + E5 * k[16 + j] + E6 * k[20 + j] + E7 * k[24 + j]);
  }
}

const energy = (x: number, y: number, vx: number, vy: number) => 0.5 * (vx * vx + vy * vy) + 0.5 / Math.hypot(x, y);

/**
 * Integrate one α with impact parameter bt = b/d (bt > 0). Starts at distance R0 on the incoming side
 * with energy exactly ½ and L = −bt exactly (offset y = bt/v), ends at r > R0 moving outward.
 * θ is the direction of the final velocity (the tail beyond R0 adds ≈ ½ bt/R0² rad).
 */
export function integrate(bt: number, o: TrajOpts): TrajResult {
  const R0 = o.R0;
  let y = bt, v = 1;
  for (let i = 0; i < 60; i++) {
    const r = Math.hypot(R0, y);
    v = Math.sqrt(1 - 1 / r);
    y = bt / v;
  }
  let x = -R0, vx = v, vy = 0;
  const E0 = energy(x, y, vx, vy), L0 = -bt;
  let h = R0 * 1e-3, steps = 0, maxDE = 0, maxDL = 0, rmin = Infinity;
  const path: number[] | null = o.recordInside ? [] : null;
  const consR = o.consInside ?? 0, recR = o.recordInside ?? 0;
  for (let guard = 0; guard < 1e6; guard++) {
    dpStep(x, y, vx, vy, h);
    const r = Math.hypot(x, y);
    const err = Math.max(Math.abs(out[4]) / r, Math.abs(out[5]) / r, Math.abs(out[6]), Math.abs(out[7])) / o.tol;
    if (err <= 1) {
      const nx = out[0], ny = out[1], nvx = out[2], nvy = out[3];
      const rv0 = x * vx + y * vy, rv1 = nx * nvx + ny * nvy;
      if (rv0 < 0 && rv1 >= 0) {
        // closest approach inside this step: bisect on the sub-step length where r·v = 0
        let lo = 0, hi = h;
        for (let it = 0; it < 60 && hi - lo > 1e-15 * h; it++) {
          const m = 0.5 * (lo + hi);
          dpStep(x, y, vx, vy, m);
          if (out[0] * out[2] + out[1] * out[3] < 0) lo = m; else hi = m;
        }
        dpStep(x, y, vx, vy, 0.5 * (lo + hi));
        rmin = Math.hypot(out[0], out[1]);
      }
      x = nx; y = ny; vx = nvx; vy = nvy;
      steps++;
      const rn = Math.hypot(x, y);
      if (rn < consR) {
        maxDE = Math.max(maxDE, Math.abs(energy(x, y, vx, vy) / E0 - 1));
        maxDL = Math.max(maxDL, Math.abs((x * vy - y * vx) / L0 - 1));
      }
      if (path && rn < recR) path.push(x, y);
      if (rn > R0 && x * vx + y * vy > 0) break;
    }
    h *= err > 0 ? Math.min(5, Math.max(0.2, 0.9 * Math.pow(err, -0.2))) : 5;
  }
  return { theta: Math.atan2(vy, vx), rmin, steps, maxDE, maxDL, path };
}

export interface Shot {
  /** impact parameter, units of d */
  bt: number;
  theta: number;
  /** numerical closest approach, units of d */
  rmin: number;
  touched: boolean;
  path: number[] | null;
}

export interface Setup {
  Z: number;
  A: number;
  /** α kinetic energy, MeV */
  E: number;
  /** r0, fm */
  r0: number;
  /** smallest scattering angle in the beam (rad) */
  thetaMin: number;
}

export interface Derived {
  d: number; // fm
  R: number; // fm
  Ec: number; // MeV
  bMax: number; // fm
  /** contact angle (rad): α with θ > θc touch the nucleus; null below contact energy */
  thetaC: number | null;
}

export function derive(s: Setup): Derived {
  const d = headOnD(s.Z, s.E), R = contactRadius(s.A, s.r0);
  // r_min = R  ⇔  ½(1 + 1/sin(θ/2)) = R/d  ⇔  sin(θ/2) = d/(2R − d)
  const thetaC = d < R ? 2 * Math.asin(d / (2 * R - d)) : null;
  return { d, R, Ec: contactEnergy(s.Z, R), bMax: bMaxFor(s.thetaMin) * d, thetaC };
}

/** fire one α: b sampled uniformly over the beam disc */
export function fire(s: Setup, rng: Rng, o: TrajOpts = LIVE_OPTS): Shot {
  const dv = derive(s);
  const bt = bMaxFor(s.thetaMin) * Math.sqrt(rng.nextOpen());
  const t = integrate(bt, o);
  return { bt, theta: t.theta, rmin: t.rmin, touched: t.rmin * dv.d < dv.R, path: t.path };
}

/** Rutherford expectation for counts in [t1, t2] out of N α spread over a disc of radius bMax (units of d) */
export function expectedInBin(N: number, t1: number, t2: number, bMaxD: number): number {
  const c = (t: number) => (t >= Math.PI ? 0 : 1 / Math.tan(t / 2) ** 2);
  return (N * 0.25 * (c(t1) - c(t2))) / (bMaxD * bMaxD);
}
/** Rutherford dN/dθ (per rad) for N α over a disc of radius bMax (units of d) */
export function dNdTheta(N: number, theta: number, bMaxD: number): number {
  const s = Math.sin(theta / 2);
  // N/(π bMax²) · (1/4)² / sin⁴(θ/2) · 2π sin θ, in units where d = 1
  return ((N / (Math.PI * bMaxD * bMaxD)) * (1 / 16) * 2 * Math.PI * Math.sin(theta)) / (s * s * s * s);
}
/** expected touched fraction: b < b_c where r_min(b_c) = R, b_c² = R² − R d (all in fm) */
export function touchedFraction(dv: Derived): number {
  return Math.max(0, dv.R * dv.R - dv.R * dv.d) / (dv.bMax * dv.bMax);
}

export interface ChiResult { chi2: number; dof: number; maxZ: number }
export function chiSquare(obs: ArrayLike<number>, exp: ArrayLike<number>, minExp = 5): ChiResult {
  let chi2 = 0, dof = 0, maxZ = 0;
  for (let i = 0; i < obs.length; i++) {
    if (exp[i] < minExp) continue;
    const z = (obs[i] - exp[i]) / Math.sqrt(exp[i]);
    chi2 += z * z;
    dof++;
    maxZ = Math.max(maxZ, Math.abs(z));
  }
  return { chi2, dof, maxZ };
}

export function binIndex(theta: number, edges: number[]): number {
  if (theta < edges[0] || theta >= edges[edges.length - 1]) return theta === edges[edges.length - 1] ? edges.length - 2 : -1;
  let lo = 0, hi = edges.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (theta >= edges[m]) lo = m; else hi = m;
  }
  return lo;
}

export function degEdges(from: number, to: number, step: number): number[] {
  const e: number[] = [];
  for (let t = from; t <= to + 1e-9; t += step) e.push((t * Math.PI) / 180);
  return e;
}

export interface ScanPoint {
  E: number;
  /** elastic counts per bin */
  counts: number[];
  /** Rutherford expectation per bin */
  expect: number[];
  /** ρ at each bin centre, fm */
  rho: number[];
  /** smallest ρ (fm) among elastic events at this energy */
  minRho: number;
}

/** run N α at one energy, histogram elastic events, keep the smallest inferred closest approach */
export function scanEnergy(s: Setup, N: number, edges: number[], rng: Rng, o: TrajOpts = LIVE_OPTS): ScanPoint {
  const dv = derive(s);
  const counts = new Array(edges.length - 1).fill(0);
  let minRho = Infinity;
  for (let i = 0; i < N; i++) {
    const sh = fire(s, rng, o);
    if (sh.touched) continue;
    minRho = Math.min(minRho, rhoOfTheta(sh.theta) * dv.d);
    const j = binIndex(sh.theta, edges);
    if (j >= 0) counts[j]++;
  }
  const bm = bMaxFor(s.thetaMin);
  const expect = counts.map((_, j) => expectedInBin(N, edges[j], edges[j + 1], bm));
  const rho = counts.map((_, j) => rhoOfTheta(0.5 * (edges[j] + edges[j + 1])) * dv.d);
  return { E: s.E, counts, expect, rho, minRho };
}

/** R̂ = smallest closest approach that still scattered elastically, over the whole scan; r̂0 = R̂/(A^1/3 + 4^1/3) */
export function recoverR(points: ScanPoint[], A: number): { R: number; r0: number } {
  const R = Math.min(...points.map((p) => p.minRho));
  return { R, r0: R / (Math.cbrt(A) + Math.cbrt(A_ALPHA)) };
}
