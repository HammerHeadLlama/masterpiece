import { chain } from '../../physics/chains';
import type { Nuclide } from '../../physics/nuclides';

/** Longest chain the station models (divided differences stay in double range well past this). */
export const MAX_MEMBERS = 24;

export interface ChainModel {
  members: Nuclide[];
  /** decay constants in s⁻¹; the last is always 0 (absorbing end) */
  lam: number[];
  /** true if the last member is genuinely stable (not a cut or an unfollowable end) */
  stableEnd: boolean;
}

const lamOf = (nu: Nuclide) => (nu.hl !== null && nu.hl > 0 ? Math.LN2 / nu.hl : null);

/** Chain members from `start`, stopping at a stable nuclide, an unknown half-life, or MAX_MEMBERS. */
export function chainMembers(start: Nuclide): Nuclide[] {
  const { steps } = chain(start);
  const out: Nuclide[] = [start];
  for (const s of steps) {
    if (out.length >= MAX_MEMBERS) break;
    if (lamOf(out[out.length - 1]) === null) break; // cannot model past an unknown t½
    out.push(s.to);
  }
  // trim trailing members whose predecessor has no half-life
  while (out.length > 1 && lamOf(out[out.length - 2]) === null) out.pop();
  return out;
}

/** Model of the first `k` members (k ≥ 2); the k-th is treated as the absorbing end. */
export function chainModel(start: Nuclide, k?: number): ChainModel {
  const all = chainMembers(start);
  const members = all.slice(0, Math.max(2, Math.min(k ?? all.length, all.length)));
  const lam = members.map((m, i) => (i === members.length - 1 ? 0 : lamOf(m)!));
  const last = members[members.length - 1];
  return { members, lam, stableEnd: last.cat === 'stable' };
}

const CLUSTER = 8; // spread·t at or below which the series is used (prototype: threshold 8 → ≤ 5.4e-15 vs mpmath)

/**
 * Divided difference f[x_0..x_k] of f(x) = exp(−x t), accurate for any spread of points,
 * including exactly equal points. `xs` need not be sorted.
 */
export function divDiffExp(xs: readonly number[], t: number): number {
  const x = [...xs].sort((a, b) => a - b);
  const k = x.length;
  // D[i] holds f[x_i..x_{i+w}] for the current width w
  const D = x.map((v) => Math.exp(-v * t));
  for (let w = 1; w < k; w++) {
    for (let i = 0; i + w < k; i++) {
      const j = i + w;
      const spread = (x[j] - x[i]) * t;
      if (spread <= CLUSTER) D[i] = clusterSeries(x, i, j, t);
      else D[i] = (D[i + 1] - D[i]) / (x[j] - x[i]);
    }
  }
  return D[0];
}

// f[x_i..x_j] = exp(−x_i t) t^w / w! · Σ_m (−1)^{w+m} h_m(u) w!/(w+m)!,  u_l = (x_l − x_i) t ∈ [0, CLUSTER]
function clusterSeries(x: readonly number[], i: number, j: number, t: number): number {
  const w = j - i;
  const u: number[] = [];
  for (let l = i; l <= j; l++) u.push((x[l] - x[i]) * t);
  let H = new Array<number>(u.length).fill(1); // h_m over prefixes of u, m = 0
  let coef = 1; // w!/(w+m)!
  let s = w % 2 === 0 ? 1 : -1;
  for (let m = 1; m < 400; m++) {
    const Hn = new Array<number>(u.length);
    let acc = 0;
    for (let l = 0; l < u.length; l++) { acc += u[l] * H[l]; Hn[l] = acc; }
    H = Hn;
    coef /= w + m;
    const term = ((w + m) % 2 === 0 ? 1 : -1) * H[u.length - 1] * coef;
    s += term;
    if (m > 3 && Math.abs(term) < 1e-18 * Math.abs(s)) break;
  }
  if (s === 0) return 0;
  let lnFact = 0;
  for (let q = 2; q <= w; q++) lnFact += Math.log(q);
  const lnPre = -x[i] * t + (w > 0 ? w * Math.log(t) : 0) - lnFact;
  return Math.exp(lnPre) * s;
}

/** Bateman: N_n(t)/N₀ for every member n (atoms start all in member 0). */
export function batemanFractions(lam: readonly number[], t: number): Float64Array {
  const out = new Float64Array(lam.length);
  if (t <= 0) { out[0] = 1; return out; }
  let pre = 1;
  for (let n = 0; n < lam.length; n++) {
    if (n > 0) pre *= lam[n - 1];
    const dd = divDiffExp(lam.slice(0, n + 1), t);
    out[n] = pre * (n % 2 === 0 ? dd : -dd);
  }
  return out;
}

/** Activity of each member relative to A₁(0) = λ₁N₀. */
export function relActivity(lam: readonly number[], frac: ArrayLike<number>): Float64Array {
  const a = new Float64Array(lam.length);
  for (let n = 0; n < lam.length; n++) a[n] = (lam[n] * frac[n]) / lam[0];
  return a;
}

/** Expected decays of each member in (ta, tb] per N₀: D_n = Σ_{k>n} N_k changes. */
export function expectedDecays(lam: readonly number[], ta: number, tb: number): Float64Array {
  const fa = batemanFractions(lam, ta), fb = batemanFractions(lam, tb);
  const out = new Float64Array(lam.length);
  let beyondA = 0, beyondB = 0;
  for (let n = lam.length - 1; n >= 0; n--) {
    out[n] = lam[n] === 0 ? 0 : beyondB - beyondA;
    beyondA += fa[n]; beyondB += fb[n];
  }
  return out;
}

/** Transient/secular equilibrium limit A_n/A₁ → ∏_{k=2..n} λ_k/(λ_k − λ₁) (λ₁ smallest). */
export function equilibriumRatios(lam: readonly number[]): Float64Array {
  const r = new Float64Array(lam.length);
  r[0] = 1;
  for (let n = 1; n < lam.length; n++) r[n] = lam[n] === 0 ? NaN : (r[n - 1] * lam[n]) / (lam[n] - lam[0]);
  return r;
}
