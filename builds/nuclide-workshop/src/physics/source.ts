import schemesRaw from '../data/schemes.json';
import type { Rng } from './rng';
import { isotropic, rotateTo, sampleCorrelatedCos } from './correlation';
import type { Vec3 } from './transport';

export interface Gamma { e: number; I: number; from: number; to: number; alpha: number | null; mult: string }
export interface Scheme {
  z: number; n: number; sym: string; jp: string; hlText: string; hlSec: number; q: number;
  /** Daughter adopted levels (ENSDF), energy in keV with spin-parity. */
  levels: { e: number; jp: string }[];
  daughter: { z: number; n: number; sym: string };
  gammas: Gamma[];
  xrays: { e: number; I: number }[];
  alphas: { e: number; I: number; level: number }[];
  betaMinus: { eMax: number; eMean: number | null; I: number; level: number }[];
  betaPlus: { eMean: number; I: number; level: number }[];
  isomer: unknown;
}

const RAW = schemesRaw as unknown as Record<string, unknown>;
export const SOURCE_KEYS = ['60co', '137cs', '22na', '133ba', '241am', '232u', '226ra', '99tc'] as const;
export type SourceKey = (typeof SOURCE_KEYS)[number];
export const SCHEMES = Object.fromEntries(SOURCE_KEYS.map((k) => [k, RAW[k] as Scheme])) as Record<SourceKey, Scheme>;
export const NI60_LEVELS = RAW.ni60Levels as { e: number; jp: string; hl: string }[];

const LEVEL_TOL = 1.5; // keV: level energies quoted on gamma rows differ slightly between rows

export interface Level { e: number; out: { g: Gamma; w: number }[]; feed: number }

/** Build the level graph and feeding fractions f(L) = out(L) − in(L) with weights I(1 + α). */
export function buildLevels(s: Scheme): { levels: Level[]; ground: number } {
  const levels: Level[] = [];
  const find = (e: number) => {
    let L = levels.find((x) => Math.abs(x.e - e) < LEVEL_TOL);
    if (!L) { L = { e, out: [], feed: 0 }; levels.push(L); }
    return L;
  };
  find(0);
  const inW = new Map<Level, number>();
  for (const g of s.gammas) {
    if (!(g.I > 0)) continue;
    const w = g.I * (1 + (g.alpha ?? 0));
    const a = find(g.from), b = find(g.to);
    a.out.push({ g, w });
    inW.set(b, (inW.get(b) ?? 0) + w);
  }
  let tot = 0;
  for (const L of levels) {
    if (L.e < LEVEL_TOL) continue;
    const out = L.out.reduce((t, o) => t + o.w, 0);
    L.feed = Math.max(0, out - (inW.get(L) ?? 0));
    tot += L.feed;
  }
  if (tot > 100) for (const L of levels) L.feed *= 100 / tot;
  levels.sort((a, b) => b.e - a.e);
  return { levels, ground: Math.max(0, 100 - Math.min(100, tot)) };
}

export interface Photon { E: number; dir: Vec3; tag: string }

export interface Emitter {
  key: SourceKey;
  scheme: Scheme;
  /** emit the photons of one decay */
  decay(rng: Rng, correlated: boolean): Photon[];
  /** expected photons per decay for each tag (from the tables) */
  lines: { tag: string; E: number; perDecay: number }[];
}

export function emitter(key: SourceKey): Emitter {
  const s = SCHEMES[key];
  const { levels } = buildLevels(s);
  const feedTot = levels.reduce((t, L) => t + L.feed, 0);
  const bpProb = s.betaPlus.reduce((t, b) => t + b.I, 0) / 100;
  const xr = s.xrays.filter((x) => x.e >= 10 && Math.abs(x.e - 511) > 1 && x.I > 0);
  const isCo60 = key === '60co';
  const lines = [
    ...s.gammas.filter((g) => g.I > 0).map((g) => ({ tag: `γ ${g.e}`, E: g.e, perDecay: g.I / 100 })),
    ...xr.map((x) => ({ tag: `X ${x.e}`, E: x.e, perDecay: x.I / 100 })),
    ...(bpProb > 0 ? [{ tag: 'annihilation 511', E: 510.99895, perDecay: 2 * bpProb }] : []),
  ];
  return {
    key, scheme: s, lines,
    decay(rng, correlated) {
      const out: Photon[] = [];
      // starting level
      let r = rng.next() * 100;
      let L: Level | undefined;
      if (r < feedTot) {
        for (const x of levels) { r -= x.feed; if (r < 0) { L = x; break; } }
        L ??= levels[levels.length - 1];
      }
      let prevDir: Vec3 | null = null;
      let prevWasCascadePhoton = false;
      while (L && L.out.length) {
        const wt = L.out.reduce((t, o) => t + o.w, 0);
        let q = rng.next() * wt;
        let pick = L.out[L.out.length - 1];
        for (const o of L.out) { q -= o.w; if (q < 0) { pick = o; break; } }
        const a = pick.g.alpha ?? 0;
        const photon = rng.next() * (1 + a) < 1;
        if (photon) {
          let dir: Vec3;
          if (correlated && isCo60 && prevDir && prevWasCascadePhoton) dir = rotateTo(prevDir, sampleCorrelatedCos(rng), rng);
          else dir = isotropic(rng);
          out.push({ E: pick.g.e, dir, tag: `γ ${pick.g.e}` });
          prevDir = dir;
          prevWasCascadePhoton = true;
        } else {
          prevWasCascadePhoton = false;
        }
        const to = pick.g.to;
        L = levels.find((x) => Math.abs(x.e - to) < LEVEL_TOL);
        if (L && L.e < LEVEL_TOL) break;
      }
      for (const x of xr) if (rng.next() * 100 < x.I) out.push({ E: x.e, dir: isotropic(rng), tag: `X ${x.e}` });
      if (bpProb > 0 && rng.next() < bpProb) {
        const d = isotropic(rng);
        out.push({ E: 510.99895, dir: d, tag: 'annihilation 511' });
        out.push({ E: 510.99895, dir: [-d[0], -d[1], -d[2]], tag: 'annihilation 511' });
      }
      return out;
    },
  };
}

/** Monoenergetic isotropic test source. */
export function monoEmitter(E: number): Pick<Emitter, 'decay'> {
  return { decay: (rng) => [{ E, dir: isotropic(rng), tag: `mono ${E}` }] };
}
