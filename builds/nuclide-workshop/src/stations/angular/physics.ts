// γγ angular correlation station: finite-cone attenuation and a coincidence Monte Carlo.
// W(θ), a2 = 1/8, a4 = 1/24 and the direction sampler come from the gated src/physics/correlation.ts.
import { A2_420, A4_420, rotateTo, W } from '../../physics/correlation';
import type { Rng } from '../../physics/rng';
import { choleskySolve } from '../../physics/semf';

export type Vec3 = [number, number, number];

/** Legendre polynomial P_k(x) by the three-term recurrence. */
export function legendre(k: number, x: number): number {
  if (k === 0) return 1;
  let p0 = 1, p1 = x;
  for (let n = 1; n < k; n++) [p0, p1] = [p1, ((2 * n + 1) * x * p1 - n * p0) / (n + 1)];
  return p1;
}

/** Closed form: Q_k(α) = [P_{k−1}(cosα) − P_{k+1}(cosα)] / [(2k+1)(1 − cosα)] for a uniform cone. */
export function qk(k: number, alpha: number): number {
  const c = Math.cos(alpha);
  if (1 - c < 1e-12) return 1;
  return (legendre(k - 1, c) - legendre(k + 1, c)) / ((2 * k + 1) * (1 - c));
}

/** Numerical Q_k: ∫₀^α P_k(cosβ) sinβ dβ / ∫₀^α sinβ dβ by Simpson's rule (n even panels). */
export function qkNumeric(k: number, alpha: number, n = 2000): number {
  const h = alpha / n;
  let num = 0, den = 0;
  for (let i = 0; i <= n; i++) {
    const b = i * h;
    const w = i === 0 || i === n ? 1 : i % 2 ? 4 : 2;
    num += w * legendre(k, Math.cos(b)) * Math.sin(b);
    den += w * Math.sin(b);
  }
  return num / den;
}

/** Legendre form of 1 + a2c² + a4c⁴ = W̄ (1 + A2 P2 + A4 P4). */
export function legendreForm(a2 = A2_420, a4 = A4_420): { wbar: number; A2: number; A4: number } {
  const wbar = 1 + a2 / 3 + a4 / 5;
  return { wbar, A2: (2 * a2 / 3 + 4 * a4 / 7) / wbar, A4: (8 * a4 / 35) / wbar };
}

/** Expected correlation seen by two cones (half-angles α1, α2), normalised to mean 1 over the sphere. */
export function wEff(cosTheta: number, alpha1: number, alpha2: number, iso = false): number {
  if (iso) return 1;
  const { A2, A4 } = legendreForm();
  return 1 + qk(2, alpha1) * qk(2, alpha2) * A2 * legendre(2, cosTheta) + qk(4, alpha1) * qk(4, alpha2) * A4 * legendre(4, cosTheta);
}

/** Predicted anisotropy W(180°)/W(90°) − 1 for two equal cones. */
export function anisotropyPred(alpha: number, iso = false): number {
  return wEff(-1, alpha, alpha, iso) / wEff(0, alpha, alpha, iso) - 1;
}

/** Ideal (point detector) anisotropy from a2, a4: W(180°)/W(90°) − 1 = a2 + a4. */
export const ANISO_IDEAL = W(-1) / W(0) - 1;

/** Unit vector at angle θ in the horizontal plane (fixed detector sits at θ = 0). */
export function armAxis(theta: number): Vec3 {
  return [Math.cos(theta), Math.sin(theta), 0];
}

function inCone(u: Vec3, alpha: number, rng: Rng): Vec3 {
  const c = 1 - rng.next() * (1 - Math.cos(alpha)); // uniform in [cosα, 1]
  return rotateTo(u, c, rng);
}

/**
 * Coincidence Monte Carlo for one arm angle. Only decays with one photon direction in each cone can
 * count, so candidate pairs are drawn directly: they arrive as a Poisson process in decay number
 * with probability p per decay, get one direction uniform in each cone, and are kept with
 * probability W(n1·n2)/W_max. Kept pairs are therefore exactly Poisson-distributed coincidences.
 */
export class Coincidence {
  readonly p: number;
  private readonly wmax: number;
  constructor(readonly alpha: number, readonly iso: boolean, private readonly rng: Rng) {
    const f = (1 - Math.cos(alpha)) / 2; // Ω/4π of one cone
    this.wmax = iso ? 1 : W(1);
    const wbar = iso ? 1 : legendreForm().wbar;
    this.p = 2 * f * f * this.wmax / wbar; // factor 2: either photon may enter the fixed detector
  }
  /** Simulate `decays` decays with the arm at angle θ; returns the number of coincidences. */
  run(theta: number, decays: number): number {
    const { rng, alpha, wmax, iso } = this;
    const u1: Vec3 = [1, 0, 0];
    const u2 = armAxis(theta);
    let pos = -Math.log(rng.nextOpen()) / this.p;
    let k = 0;
    while (pos < decays) {
      const n1 = inCone(u1, alpha, rng);
      const n2 = inCone(u2, alpha, rng);
      const c = n1[0] * n2[0] + n1[1] * n2[1] + n1[2] * n2[2];
      if (iso || rng.next() * wmax < W(c)) k++;
      pos += -Math.log(rng.nextOpen()) / this.p;
    }
    return k;
  }
}

