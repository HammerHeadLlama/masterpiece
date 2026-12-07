// Single-particle shell model: radial Schrödinger equation in a Woods–Saxon well (stations/shell/SPEC.md).
// Method A: Numerov shooting with node counting. Method B: finite-difference tridiagonal matrix, Sturm bisection,
// Richardson-extrapolated. Units: MeV, fm.

export const HBARC = 197.3269804;
export const M_N = 939.56542;
export const M_P = 938.27209;
export const E2 = 1.43996448; // e²/(4πε₀) in MeV fm
export const R_BOX = 30;

export type Kind = 'n' | 'p';

/** Radial potential for one (l, j), without the centrifugal term. j = 0 means no spin–orbit for this channel. */
export type Potential = (r: number, l: number, j: number) => number;

export interface WellParams {
  kind: Kind;
  V0: number;   // MeV (negative)
  R: number;    // fm
  a: number;    // fm
  r0: number;   // fm
  Vls: number;  // MeV
  Zc: number;   // Coulomb charge (Z − 1) for protons, 0 otherwise
  so: boolean;
  mass: number; // MeV
}

/** Bohr–Mottelson global Woods–Saxon parameters. */
export function bohrMottelson(z: number, n: number, kind: Kind, so = true, coulomb = true): WellParams {
  const A = z + n;
  const I = (n - z) / A;
  const V0 = kind === 'n' ? -(51 - 33 * I) : -(51 + 33 * I);
  const r0 = 1.27;
  return {
    kind, V0, R: r0 * Math.cbrt(A), a: 0.67, r0, Vls: -0.44 * V0,
    Zc: kind === 'p' && coulomb ? z - 1 : 0, so, mass: kind === 'n' ? M_N : M_P,
  };
}

export function woodsSaxon(w: WellParams): Potential {
  return (r, l, j) => {
    const f = 1 / (1 + Math.exp((r - w.R) / w.a));
    let v = w.V0 * f;
    if (w.so && l > 0 && j > 0) {
      const ls = 0.5 * (j * (j + 1) - l * (l + 1) - 0.75);
      const dfdr = (-f * (1 - f)) / w.a;
      v += (w.Vls * w.r0 * w.r0 * ls * dfdr) / r;
    }
    if (w.Zc > 0) v += r < w.R ? (w.Zc * E2 * (3 - (r / w.R) ** 2)) / (2 * w.R) : (w.Zc * E2) / r;
    return v;
  };
}

export function harmonic(hw: number, mass: number): Potential {
  const k = (mass * hw * hw) / (HBARC * HBARC);
  return (r) => 0.5 * k * r * r;
}

interface Grid { h: number; r: Float64Array; V: Float64Array; vmin: number }

function grid(V: Potential, l: number, j: number, h: number, rMax: number): Grid {
  const M = Math.round(rMax / h);
  const r = new Float64Array(M);
  const vv = new Float64Array(M);
  let vmin = Infinity;
  for (let i = 0; i < M; i++) {
    r[i] = (i + 1) * h;
    vv[i] = V(r[i], l, j);
    if (vv[i] < vmin) vmin = vv[i];
  }
  return { h, r, V: vv, vmin };
}

/** Numerov outward integration; returns the number of sign changes of u on (0, rMax]. */
function numerovNodes(E: number, g: Grid, l: number, k2: number): number {
  const { h, r, V } = g;
  const M = r.length;
  const hh = (h * h) / 12;
  const ll = l * (l + 1);
  const q = (i: number) => k2 * (E - V[i]) - ll / (r[i] * r[i]);
  const i0 = Math.max(1, Math.ceil(Math.sqrt(ll / 1.2)));
  let um = r[i0 - 1] ** (l + 1);
  let u = r[i0] ** (l + 1);
  let qm = q(i0 - 1);
  let q0 = q(i0);
  let nodes = 0;
  for (let i = i0 + 1; i < M; i++) {
    const q1 = q(i);
    const un = (2 * u * (1 - 5 * hh * q0) - (1 + hh * qm) * um) / (1 + hh * q1);
    if (un * u < 0 || un === 0) nodes++;
    um = u; u = un; qm = q0; q0 = q1;
    if (Math.abs(u) > 1e200) { u *= 1e-200; um *= 1e-200; }
  }
  return nodes;
}

