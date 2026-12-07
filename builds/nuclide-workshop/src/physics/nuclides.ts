import raw from '../data/nuclides.json';

export type DecayCat = 'stable' | 'alpha' | 'beta-' | 'beta+' | 'p' | 'n' | 'SF' | 'IT' | 'other' | 'unknown';

export interface Nuclide {
  i: number;
  z: number;
  n: number;
  a: number;
  sym: string;
  /** half-life in s; -1 = stable; null = unknown */
  hl: number | null;
  hlText: string;
  jp: string;
  modes: [string, number | null][];
  /** binding energy per nucleon, keV */
  ba: number | null;
  /** mass excess, keV */
  me: number | null;
  /** atomic mass, micro-u */
  mass: number | null;
  /** AME systematics (extrapolated) mass */
  sys: boolean;
  sn: number | null;
  sp: number | null;
  qa: number | null;
  qbm: number | null;
  qec: number | null;
  abund: number | null;
  cat: DecayCat;
}

interface RawCols {
  z: number[]; n: number[]; sym: string[]; hl: (number | null)[]; hlText: string[]; jp: string[];
  modes: [string, number | null][][]; ba: (number | null)[]; me: (number | null)[]; mass: (number | null)[];
  sys: number[]; sn: (number | null)[]; sp: (number | null)[]; qa: (number | null)[]; qbm: (number | null)[];
  qec: (number | null)[]; abund: (number | null)[];
}

export function decayCategory(hl: number | null, modes: [string, number | null][]): DecayCat {
  if (hl === -1) return 'stable';
  const m = modes[0]?.[0] ?? '';
  if (m === '') return 'unknown';
  if (m === 'A') return 'alpha';
  if (m.startsWith('B-') || m === '2B-') return 'beta-';
  if (m === 'B+' || m === 'EC' || m === 'EC+B+' || m === '2EC' || m === '2B+' || m === 'B+P' || m === 'ECP' || m === 'ECSF') return 'beta+';
  if (m === 'P' || m === '2P') return 'p';
  if (m === 'N' || m === '2N') return 'n';
  if (m === 'SF') return 'SF';
  if (m === 'IT') return 'IT';
  return 'other';
}

const cols = raw as unknown as RawCols;
export const NUCLIDES: Nuclide[] = cols.z.map((z, i) => ({
  i,
  z,
  n: cols.n[i],
  a: z + cols.n[i],
  sym: cols.sym[i],
  hl: cols.hl[i],
  hlText: cols.hlText[i],
  jp: cols.jp[i],
  modes: cols.modes[i],
  ba: cols.ba[i],
  me: cols.me[i],
  mass: cols.mass[i],
  sys: cols.sys[i] === 1,
  sn: cols.sn[i],
  sp: cols.sp[i],
  qa: cols.qa[i],
  qbm: cols.qbm[i],
  qec: cols.qec[i],
  abund: cols.abund[i],
  cat: decayCategory(cols.hl[i], cols.modes[i]),
}));

const byZN = new Map<number, Nuclide>();
for (const nu of NUCLIDES) byZN.set(nu.z * 1000 + nu.n, nu);
export function get(z: number, n: number): Nuclide | undefined {
  return byZN.get(z * 1000 + n);
}

/** atomic mass per nucleon, micro-u */
export function massPerNucleon(nu: Nuclide): number | null {
  return nu.mass === null || nu.a === 0 ? null : nu.mass / nu.a;
}

/** Qα and Qβ- recomputed from mass excesses (keV). null when a partner is missing. */
export function qAlpha(z: number, n: number): number | null {
  const p = get(z, n), d = get(z - 2, n - 2), he = get(2, 2);
  if (!p || !d || !he || p.me === null || d.me === null || he.me === null) return null;
  return p.me - d.me - he.me;
}
export function qBetaMinus(z: number, n: number): number | null {
  const p = get(z, n), d = get(z + 1, n - 1);
  if (!p || !d || p.me === null || d.me === null) return null;
  return p.me - d.me;
}

export function label(nu: Nuclide): string {
  return `${nu.sym}-${nu.a}`;
}
