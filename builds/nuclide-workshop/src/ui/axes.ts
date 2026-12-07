import { NUCLIDES, massPerNucleon, type DecayCat, type Nuclide } from '../physics/nuclides';
import { fitSemf, residual, type SemfFit } from '../physics/semf';

export type AxisKey =
  | 'n' | 'z' | 'a' | 'nmz' | 'noz' | 'ba' | 'me' | 'mpn' | 'loghl' | 'sn' | 'sp' | 'qa' | 'qbm' | 'resid';

export interface Axis { key: AxisKey; label: string; unit: string; values: Float64Array; integer: boolean }

export const SEMF: SemfFit = fitSemf();

const defs: [AxisKey, string, string, (nu: Nuclide) => number | null, boolean][] = [
  ['n', 'Neutron number N', '', (nu) => nu.n, true],
  ['z', 'Proton number Z', '', (nu) => nu.z, true],
  ['a', 'Mass number A', '', (nu) => nu.a, true],
  ['nmz', 'N − Z', '', (nu) => nu.n - nu.z, true],
  ['noz', 'N / Z', '', (nu) => (nu.z > 0 ? nu.n / nu.z : null), false],
  ['ba', 'Binding energy per nucleon B/A', 'MeV', (nu) => (nu.ba === null ? null : nu.ba / 1000), false],
  ['me', 'Mass excess Δ', 'MeV', (nu) => (nu.me === null ? null : nu.me / 1000), false],
  ['mpn', 'Mass per nucleon', 'u', (nu) => { const m = massPerNucleon(nu); return m === null ? null : m / 1e6; }, false],
  ['loghl', 'log₁₀ half-life', 'log s', (nu) => (nu.hl === -1 ? 18 : nu.hl === null || nu.hl <= 0 ? null : Math.log10(nu.hl)), false],
  ['sn', 'Neutron separation energy Sₙ', 'MeV', (nu) => (nu.sn === null ? null : nu.sn / 1000), false],
  ['sp', 'Proton separation energy Sₚ', 'MeV', (nu) => (nu.sp === null ? null : nu.sp / 1000), false],
  ['qa', 'Qα', 'MeV', (nu) => (nu.qa === null ? null : nu.qa / 1000), false],
  ['qbm', 'Qβ−', 'MeV', (nu) => (nu.qbm === null ? null : nu.qbm / 1000), false],
  ['resid', 'Measured B − SEMF', 'MeV', (nu) => residual(SEMF, nu), false],
];

export const AXES: Record<AxisKey, Axis> = Object.fromEntries(
  defs.map(([key, label, unit, f, integer]) => {
    const values = new Float64Array(NUCLIDES.length);
    NUCLIDES.forEach((nu, i) => { const v = f(nu); values[i] = v === null || !Number.isFinite(v) ? NaN : v; });
    return [key, { key, label, unit, values, integer }];
  }),
) as Record<AxisKey, Axis>;

export function axisTitle(ax: Axis): string { return ax.unit ? `${ax.label} (${ax.unit})` : ax.label; }

export function range(ax: Axis, mask?: (i: number) => boolean): [number, number] {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < ax.values.length; i++) {
    const v = ax.values[i];
    if (Number.isNaN(v) || (mask && !mask(i))) continue;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return lo <= hi ? [lo, hi] : [0, 1];
}

/** Nice tick step for a span. */
export function ticks(lo: number, hi: number, target = 7): number[] {
  const span = hi - lo || 1;
  const raw = span / target;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? 10 * p;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9 * span; v += step) out.push(+v.toPrecision(12));
  return out;
}

// ---- colour --------------------------------------------------------------
export type ColourMode = 'cat' | 'loghl' | 'ba';

