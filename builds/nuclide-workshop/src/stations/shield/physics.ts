// Shield station physics: a Pb slab between a point source and the 3″×3″ NaI crystal, and an optional Pb wall
// behind the source. Photons are tracked through the lead with the same model as the crystal (NIST μ_total,
// Klein–Nishina Compton on free electrons, the rest of μ_total absorbed locally) plus Pb K fluorescence;
// a photon that reaches the crystal is handed to trackPhoton and does not come back.
import { absorptionEdge, material } from '../../physics/attenuation';
import { DETECTORS, Hist } from '../../physics/detector';
import { isotropic, rotateTo } from '../../physics/correlation';
import { MEC2, sampleCos, scatteredEnergy } from '../../physics/kn';
import { netArea, type Area } from '../../physics/peakarea';
import type { Rng } from '../../physics/rng';
import { cylinderInterval, trackPhoton, type Vec3 } from '../../physics/transport';

export const PB = material('Pb');
const NAI = material('NaI');
export const CRYSTAL = DETECTORS.nai;

/** Geometry (cm). Axis +z towards the detector; crystal front face at z = 0. */
export const GEOM = {
  /** source on the axis at z = −D */
  D: 10,
  /** slab downstream face at z = −GAP; it grows towards the source */
  GAP: 1,
  /** slab radius */
  RS: 10,
  /** wall: near face WG behind the source, thickness WT, radius RW */
  WG: 2, WT: 5, RW: 15,
  /** largest slab thickness offered (it must leave room for the source) */
  XMAX: 5,
} as const;

/** Pb K edge and jump ratio, read from the NIST table (the energy that repeats with a jump in μ/ρ). */
export const K_EDGE = absorptionEdge('Pb', 50);
/** Share of photo-like absorptions above the edge that take a K electron: 1 − 1/r_K. */
export const P_K = 1 - 1 / K_EDGE.jump;
/**
 * Literature values, not in the committed raw data (documented in stations/shield/SPEC.md):
 * K fluorescence yield ω_K of Pb and the K x-ray lines with relative intensities
 * (Kα1, Kα2, and the Kβ group summed at its weighted energy).
 */
export const OMEGA_K = 0.96;
export const K_LINES: { E: number; rel: number; name: string }[] = [
  { E: 74.969, rel: 100, name: 'Kα1' },
  { E: 72.805, rel: 59.8, name: 'Kα2' },
  { E: 84.94, rel: 34.6, name: 'Kβ' },
];
const K_REL = K_LINES.reduce((t, l) => t + l.rel, 0);
/** Intensity-weighted Pb K x-ray energy (where the unresolved NaI peak sits). */
export const K_MEAN = K_LINES.reduce((t, l) => t + l.E * l.rel, 0) / K_REL;

export interface Setup { x: number; wall: boolean }
interface Region { R: number; z0: number; z1: number }

export function regions(s: Setup): Region[] {
  const r: Region[] = [];
  if (s.x > 0) r.push({ R: GEOM.RS, z0: -GEOM.GAP - s.x, z1: -GEOM.GAP });
  if (s.wall) r.push({ R: GEOM.RW, z0: -GEOM.D - GEOM.WG - GEOM.WT, z1: -GEOM.D - GEOM.WG });
  return r;
}

function regionInterval(p: Vec3, u: Vec3, g: Region): [number, number] | null {
  return cylinderInterval([p[0], p[1], p[2] - g.z0], u, { R: g.R, H: g.z1 - g.z0 });
}

export interface PhotonResult {
  /** energy deposited in the crystal (keV, before smearing), summed over the photon and its fluorescence */
  dep: number;
  /** interactions in lead along the way (all branches) */
  nPb: number;
  /** the primary reached the crystal without touching lead */
  uncollided: boolean;
}

