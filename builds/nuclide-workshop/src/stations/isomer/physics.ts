// Isomer station: Weisskopf single-particle estimates, hindrance of the measured isomers, and an
// exact-event Monte Carlo of an isomer sample (decay time, branch, γ or conversion electron).
import schemesRaw from '../../data/schemes.json';
import type { Rng } from '../../physics/rng';

export interface Transition { e: number; I: number; dI: number | null; from: number; to: number; alpha: number; mult: string }
export interface Isomer {
  key: string; name: string; z: number; n: number; level: number; hlSec: number; jp: string; groundJp: string;
  itFrac: number; out: Transition[]; below: Transition[];
  /** β feeding of the isomeric level per 100 parent decays (Ba-137m only: the record's parent is Cs-137). */
  feed?: { I: number; dI: number };
}
export const ISOMERS = (schemesRaw as unknown as { isomers: Isomer[] }).isomers;
export const isomerByKey = (k: string) => ISOMERS.find((i) => i.key === k)!;

// CODATA 2018 / PDG constants
export const HBARC = 197.3269804;          // MeV fm
export const ALPHA_FS = 1 / 137.035999084; // fine-structure constant
export const C_FM = 2.99792458e23;         // speed of light, fm/s
export const MP = 938.27208816;            // proton mass, MeV
export const R0 = 1.2;                     // fm, R = R0 A^(1/3)

export type Kind = 'E' | 'M';
const dfact = (n: number) => { let r = 1; for (; n > 1; n -= 2) r *= n; return r; };

/**
 * Weisskopf single-particle rate (s⁻¹) for a γ transition of energy E (MeV), multipolarity kind L,
 * mass number A (Blatt & Weisskopf; uniform nucleus of radius R = R0 A^⅓):
 *   λ(EL) = 2(L+1)/(L[(2L+1)!!]²) · α c (E/ħc)^(2L+1) · (3/(L+3))² R^(2L)
 *   λ(ML) = 2(L+1)/(L[(2L+1)!!]²) · α c (E/ħc)^(2L+1) · 10 (ħ/m_p c)² (3/(L+2))² R^(2L−2)
 */
export function weisskopfRate(kind: Kind, L: number, eMeV: number, A: number): number {
  const R = R0 * Math.cbrt(A);
  const pre = (2 * (L + 1)) / (L * dfact(2 * L + 1) ** 2) * ALPHA_FS * C_FM * (eMeV / HBARC) ** (2 * L + 1);
  if (kind === 'E') return pre * (3 / (L + 3)) ** 2 * R ** (2 * L);
  return pre * 10 * (HBARC / MP) ** 2 * (3 / (L + 2)) ** 2 * R ** (2 * L - 2);
}
export const weisskopfHalfLife = (kind: Kind, L: number, eMeV: number, A: number) => Math.LN2 / weisskopfRate(kind, L, eMeV, A);

/** Lowest multipole of an ENSDF multipolarity string: 'M3+(E4)' → M3, '[E5]' → E5, 'M1+E2' → M1. */
export function parseMult(m: string): { kind: Kind; L: number } | null {
  const x = /([EM])(\d)/.exec(m);
  return x ? { kind: x[1] as Kind, L: Number(x[2]) } : null;
}

/** Photons per decay of the isomer for one transition (intensities are per 100 decays of the record's parent). */
export function photonsPerDecay(iso: Isomer, t: Transition): number {
  return iso.feed ? t.I / iso.feed.I : t.I / 100;
}

export interface Hindrance { t: Transition; kind: Kind; L: number; tGamma: number; tW: number; logF: number }
/** Partial γ half-life T½,γ = T½ / (photons per isomer decay), Weisskopf T½,W and hindrance F = T½,γ/T½,W. */
export function hindrance(iso: Isomer, t: Transition): Hindrance | null {
  const m = parseMult(t.mult);
  if (!m) return null;
  const tGamma = iso.hlSec / photonsPerDecay(iso, t);
  const tW = weisskopfHalfLife(m.kind, m.L, t.e / 1000, iso.z + iso.n);
  return { t, ...m, tGamma, tW, logF: Math.log10(tGamma / tW) };
}