export const CAT_COLOURS: Record<DecayCat, string> = {
  stable: '#111111',
  'beta-': '#2f7fd8',
  'beta+': '#e0457b',
  alpha: '#f2c230',
  p: '#e8762c',
  n: '#7a5bd6',
  SF: '#3aa76d',
  IT: '#8f8f96',
  other: '#5cc4c4',
  unknown: '#c9c7c0',
};
export const CAT_LABELS: Record<DecayCat, string> = {
  stable: 'stable', 'beta-': 'β−', 'beta+': 'β+ / EC', alpha: 'α', p: 'p emission', n: 'n emission',
  SF: 'spontaneous fission', IT: 'isomeric transition', other: 'other', unknown: 'unknown',
};

/** viridis-like ramp, t in [0,1] */
export function ramp(t: number): [number, number, number] {
  const stops: [number, number, number][] = [
    [68, 1, 84], [59, 82, 139], [33, 145, 140], [94, 201, 98], [253, 231, 37],
  ];
  const x = Math.min(1, Math.max(0, t)) * (stops.length - 1);
  const k = Math.min(stops.length - 2, Math.floor(x));
  const f = x - k;
  const a = stops[k], b = stops[k + 1];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

function hexToRgb(h: string): [number, number, number] {
  const v = parseInt(h.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/** RGB (0–255) for every nuclide under a colour mode. */
export function colours(mode: ColourMode, stableColour = '#111111'): Uint8ClampedArray {
  const out = new Uint8ClampedArray(NUCLIDES.length * 3);
  const ax = mode === 'loghl' ? AXES.loghl : AXES.ba;
  const [lo, hi] = mode === 'loghl' ? [-9, 18] : [0, 9];
  NUCLIDES.forEach((nu, i) => {
    let c: [number, number, number];
    if (mode === 'cat') c = hexToRgb(nu.cat === 'stable' ? stableColour : CAT_COLOURS[nu.cat]);
    else {
      const v = ax.values[i];
      c = Number.isNaN(v) ? [200, 198, 192] : ramp((v - lo) / (hi - lo));
    }
    out[i * 3] = c[0]; out[i * 3 + 1] = c[1]; out[i * 3 + 2] = c[2];
  });
  return out;
}
export const COLOUR_RANGE: Record<Exclude<ColourMode, 'cat'>, [number, number, string]> = {
  loghl: [-9, 18, 'log₁₀ t½ (s); stable drawn at 18'],
  ba: [0, 9, 'B/A (MeV)'],
};

// ---- presets ------------------------------------------------------------
export interface Preset { key: string; name: string; fig: string; x: AxisKey; y: AxisKey; h: AxisKey; colour: ColourMode; dim: 2 | 3; caption: string }
export const PRESETS: Preset[] = [
  { key: 'segre', name: 'Segrè chart', fig: 'Fig 14', x: 'n', y: 'z', h: 'mpn', colour: 'cat', dim: 2,
    caption: 'Every measured nucleus by N and Z, coloured by its main decay mode. The black stable line bends away from N = Z as Coulomb repulsion grows.' },
  { key: 'valley', name: 'Valley of stability', fig: 'Fig 13b', x: 'n', y: 'z', h: 'mpn', colour: 'cat', dim: 3,
    caption: 'Height is atomic mass per nucleon. Nuclei roll downhill by decaying; the lowest point is the iron lake at Fe-56.' },
  { key: 'bpa', name: 'B/A against A', fig: 'Fig 11', x: 'a', y: 'ba', h: 'mpn', colour: 'cat', dim: 2,
    caption: 'Binding energy per nucleon peaks near A ≈ 60. Fusion climbs the left slope, fission the right.' },
  { key: 'shell', name: 'Shell residual', fig: 'SEMF', x: 'n', y: 'resid', h: 'resid', colour: 'cat', dim: 2,
    caption: 'Measured binding minus the fitted liquid drop. Ridges at N = 50, 82 and 126 are magic numbers.' },
  { key: 'hl', name: 't½ landscape', fig: '', x: 'n', y: 'z', h: 'loghl', colour: 'loghl', dim: 3,
    caption: 'Height and colour are log₁₀ half-life. Stability is a narrow ridge; lifetimes fall away by 25 orders of magnitude.' },
];