/** Follow one photon from the source until everything it made is absorbed, escapes or reaches the crystal. */
export function trackShield(E0: number, u0: Vec3, s: Setup, rng: Rng, opt: { stopAtCrystal?: boolean } = {}): PhotonResult {
  const regs = regions(s);
  const stack: { p: Vec3; u: Vec3; E: number; primary: boolean }[] = [{ p: [0, 0, -GEOM.D], u: u0, E: E0, primary: true }];
  let dep = 0, nPb = 0, uncollided = false;
  while (stack.length) {
    const item = stack.pop()!;
    let { p, u, E } = item;
    let touched = false;
    while (E > 1) {
      let best: [number, number] | null = null;
      for (const g of regs) {
        const iv = regionInterval(p, u, g);
        if (iv && (!best || iv[0] < best[0])) best = iv;
      }
      const det = cylinderInterval(p, u, CRYSTAL.cyl);
      if (det && (!best || det[0] < best[0])) {
        if (item.primary && !touched) uncollided = true;
        if (!opt.stopAtCrystal) dep += trackPhoton(p, u, E, NAI, CRYSTAL.cyl, rng).dep;
        break;
      }
      if (!best) break;
      const muT = Math.max(PB.muTotal(E), PB.muCompton(E));
      const muC = PB.muCompton(E);
      const step = -Math.log(rng.nextOpen()) / muT;
      if (best[0] + step >= best[1]) {
        const t = best[1] + 1e-9;
        p = [p[0] + t * u[0], p[1] + t * u[1], p[2] + t * u[2]];
        continue;
      }
      const t = best[0] + step;
      p = [p[0] + t * u[0], p[1] + t * u[1], p[2] + t * u[2]];
      nPb++;
      touched = true;
      if (rng.next() * muT >= muC) {
        // photo-like absorption; above the K edge a K vacancy fluoresces with ω_K
        if (E > K_EDGE.E && rng.next() < P_K && rng.next() < OMEGA_K) {
          let q = rng.next() * K_REL;
          let line = K_LINES[K_LINES.length - 1];
          for (const l of K_LINES) { q -= l.rel; if (q < 0) { line = l; break; } }
          stack.push({ p, u: isotropic(rng), E: line.E, primary: false });
        }
        break;
      }
      const c = sampleCos(E, rng);
      E = scatteredEnergy(E, c);
      u = rotateTo(u, c, rng);
    }
  }
  return { dep, nPb, uncollided };
}

// ---------- stratified emission ----------
// Every photon that can reach lead or the crystal starts inside one of two cones around the axis:
// forward (holds the whole slab, and the crystal inside it) and backward (holds the whole wall). A photon outside
// both reaches nothing, so sampling each cone uniformly with weight = its solid-angle share is exact and wastes nothing.
export const COS_FWD = (GEOM.D - GEOM.GAP - GEOM.XMAX) / Math.hypot(GEOM.D - GEOM.GAP - GEOM.XMAX, GEOM.RS);
export const COS_BACK = -GEOM.WG / Math.hypot(GEOM.WG, GEOM.RW);
export const FRAC_FWD = (1 - COS_FWD) / 2;
export const FRAC_BACK = (1 + COS_BACK) / 2;

/** Forward cone that holds a slab of thickness x exactly (narrower than COS_FWD for thin slabs). */
export function cosSlab(x: number): number {
  const d = GEOM.D - GEOM.GAP - x;
  return d / Math.hypot(d, GEOM.RS);
}

export function coneDir(fwd: boolean, rng: Rng, cosFwd = COS_FWD): Vec3 {
  const c = fwd ? cosFwd + (1 - cosFwd) * rng.next() : -1 + (1 + COS_BACK) * rng.next();
  const sn = Math.sqrt(Math.max(0, 1 - c * c));
  const ph = 2 * Math.PI * rng.next();
  return [sn * Math.cos(ph), sn * Math.sin(ph), c];
}

export function smear(E: number, rng: Rng): number {
  return E + (CRYSTAL.fwhm(E) / 2.3548200450309493) * rng.gauss();
}

/** Photon energies of a source and how many of each per decay (singles: no coincidence summing). */
export interface Line { E: number; perDecay: number }

export const EMAX = 1500;
export const NB = 600;
export const KEV_PER_CH = EMAX / NB;

export interface Stratum {
  /** smeared pulse-height counts, one entry per simulated photon that deposited */
  h: Hist;
  /** photons simulated */
  n: number;
  /** decays this stratum stands for: n / (cone share × photons per decay) */
  decays: number;
}

