import { NUCLIDES, get, qAlpha, type Nuclide } from '../../physics/nuclides';

/** e²/4πε₀ in MeV fm */
export const KE2 = 1.439964548;
/** ħc in MeV fm */
export const HBARC = 197.3269804;
/** atomic mass unit in keV */
const U_KEV = 931494.10242;
/** c in fm/s */
const C_FM = 299792458e15;

export const R0_DEFAULT = 1.2; // fm (SPEC assumption 2)
export const V0_DEFAULT = 35; // MeV well depth (SPEC assumption 4)

export interface GamowResult {
  zd: number; ad: number;
  q: number;   // MeV
  mu: number;  // MeV (reduced mass)
  r: number;   // fm, inner turning point (touching radius)
  b: number;   // fm, outer turning point
  vR: number;  // MeV, Coulomb barrier height at R
  g: number;   // closed form Gamow factor
  gNum: number; // numerical WKB
  nu: number;  // assault frequency, 1/s
  log10P: number;
  log10T: number; // predicted log10 t½ (s)
}

/** α-decay branch % from the modes list; undefined if no α mode, null if the % is unknown */
export function alphaBranch(nu: Nuclide): number | null | undefined {
  const m = nu.modes.find(([k]) => k === 'A');
  return m ? m[1] : undefined;
}

/** Qα in MeV from mass excesses, null if a partner is missing */
export function qAlphaMeV(nu: Nuclide): number | null {
  const q = qAlpha(nu.z, nu.n);
  return q === null ? null : q / 1000;
}

function massKeV(z: number, n: number): number | null {
  const x = get(z, n);
  return x && x.me !== null ? (z + n) * U_KEV + x.me : null;
}

export function reducedMassMeV(nu: Nuclide): number | null {
  const ma = massKeV(2, 2), md = massKeV(nu.z - 2, nu.n - 2);
  return ma === null || md === null ? null : (ma * md) / (ma + md) / 1000;
}

export function touchRadius(ad: number, r0 = R0_DEFAULT): number {
  return r0 * (Math.cbrt(ad) + Math.cbrt(4));
}

/** closed form G = 2kb[arccos√x − √(x(1−x))] */
export function gamowClosed(zd: number, q: number, mu: number, r: number): number {
  const b = (2 * zd * KE2) / q;
  const x = r / b;
  if (x >= 1) return 0;
  const k = Math.sqrt(2 * mu * q) / HBARC;
  return 2 * k * b * (Math.acos(Math.sqrt(x)) - Math.sqrt(x * (1 - x)));
}

/** numeric WKB: r = b − (b−R)t², composite Simpson on t ∈ [0,1] */
export function gamowNumeric(zd: number, q: number, mu: number, r: number, panels = 20000): number {
  const b = (2 * zd * KE2) / q;
  if (r >= b) return 0;
  const w = b - r;
  const f = (t: number) => {
    const rr = b - w * t * t;
    return 2 * w * t * Math.sqrt(Math.max((2 * zd * KE2) / rr - q, 0));
  };
  const h = 1 / panels;
  let s = f(0) + f(1);
  for (let i = 1; i < panels; i++) s += (i % 2 ? 4 : 2) * f(i * h);
  return ((2 * Math.sqrt(2 * mu)) / HBARC) * (s * h) / 3;
}

export function assaultFrequency(q: number, mu: number, r: number, v0 = V0_DEFAULT): number {
  const v = C_FM * Math.sqrt((2 * (q + v0)) / mu);
  return v / (2 * r);
}

/** full prediction for given Z_d, A_d, Q (MeV), μ (MeV) */
export function predict(zd: number, ad: number, q: number, mu: number, r0 = R0_DEFAULT, v0 = V0_DEFAULT): GamowResult {
  const r = touchRadius(ad, r0);
  const b = (2 * zd * KE2) / q;
  const g = gamowClosed(zd, q, mu, r);
  const gNum = gamowNumeric(zd, q, mu, r);
  const nu = assaultFrequency(q, mu, r, v0);
  const log10P = -g / Math.LN10;
  const log10T = Math.log10(Math.LN2 / nu) - log10P;
  return { zd, ad, q, mu, r, b, vR: (2 * zd * KE2) / r, g, gNum, nu, log10P, log10T };
}

export function predictFor(nu: Nuclide, r0 = R0_DEFAULT, v0 = V0_DEFAULT): GamowResult | null {
  const q = qAlphaMeV(nu), mu = reducedMassMeV(nu);
  if (q === null || mu === null || q <= 0) return null;
  return predict(nu.z - 2, nu.a - 4, q, mu, r0, v0);
}