export interface SolveOpts { h?: number; rMax?: number; eMax?: number }

/** Method A: bound eigenvalues (E < eMax) of channel (l, j), ascending, by Numerov shooting. */
export function numerovLevels(V: Potential, mass: number, l: number, j: number, o: SolveOpts = {}): number[] {
  const g = grid(V, l, j, o.h ?? 0.01, o.rMax ?? R_BOX);
  const eMax = o.eMax ?? 0;
  const k2 = (2 * mass) / (HBARC * HBARC);
  const nb = numerovNodes(eMax, g, l, k2);
  const out: number[] = [];
  for (let nr = 0; nr < nb; nr++) {
    let lo = g.vmin - 1;
    let hi = eMax;
    for (let it = 0; it < 60; it++) {
      const mid = 0.5 * (lo + hi);
      if (numerovNodes(mid, g, l, k2) > nr) hi = mid; else lo = mid;
    }
    out.push(0.5 * (lo + hi));
  }
  return out;
}

/** Sturm count: number of eigenvalues < x of the symmetric tridiagonal (d, off-diagonal e constant). */
function sturm(d: Float64Array, e: number, x: number): number {
  let c = 0;
  let p = d[0] - x;
  if (p < 0) c++;
  const e2 = e * e;
  for (let i = 1; i < d.length; i++) {
    p = d[i] - x - e2 / (p === 0 ? 1e-300 : p);
    if (p < 0) c++;
  }
  return c;
}

function fdOnce(V: Potential, mass: number, l: number, j: number, h: number, rMax: number, eMax: number): number[] {
  const t = (HBARC * HBARC) / (2 * mass);
  const M = Math.round(rMax / h) - 1;
  const d = new Float64Array(M);
  let lo = Infinity;
  for (let i = 0; i < M; i++) {
    const r = (i + 1) * h;
    d[i] = (2 * t) / (h * h) + V(r, l, j) + (t * l * (l + 1)) / (r * r);
    lo = Math.min(lo, d[i] - (2 * t) / (h * h));
  }
  const e = -t / (h * h);
  const nb = sturm(d, e, eMax);
  const out: number[] = [];
  for (let k = 0; k < nb; k++) {
    let a = lo - 1;
    let b = eMax;
    for (let it = 0; it < 60; it++) {
      const mid = 0.5 * (a + b);
      if (sturm(d, e, mid) > k) b = mid; else a = mid;
    }
    out.push(0.5 * (a + b));
  }
  return out;
}

/** Method B: finite differences at h and h/2, Richardson-extrapolated. */
export function fdLevels(V: Potential, mass: number, l: number, j: number, o: SolveOpts = {}): number[] {
  const h = o.h ?? 0.02;
  const rMax = o.rMax ?? R_BOX;
  const eMax = o.eMax ?? 0;
  const a = fdOnce(V, mass, l, j, h, rMax, eMax);
  const b = fdOnce(V, mass, l, j, h / 2, rMax, eMax);
  const n = Math.min(a.length, b.length);
  const out: number[] = [];
  for (let k = 0; k < n; k++) out.push((4 * b[k] - a[k]) / 3);
  return out;
}

export interface Level {
  E: number;
  n: number;   // radial quantum number counted from 1
  l: number;
  j: number;   // 0 when spin–orbit is off
  deg: number; // 2j+1, or 2(2l+1)
  label: string;
}

const L = 'spdfghijklmno';

