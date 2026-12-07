// Net photopeak area from a pulse-height histogram by sideband background subtraction.

/** Window half-width in units of FWHM. Narrow enough that a 3″ NaI keeps both Co-60 sidebands clear. */
export const WIN = 0.6;
const FWHM_PER_SIGMA = 2 * Math.sqrt(2 * Math.LN2);

export interface Area {
  net: number; sig: number; gross: number;
  /** Gaussian shares of the peak inside the window and inside the sidebands used */
  fWin: number; fSide: number;
}

/**
 * Photopeak area P from the counts G in ±WIN·FWHM and B in sidebands of half the window width on each side,
 * for a Gaussian peak on a flat background: G = P·fWin + b·w and B = P·fSide + b·wSide, so
 * P = (G − kB) / (fWin − k·fSide) with k = w / wSide. The sidebands sit close to the peak, so fSide
 * (the Gaussian tail inside them) matters. A sideband that would reach a neighbouring peak (its ±1 FWHM) is dropped.
 * Returns null when the window itself overlaps a neighbour (blended) or no sideband is usable.
 */
export function netArea(
  counts: ArrayLike<number>, kevPerCh: number, E: number,
  fwhm: (e: number) => number, neighbours: number[] = [],
): Area | null {
  const fw = (e: number) => Math.max(1.5, fwhm(e));
  const half = WIN * fw(E);
  const others = neighbours.filter((q) => Math.abs(q - E) > 0.5);
  const reaches = (a: number, b: number) => others.some((q) => q + fw(q) > a && q - fw(q) < b);
  if (reaches(E - half, E + half)) return null;
  const NB = counts.length;
  const ch = (e: number) => Math.round(e / kevPerCh);
  const lo = ch(E - half), hi = ch(E + half);
  const w = hi - lo + 1;
  const sw = Math.max(2, Math.round(w / 2));
  const useL = lo - sw >= 0 && !reaches((lo - sw) * kevPerCh, E - half);
  const useR = hi + sw < NB && !reaches(E + half, (hi + sw) * kevPerCh);
  if (!useL && !useR) return null;
  let G = 0, B = 0;
  for (let i = lo; i <= hi; i++) G += counts[i];
  if (useL) for (let i = lo - sw; i < lo; i++) B += counts[i];
  if (useR) for (let i = hi + 1; i <= hi + sw; i++) B += counts[i];
  const k = w / ((useL ? sw : 0) + (useR ? sw : 0));
  const s = fwhm(E) / FWHM_PER_SIGMA;
  const share = (c0: number, c1: number) => // Gaussian share in channels c0..c1 inclusive (channel i = [i, i+1)·kevPerCh)
    0.5 * (erf((((c1 + 1) * kevPerCh) - E) / (s * Math.SQRT2)) - erf(((c0 * kevPerCh) - E) / (s * Math.SQRT2)));
  const fWin = share(lo, hi);
  const fSide = (useL ? share(lo - sw, lo - 1) : 0) + (useR ? share(hi + 1, hi + sw) : 0);
  const den = fWin - k * fSide;
  return { net: (G - k * B) / den, sig: Math.sqrt(G + k * k * B) / den, gross: G, fWin, fSide };
}

/** Abramowitz & Stegun 7.1.26, |error| < 1.5e-7 */
export function erf(x: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return x < 0 ? -y : y;
}
