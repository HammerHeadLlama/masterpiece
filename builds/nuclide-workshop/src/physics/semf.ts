import { NUCLIDES, type Nuclide } from './nuclides';

export interface SemfFit {
  /** a_v, a_s, a_c, a_a, a_p in MeV */
  coef: [number, number, number, number, number];
  rms: number;
  n: number;
}

function delta(z: number, n: number): number {
  if (z % 2 === 0 && n % 2 === 0) return 1;
  if (z % 2 === 1 && n % 2 === 1) return -1;
  return 0;
}
function row(z: number, n: number): number[] {
  const a = z + n;
  return [a, -(Math.cbrt(a) ** 2), (-z * (z - 1)) / Math.cbrt(a), -((n - z) ** 2) / a, delta(z, n) / Math.sqrt(a)];
}

/** Total binding energy (MeV) predicted by the liquid-drop formula. */
export function semfB(fit: SemfFit, z: number, n: number): number {
  const r = row(z, n);
  let s = 0;
  for (let k = 0; k < 5; k++) s += r[k] * fit.coef[k];
  return s;
}

/** Measured total binding energy in MeV, or null. */
export function measuredB(nu: Nuclide): number | null {
  return nu.ba === null ? null : (nu.ba * nu.a) / 1000;
}

export function fitSemf(list: Nuclide[] = NUCLIDES, minA = 16): SemfFit {
  const M = Array.from({ length: 5 }, () => new Float64Array(5));
  const v = new Float64Array(5);
  const used: Nuclide[] = [];
  for (const nu of list) {
    const b = measuredB(nu);
    if (nu.a < minA || nu.sys || b === null) continue;
    used.push(nu);
    const r = row(nu.z, nu.n);
    for (let i = 0; i < 5; i++) {
      v[i] += r[i] * b;
      for (let j = 0; j < 5; j++) M[i][j] += r[i] * r[j];
    }
  }
  const coef = choleskySolve(M, v) as SemfFit['coef'];
  const fit: SemfFit = { coef, rms: 0, n: used.length };
  let ss = 0;
  for (const nu of used) ss += (measuredB(nu)! - semfB(fit, nu.z, nu.n)) ** 2;
  fit.rms = Math.sqrt(ss / used.length);
  return fit;
}

/** data - SEMF residual in MeV (positive = more bound than the liquid drop) */
export function residual(fit: SemfFit, nu: Nuclide): number | null {
  const b = measuredB(nu);
  return b === null ? null : b - semfB(fit, nu.z, nu.n);
}

export function choleskySolve(M: ArrayLike<number>[], v: ArrayLike<number>): number[] {
  const n = v.length;
  const L = Array.from({ length: n }, () => new Float64Array(n));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = M[i][j];
      for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      L[i][j] = i === j ? Math.sqrt(s) : s / L[j][j];
    }
  }
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = v[i];
    for (let k = 0; k < i; k++) s -= L[i][k] * y[k];
    y[i] = s / L[i][i];
  }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = y[i];
    for (let k = i + 1; k < n; k++) s -= L[k][i] * x[k];
    x[i] = s / L[i][i];
  }
  return x;
}

/**
 * Local maxima of the mean residual grouped by N (or Z): window ±2, value > threshold MeV.
 * No magic numbers are supplied; they come out of the data.
 */
export function residualPeaks(fit: SemfFit, by: 'n' | 'z', threshold = 1.0): number[] {
  const sum = new Map<number, [number, number]>();
  for (const nu of NUCLIDES) {
    if (nu.a < 16 || nu.sys) continue;
    const r = residual(fit, nu);
    if (r === null) continue;
    const k = nu[by];
    const e = sum.get(k) ?? [0, 0];
    e[0] += r;
    e[1] += 1;
    sum.set(k, e);
  }
  const keys = [...sum.keys()].sort((a, b) => a - b);
  const mean = keys.map((k) => sum.get(k)![0] / sum.get(k)![1]);
  const peaks: number[] = [];
  for (let i = 2; i < keys.length - 2; i++) {
    const win = mean.slice(i - 2, i + 3);
    if (mean[i] === Math.max(...win) && mean[i] > threshold) peaks.push(keys[i]);
  }
  return peaks;
}