export function levelLabel(n: number, l: number, j: number): string {
  return `${n}${L[l]}${j > 0 ? `${Math.round(2 * j)}/2` : l === 0 ? '1/2' : ''}`;
}

export type Method = 'numerov' | 'fd';

/** All bound levels of a well, sorted by energy. */
export function spectrum(w: WellParams, method: Method = 'numerov', lMax = 14): Level[] {
  const V = woodsSaxon(w);
  const solve = method === 'numerov' ? numerovLevels : fdLevels;
  const out: Level[] = [];
  for (let l = 0; l <= lMax; l++) {
    const js = w.so && l > 0 ? [l + 0.5, l - 0.5] : [0];
    let found = 0;
    for (const j of js) {
      const Es = solve(V, w.mass, l, j);
      Es.forEach((E, k) => {
        if (E < 0) {
          const jj = l === 0 && w.so ? 0.5 : j;
          out.push({ E, n: k + 1, l, j: jj, deg: jj > 0 ? Math.round(2 * jj + 1) : 2 * (2 * l + 1), label: levelLabel(k + 1, l, jj) });
          found++;
        }
      });
    }
    if (found === 0 && l > 3) break;
  }
  return out.sort((x, y) => x.E - y.E);
}

export interface Gap { size: number; below: number; index: number }

/** Gaps between consecutive bound levels, tagged with the number of nucleons below each. */
export function gaps(levels: Level[]): Gap[] {
  const out: Gap[] = [];
  let cum = 0;
  for (let i = 0; i + 1 < levels.length; i++) {
    cum += levels[i].deg;
    out.push({ size: levels[i + 1].E - levels[i].E, below: cum, index: i });
  }
  return out;
}

/** Nucleon counts below the k largest gaps, ascending. */
export function largestGaps(levels: Level[], k: number): number[] {
  return [...gaps(levels)].sort((a, b) => b.size - a.size).slice(0, k).map((g) => g.below).sort((a, b) => a - b);
}

export interface Filling { occ: number[]; last: number; unbound: number }

/** Fill `count` nucleons into the levels in energy order. */
export function fill(levels: Level[], count: number): Filling {
  const occ = levels.map(() => 0);
  let left = count;
  let last = -1;
  for (let i = 0; i < levels.length && left > 0; i++) {
    occ[i] = Math.min(levels[i].deg, left);
    left -= occ[i];
    last = i;
  }
  return { occ, last, unbound: left };
}

/** Extreme single-particle Jπ for the level holding the last nucleon, e.g. "9/2+". */
export function levelJpi(lv: Level): string {
  const j = lv.j > 0 ? lv.j : lv.l === 0 ? 0.5 : NaN;
  const par = lv.l % 2 === 0 ? '+' : '-';
  return Number.isNaN(j) ? `?${par}` : `${Math.round(2 * j)}/2${par}`;
}

export interface JpiPrediction { jp: string | null; why: string }

export function predictJpi(z: number, n: number, nLevels: Level[], pLevels: Level[]): JpiPrediction {
  const oddZ = z % 2 === 1;
  const oddN = n % 2 === 1;
  if (!oddZ && !oddN) return { jp: '0+', why: 'even–even: all nucleons paired' };
  if (oddZ && oddN) return { jp: null, why: 'odd–odd: the single-particle model gives no unique Jπ' };
  const [levels, count, who] = oddZ ? [pLevels, z, 'proton'] : [nLevels, n, 'neutron'];
  const f = fill(levels, count);
  if (f.unbound > 0 || f.last < 0) return { jp: null, why: `last ${who} is unbound in this well` };
  const lv = levels[f.last];
  return { jp: levelJpi(lv), why: `last odd ${who} in ${lv.label}` };
}

/** Dataset Jπ without tentative brackets or extra markers, e.g. "(7/2+)" → "7/2+". */
export function cleanJp(jp: string): string {
  return jp.replace(/[()#*]/g, '').split(',')[0].trim();
}
