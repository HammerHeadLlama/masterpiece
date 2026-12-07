import type { Rng } from './rng';
import type { Material } from './attenuation';
import { sampleCos, scatteredEnergy } from './kn';
import { rotateTo } from './correlation';

export type Vec3 = [number, number, number];

/** Detector crystal: right cylinder, axis +z, front face z = 0, back face z = H. */
export interface Cylinder { R: number; H: number }

/** Path-length interval [t0, t1] (t ≥ 0) of the ray p + t·u inside the cylinder, or null. */
export function cylinderInterval(p: Vec3, u: Vec3, c: Cylinder): [number, number] | null {
  let t0 = 0, t1 = Infinity;
  // planes z = 0 and z = H
  if (Math.abs(u[2]) < 1e-15) {
    if (p[2] < 0 || p[2] > c.H) return null;
  } else {
    let a = (0 - p[2]) / u[2], b = (c.H - p[2]) / u[2];
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, b);
  }
  // side x² + y² = R²
  const A = u[0] * u[0] + u[1] * u[1];
  const B = 2 * (p[0] * u[0] + p[1] * u[1]);
  const C = p[0] * p[0] + p[1] * p[1] - c.R * c.R;
  if (A < 1e-15) {
    if (C > 0) return null;
  } else {
    const disc = B * B - 4 * A * C;
    if (disc <= 0) return null;
    const sq = Math.sqrt(disc);
    const a = (-B - sq) / (2 * A), b = (-B + sq) / (2 * A);
    t0 = Math.max(t0, a); t1 = Math.min(t1, b);
  }
  return t1 > t0 ? [t0, t1] : null;
}

export interface TrackOptions {
  /** Treat photoabsorption (and pair production) as absent: only Compton scattering. */
  photoOff?: boolean;
  /** Stop after this many interactions. */
  maxInteractions?: number;
}

export interface TrackResult {
  /** total energy deposited (keV) */
  dep: number;
  /** number of interactions */
  nInt: number;
  /** energy deposited at the first interaction (keV), 0 if none */
  first: number;
}

/**
 * Follow one photon through the crystal. Compton scattering uses Klein–Nishina
 * (free electrons). Everything else in μ_total (photoelectric, pair) is treated as
 * local full absorption — no fluorescence or annihilation escape.
 */
export function trackPhoton(p0: Vec3, u0: Vec3, E0: number, mat: Material, cyl: Cylinder, rng: Rng, opt: TrackOptions = {}): TrackResult {
  let p: Vec3 = [p0[0], p0[1], p0[2]];
  let u: Vec3 = [u0[0], u0[1], u0[2]];
  let E = E0;
  let dep = 0, nInt = 0, first = 0;
  const maxI = opt.maxInteractions ?? 1000;
  while (E > 1 && nInt < maxI) {
    const iv = cylinderInterval(p, u, cyl);
    if (!iv) break;
    const muC = mat.muCompton(E);
    const muT = opt.photoOff ? muC : Math.max(muC, mat.muTotal(E));
    const s = -Math.log(rng.nextOpen()) / muT;
    if (iv[0] + s >= iv[1]) break; // escapes
    const t = iv[0] + s;
    p = [p[0] + t * u[0], p[1] + t * u[1], p[2] + t * u[2]];
    nInt++;
    if (rng.next() * muT >= muC) {
      // absorbed
      dep += E;
      if (nInt === 1) first = E;
      E = 0;
      break;
    }
    const c = sampleCos(E, rng);
    const E2 = scatteredEnergy(E, c);
    dep += E - E2;
    if (nInt === 1) first = E - E2;
    E = E2;
    u = rotateTo(u, c, rng);
  }
  // residual energy below 1 keV is absorbed locally
  if (E > 0 && E <= 1 && nInt > 0) dep += E;
  return { dep, nInt, first };
}