/** station applies: α mode and Qα > 0 */
export function isAlphaEmitter(nu: Nuclide): boolean {
  if (alphaBranch(nu) === undefined) return false;
  const q = qAlpha(nu.z, nu.n);
  return q !== null && q > 0;
}

/** measured α partial half-life, log10 s; null if not measured (SPEC assumption 6) */
export function measuredLog10T(nu: Nuclide): number | null {
  const br = alphaBranch(nu);
  if (br === undefined || br === null || !(br > 0)) return null;
  if (nu.hl === null || !(nu.hl > 0)) return null;
  if (!/^\d/.test(nu.hlText.trim())) return null;
  const d = get(nu.z - 2, nu.n - 2);
  if (nu.sys || !d || d.sys) return null;
  return Math.log10(nu.hl / (br / 100));
}

export interface Emitter {
  nu: Nuclide;
  q: number;
  x: number;        // Z_d/√Q
  meas: number | null;
  ee: boolean;      // even-even
  dominant: boolean; // BRα ≥ 50 %
}

let cache: Emitter[] | null = null;
export function emitters(): Emitter[] {
  if (cache) return cache;
  cache = [];
  for (const nu of NUCLIDES) {
    if (!isAlphaEmitter(nu)) continue;
    const q = qAlphaMeV(nu)!;
    const br = alphaBranch(nu);
    cache.push({
      nu, q, x: (nu.z - 2) / Math.sqrt(q), meas: measuredLog10T(nu),
      ee: nu.z % 2 === 0 && nu.n % 2 === 0, dominant: typeof br === 'number' && br >= 50,
    });
  }
  return cache;
}

/** even-even, α-dominated, measured (SPEC assumption 7) */
export function gateSet(): Emitter[] {
  return emitters().filter((e) => e.meas !== null && e.ee && e.dominant && reducedMassMeV(e.nu) !== null);
}

export function linfit(x: number[], y: number[]): { slope: number; icpt: number; r: number } {
  const n = x.length;
  const mx = x.reduce((a, b) => a + b, 0) / n, my = y.reduce((a, b) => a + b, 0) / n;
  let sxx = 0, syy = 0, sxy = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - mx, dy = y[i] - my;
    sxx += dx * dx; syy += dy * dy; sxy += dx * dy;
  }
  const slope = sxy / sxx;
  return { slope, icpt: my - slope * mx, r: sxy / Math.sqrt(sxx * syy) };
}

export interface ModelStats { n: number; rms: number; bias: number; slope: number; r: number }
export function modelStats(r0 = R0_DEFAULT, v0 = V0_DEFAULT): ModelStats {
  const set = gateSet();
  const pred: number[] = [], meas: number[] = [];
  for (const e of set) {
    const p = predictFor(e.nu, r0, v0)!;
    pred.push(p.log10T); meas.push(e.meas!);
  }
  const res = pred.map((p, i) => p - meas[i]);
  const rms = Math.sqrt(res.reduce((a, b) => a + b * b, 0) / res.length);
  const bias = res.reduce((a, b) => a + b, 0) / res.length;
  const f = linfit(pred, meas);
  return { n: set.length, rms, bias, slope: f.slope, r: f.r };
}

export interface GNLine { z: number; n: number; slope: number; icpt: number; r: number; xmin: number; xmax: number }
/** Geiger–Nuttall fits per Z with ≥ minPts even-even α-dominated emitters */
export function gnLines(minPts = 5): GNLine[] {
  const byZ = new Map<number, Emitter[]>();
  for (const e of gateSet()) (byZ.get(e.nu.z) ?? byZ.set(e.nu.z, []).get(e.nu.z)!).push(e);
  const out: GNLine[] = [];
  for (const [z, L] of [...byZ.entries()].sort((a, b) => a[0] - b[0])) {
    if (L.length < minPts) continue;
    const xs = L.map((e) => e.x), ys = L.map((e) => e.meas!);
    out.push({ z, n: L.length, ...linfit(xs, ys), xmin: Math.min(...xs), xmax: Math.max(...xs) });
  }
  return out;
}

export interface Span { n: number; lo: Emitter; hi: Emitter; orders: number }
export function halfLifeSpan(): Span {
  const m = emitters().filter((e) => e.meas !== null);
  let lo = m[0], hi = m[0];
  for (const e of m) {
    if (e.meas! < lo.meas!) lo = e;
    if (e.meas! > hi.meas!) hi = e;
  }
  return { n: m.length, lo, hi, orders: hi.meas! - lo.meas! };
}