/** Sample photons of the given lines into one cone and histogram the smeared deposits. */
export function runStratum(
  lines: Line[], s: Setup, fwd: boolean, n: number, rng: Rng,
  w?: { h: Hist; h2: Hist; x: number }, cosFwd = COS_FWD,
): Stratum {
  const h = new Hist(NB, EMAX);
  const tot = lines.reduce((t, l) => t + l.perDecay, 0);
  for (let i = 0; i < n; i++) {
    let q = rng.next() * tot;
    let line = lines[lines.length - 1];
    for (const l of lines) { q -= l.perDecay; if (q < 0) { line = l; break; } }
    const u = coneDir(fwd, rng, cosFwd);
    const r = trackShield(line.E, u, s, rng);
    if (r.dep <= 0) continue;
    const e = smear(r.dep, rng);
    h.fill(e);
    if (w) {
      // narrow-beam weighting of a no-lead event: chance the same photon crosses slab x uncollided
      const k = Math.exp((-PB.muTotal(line.E) * w.x) / u[2]);
      w.h.fill(e, k);
      w.h2.fill(e, k * k);
    }
  }
  return { h, n, decays: n / ((fwd ? (1 - cosFwd) / 2 : FRAC_BACK) * tot) };
}

/** Net area with σ for a weighted histogram: counts from Σw, variance from Σw². */
export function weightedArea(h: Hist, h2: Hist, E: number): Area | null {
  const a = netArea(h.counts, KEV_PER_CH, E, CRYSTAL.fwhm);
  const b = netArea(h2.counts, KEV_PER_CH, E, CRYSTAL.fwhm);
  if (!a || !b) return null;
  return { ...a, sig: b.sig };
}

// ---------- narrow beam ----------

/** Pencil beam along the axis through slab x: fraction that reaches the crystal face with no interaction in lead. */
export function narrowBeam(E: number, x: number, n: number, rng: Rng): { T: number; sigma: number } {
  let k = 0;
  for (let i = 0; i < n; i++) if (trackShield(E, [0, 0, 1], { x, wall: false }, rng, { stopAtCrystal: true }).uncollided) k++;
  const T = k / n;
  return { T, sigma: Math.sqrt(Math.max(T * (1 - T), 1 / n) / n) };
}

/** Weighted least-squares fit of ln T = −μx through the origin; HVL = ln2/μ. */
export function fitHVL(pts: { x: number; T: number; sigma: number }[]): { mu: number; sMu: number; hvl: number; sHvl: number } {
  let sxx = 0, sxy = 0;
  for (const p of pts) {
    const w = (p.T / p.sigma) ** 2; // σ(ln T) = σ_T / T
    sxx += w * p.x * p.x;
    sxy += w * p.x * Math.log(p.T);
  }
  const mu = -sxy / sxx, sMu = 1 / Math.sqrt(sxx);
  const hvl = Math.LN2 / mu;
  return { mu, sMu, hvl, sHvl: (hvl * sMu) / mu };
}

// ---------- scatter kinematics ----------
export function scatterAt(E: number, deg: number): number {
  return E / (1 + (E / MEC2) * (1 - Math.cos((deg * Math.PI) / 180)));
}

/** Highest point of a histogram between lo and hi keV after a 5-channel running mean. */
export function bumpPeak(h: Hist, lo: number, hi: number): number {
  const c = h.counts;
  const i0 = Math.floor(lo / KEV_PER_CH), i1 = Math.floor(hi / KEV_PER_CH);
  let best = i0, bv = -Infinity;
  for (let i = i0; i <= i1; i++) {
    let s = 0;
    for (let j = i - 2; j <= i + 2; j++) s += c[j] ?? 0;
    if (s > bv) { bv = s; best = i; }
  }
  return (best + 0.5) * KEV_PER_CH;
}

/** Background-subtracted centroid between lo and hi keV (straight line through 3-channel averages at each end). */
export function centroid(h: Hist, lo: number, hi: number): number {
  const c = h.counts;
  const i0 = Math.floor(lo / KEV_PER_CH), i1 = Math.floor(hi / KEV_PER_CH);
  const a = (c[i0] + c[i0 + 1] + c[i0 + 2]) / 3, b = (c[i1 - 2] + c[i1 - 1] + c[i1]) / 3;
  let s = 0, se = 0;
  for (let i = i0; i <= i1; i++) {
    const bg = a + ((b - a) * (i - i0)) / (i1 - i0);
    const v = c[i] - bg;
    s += v;
    se += v * (i + 0.5) * KEV_PER_CH;
  }
  return se / s;
}