export interface Point { theta: number; counts: number; decays: number }

export interface WFit {
  p0: number; a2: number; a4: number; sa2: number; sa4: number; chi2: number; dof: number;
}

/** Weighted least squares of k/D to p0 (1 + a2 c² + a4 c⁴); needs at least 3 angles. */
export function fitW(points: Point[]): WFit | null {
  const pts = points.filter((q) => q.decays > 0);
  if (pts.length < 3) return null;
  const M = Array.from({ length: 3 }, () => new Float64Array(3));
  const v = new Float64Array(3);
  const rows = pts.map((q) => {
    const c2 = Math.cos(q.theta) ** 2;
    const x = [1, c2, c2 * c2];
    const y = q.counts / q.decays;
    const w = (q.decays * q.decays) / Math.max(1, q.counts);
    for (let a = 0; a < 3; a++) {
      v[a] += w * x[a] * y;
      for (let b = 0; b < 3; b++) M[a][b] += w * x[a] * x[b];
    }
    return { x, y, w };
  });
  const p = choleskySolve(M, v);
  if (!p.every(Number.isFinite) || p[0] === 0) return null;
  const cov = invert3(M);
  const [p0, p1, p2] = p;
  const g2 = [-p1 / (p0 * p0), 1 / p0, 0];
  const g4 = [-p2 / (p0 * p0), 0, 1 / p0];
  const q = (g: number[]) => {
    let s = 0;
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) s += g[a] * cov[a][b] * g[b];
    return Math.sqrt(Math.max(0, s));
  };
  let chi2 = 0;
  for (const r of rows) chi2 += r.w * (r.y - (p0 * r.x[0] + p1 * r.x[1] + p2 * r.x[2])) ** 2;
  return { p0, a2: p1 / p0, a4: p2 / p0, sa2: q(g2), sa4: q(g4), chi2, dof: pts.length - 3 };
}

/** χ² of the best constant rate (what an uncorrelated source would give). */
export function flatChi2(points: Point[]): { mean: number; chi2: number; dof: number } {
  let sw = 0, swy = 0;
  const rows = points.filter((q) => q.decays > 0).map((q) => {
    const y = q.counts / q.decays, w = (q.decays * q.decays) / Math.max(1, q.counts);
    sw += w; swy += w * y;
    return { y, w };
  });
  const mean = swy / sw;
  let chi2 = 0;
  for (const r of rows) chi2 += r.w * (r.y - mean) ** 2;
  return { mean, chi2, dof: rows.length - 1 };
}

/** Anisotropy from counts: (k180/D180)/(k90/D90) − 1 with Poisson error. */
export function anisotropyData(at90: Point, at180: Point): { value: number; sigma: number } | null {
  if (at90.counts <= 0 || at180.counts <= 0) return null;
  const r = (at180.counts / at180.decays) / (at90.counts / at90.decays);
  return { value: r - 1, sigma: r * Math.sqrt(1 / at90.counts + 1 / at180.counts) };
}

function invert3(M: Float64Array[]): number[][] {
  const [a, b, c] = [M[0][0], M[0][1], M[0][2]];
  const [d, e, f] = [M[1][0], M[1][1], M[1][2]];
  const [g, h, i] = [M[2][0], M[2][1], M[2][2]];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  return [
    [A / det, -(b * i - c * h) / det, (b * f - c * e) / det],
    [B / det, (a * i - c * g) / det, -(a * f - c * d) / det],
    [C / det, -(a * h - b * g) / det, (a * e - b * d) / det],
  ];
}

export const DEG = Math.PI / 180;

/** Expected fit coefficients for two equal cones: W_eff/W_eff(90°) = 1 + a2 c² + a4 c⁴. */
export function effCoeffs(alpha: number, iso = false): { a2: number; a4: number } {
  if (iso) return { a2: 0, a4: 0 };
  const { A2, A4 } = legendreForm();
  const B2 = qk(2, alpha) ** 2 * A2, B4 = qk(4, alpha) ** 2 * A4;
  // P2 = (3c² − 1)/2, P4 = (35c⁴ − 30c² + 3)/8
  const c0 = 1 - B2 / 2 + (3 * B4) / 8;
  return { a2: ((3 * B2) / 2 - (30 * B4) / 8) / c0, a4: ((35 * B4) / 8) / c0 };
}
