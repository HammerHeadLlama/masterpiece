import type { Rng } from './rng';

/** electron rest energy, keV (CODATA 2018) */
export const MEC2 = 510.99895;
/** classical electron radius, cm (CODATA 2018) */
export const RE = 2.8179403262e-13;

/** Klein–Nishina dσ/dΩ (cm²/sr) at photon energy E (keV) and scattering cosine c. */
export function dSigmaDOmega(E: number, c: number): number {
  const k = E / MEC2;
  const r = 1 / (1 + k * (1 - c));
  return 0.5 * RE * RE * r * r * (r + 1 / r - (1 - c * c));
}

/** Closed-form total Klein–Nishina cross-section per electron (cm²). */
export function sigmaKN(E: number): number {
  const k = E / MEC2;
  const l = Math.log1p(2 * k);
  const t1 = ((1 + k) / (k * k)) * ((2 * (1 + k)) / (1 + 2 * k) - l / k);
  const t2 = l / (2 * k);
  const t3 = (1 + 3 * k) / ((1 + 2 * k) * (1 + 2 * k));
  return 2 * Math.PI * RE * RE * (t1 + t2 - t3);
}

/** Simpson integral of dσ/dΩ over the sphere, for checking sigmaKN. */
export function sigmaKNNumeric(E: number, panels = 20000): number {
  const h = 2 / panels;
  let s = dSigmaDOmega(E, -1) + dSigmaDOmega(E, 1);
  for (let i = 1; i < panels; i++) s += (i % 2 ? 4 : 2) * dSigmaDOmega(E, -1 + i * h);
  return 2 * Math.PI * (s * h) / 3;
}

/** Scattered photon energy (keV). */
export function scatteredEnergy(E: number, c: number): number {
  return E / (1 + (E / MEC2) * (1 - c));
}
/** Compton edge: maximum electron energy (keV). */
export function comptonEdge(E: number): number {
  const a = (2 * E) / MEC2;
  return (E * a) / (1 + a);
}
/** Backscatter peak: photon energy after 180° scattering (keV). */
export function backscatterPeak(E: number): number {
  return E / (1 + (2 * E) / MEC2);
}

/**
 * Sample cosθ from the KN distribution by rejection on uniform cosθ.
 * Acceptance weight w = 0.5·r²·(r + 1/r − sin²θ) ≤ 1 (equality at θ = 0).
 */
export function sampleCos(E: number, rng: Rng): number {
  const k = E / MEC2;
  for (;;) {
    const c = 2 * rng.next() - 1;
    const r = 1 / (1 + k * (1 - c));
    const w = 0.5 * r * r * (r + 1 / r - (1 - c * c));
    if (rng.next() < w) return c;
  }
}

/** KN distribution of the recoil-electron kinetic energy T (keV), per keV, cm². */
export function dSigmaDT(E: number, T: number): number {
  const k = E / MEC2;
  const s = T / E;
  if (s < 0 || T > comptonEdge(E)) return 0;
  const a = (Math.PI * RE * RE) / (MEC2 * k * k);
  return a * (2 + (s * s) / (k * k * (1 - s) * (1 - s)) + (s / (1 - s)) * (s - 2 / k));
}

/** Simpson integral of f on [a, b] with an even number of panels. */
export function simpson(f: (x: number) => number, a: number, b: number, panels = 200): number {
  const h = (b - a) / panels;
  let s = f(a) + f(b);
  for (let i = 1; i < panels; i++) s += (i % 2 ? 4 : 2) * f(a + i * h);
  return (s * h) / 3;
}
