import { material, type Material, type MaterialName } from './attenuation';
import type { Rng } from './rng';
import { trackPhoton, type Cylinder, type TrackOptions, type Vec3 } from './transport';
import type { Photon } from './source';

export interface DetectorSpec { name: string; material: MaterialName; cyl: Cylinder; fwhm(E: number): number }

const NAI_REF = 0.07 * 661.657; // 7 % FWHM at 662 keV, ∝ √E
const HPGE_B = (1.9 ** 2 - 1.0 ** 2) / (1332.492 - 122.0614);
const HPGE_A = 1.0 ** 2 - HPGE_B * 122.0614;

export const DETECTORS: Record<'nai' | 'hpge', DetectorSpec> = {
  nai: { name: 'NaI(Tl) 3″×3″', material: 'NaI', cyl: { R: 3.81, H: 7.62 }, fwhm: (E) => NAI_REF * Math.sqrt(E / 661.657) },
  hpge: { name: 'HPGe (coaxial)', material: 'Ge', cyl: { R: 3, H: 6 }, fwhm: (E) => Math.sqrt(Math.max(0, HPGE_A + HPGE_B * E)) },
};

export interface RunOptions extends TrackOptions {
  /** source distance from the front face along the axis (cm) */
  d: number;
  correlated: boolean;
  /** apply energy resolution */
  smear?: boolean;
}

export interface Simulator {
  mat: Material;
  spec: DetectorSpec;
  /** deposits (keV, before smearing) of one decay, summed over all its photons */
  event(photons: Photon[], rng: Rng, opt: RunOptions): number;
  smear(E: number, rng: Rng): number;
}

export function simulator(spec: DetectorSpec): Simulator {
  const mat = material(spec.material);
  return {
    mat, spec,
    event(photons, rng, opt) {
      const p0: Vec3 = [0, 0, -opt.d];
      let dep = 0;
      for (const ph of photons) dep += trackPhoton(p0, ph.dir, ph.E, mat, spec.cyl, rng, opt).dep;
      return dep;
    },
    smear(E, rng) {
      if (E <= 0) return 0;
      const s = spec.fwhm(E) / 2.3548200450309493;
      return E + s * rng.gauss();
    },
  };
}

/** Histogram helper: fixed-width bins from 0 to eMax. */
export class Hist {
  counts: Float64Array;
  constructor(public nb: number, public eMax: number) { this.counts = new Float64Array(nb); }
  fill(E: number, w = 1) {
    if (E <= 0) return;
    const i = Math.floor((E / this.eMax) * this.nb);
    if (i >= 0 && i < this.nb) this.counts[i] += w;
  }
  clear() { this.counts.fill(0); }
}