/** α of Cs-137 → Ba-137m from intensities: I_γ/I_feed = 1/(1+α). Returns α and its 1σ from the quoted uncertainties. */
export function alphaFromIntensities(iso: Isomer): { alpha: number; sigma: number } {
  const t = iso.out[0], f = iso.feed!;
  const r = t.I / f.I;
  const sr = r * Math.hypot((t.dI ?? 0) / t.I, f.dI / f.I);
  return { alpha: 1 / r - 1, sigma: sr / (r * r) };
}

// ---------- exact-event Monte Carlo ----------
export interface Emission { e: number; gamma: boolean } // gamma false: conversion electron
export interface DecayEvent { t: number; branch: 'IT' | 'other'; lines: Emission[] }

interface Choice { t: Transition | null; w: number }
/**
 * One isomer decay: exponential time t = −τ ln U with U in (0,1] (IEEE-exact uniform from 32 integer bits),
 * branch chosen with weights I(1+α) of the transitions leaving the level (plus the non-IT branch for parent
 * isomers), then γ with probability 1/(1+α) else conversion electron, continuing down the IT cascade.
 */
export class IsomerMC {
  private tau: number;
  private top: Choice[];
  private topW: number;
  constructor(readonly iso: Isomer, private rng: Rng) {
    this.tau = iso.hlSec / Math.LN2;
    this.top = iso.out.map((t) => ({ t, w: t.I * (1 + t.alpha) }));
    if (!iso.feed) this.top.push({ t: null, w: (1 - iso.itFrac) * 100 });
    this.topW = this.top.reduce((s, c) => s + c.w, 0);
  }
  private pick(cs: Choice[], tot: number): Transition | null {
    let u = this.rng.next() * tot;
    for (const c of cs) { if (u < c.w) return c.t; u -= c.w; }
    return cs[cs.length - 1].t;
  }
  decay(): DecayEvent {
    const t = -this.tau * Math.log(this.rng.nextOpen());
    const lines: Emission[] = [];
    let tr = this.pick(this.top, this.topW);
    if (!tr) return { t, branch: 'other', lines };
    for (;;) {
      lines.push({ e: tr.e, gamma: this.rng.next() * (1 + tr.alpha) < 1 });
      const from = tr.to;
      if (from <= 0) break;
      const next = this.iso.below.filter((b) => Math.abs(b.from - from) < 0.1).map((b) => ({ t: b, w: b.I * (1 + b.alpha) }));
      if (!next.length) break;
      tr = this.pick(next, next.reduce((s, c) => s + c.w, 0));
      if (!tr) break;
    }
    return { t, branch: 'IT', lines };
  }
}

/** Exponential maximum-likelihood fit of complete decay times: T½ = ln2 · mean(t), σ = T½/√N. */
export function fitHalfLife(times: ArrayLike<number>): { t: number; sigma: number } {
  let s = 0;
  for (let i = 0; i < times.length; i++) s += times[i];
  const t = (Math.LN2 * s) / times.length;
  return { t, sigma: t / Math.sqrt(times.length) };
}

/** Model expectation of photons of energy e (keV, ±0.5) per isomer decay, from the same weights the MC uses. */
export function expectedPhotons(iso: Isomer, e: number): number {
  const top = iso.out.map((t) => ({ t, w: t.I * (1 + t.alpha) }));
  const tot = top.reduce((s, c) => s + c.w, 0) + (iso.feed ? 0 : (1 - iso.itFrac) * 100);
  const walk = (t: Transition, p: number): number => {
    let s = Math.abs(t.e - e) < 0.5 ? p / (1 + t.alpha) : 0;
    const next = iso.below.filter((b) => Math.abs(b.from - t.to) < 0.1);
    const nw = next.reduce((a, b) => a + b.I * (1 + b.alpha), 0);
    if (t.to > 0) for (const b of next) s += walk(b, (p * b.I * (1 + b.alpha)) / nw);
    return s;
  };
  let s = 0;
  for (const c of top) s += walk(c.t, c.w / tot);
  return s;
}
