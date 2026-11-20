// Observables and the analytic results the simulation is checked against.
// Units: sigma = 1, m = 1. L is the box side, W = L - sigma the side of the
// square the centres live in.
import { SIGMA } from './gas';

const MASS = 1;

/**
 * Coarse-grained (plug-in) entropy S = -sum p_k ln p_k over side x side equal
 * cells of the centre square [lo, lo + W]^2, p_k = n_k / N.
 */
export function cellEntropy(px: ArrayLike<number>, py: ArrayLike<number>, lo: number, W: number, side = 8): number {
  const N = px.length;
  const counts = new Int32Array(side * side);
  const scale = side / W;
  for (let i = 0; i < N; i++) {
    let cx = Math.floor((px[i] - lo) * scale);
    let cy = Math.floor((py[i] - lo) * scale);
    // A centre exactly on the far wall, or a roundoff hair outside, belongs to the edge cell.
    if (cx < 0) cx = 0;
    else if (cx >= side) cx = side - 1;
    if (cy < 0) cy = 0;
    else if (cy >= side) cy = side - 1;
    counts[cy * side + cx]++;
  }
  let s = 0;
  for (let k = 0; k < counts.length; k++) {
    if (counts[k] === 0) continue;
    const p = counts[k] / N;
    s -= p * Math.log(p);
  }
  return s;
}

/**
 * Exact mean of the plug-in entropy for N independent uniform points in M cells:
 * S_ideal = -M sum_{k=1}^{N} Binom(k; N, 1/M) (k/N) ln(k/N).
 * The binomial pmf is built recursively in log space so nothing underflows.
 */
export function sIdeal(N: number, M: number): number {
  if (M <= 1 || N <= 1) return 0;
  const p = 1 / M;
  const logRatio = Math.log(p) - Math.log1p(-p);
  let logPmf = N * Math.log1p(-p); // k = 0
  let s = 0;
  for (let k = 1; k <= N; k++) {
    logPmf += Math.log(N - k + 1) - Math.log(k) + logRatio;
    const f = k / N;
    s += Math.exp(logPmf) * f * Math.log(f);
  }
  return -M * s + 0; // + 0 turns -0 into +0
}

/** kappa = <v^4> / <v^2>^2 over the disks. 1 for equal speeds, 2N/(N+1) microcanonical. */
export function kurtosisRatio(vx: ArrayLike<number>, vy: ArrayLike<number>): number {
  const N = vx.length;
  let s2 = 0;
  let s4 = 0;
  for (let i = 0; i < N; i++) {
    const v2 = vx[i] * vx[i] + vy[i] * vy[i];
    s2 += v2;
    s4 += v2 * v2;
  }
  return (N * s4) / (s2 * s2);
}

/** Microcanonical limit of kappa: |v_i|^2 / sum |v|^2 ~ Beta(1, N - 1). */
export function kappaMicrocanonical(N: number): number {
  return (2 * N) / (N + 1);
}

/** kT = E / N for two quadratic degrees of freedom per disk. */
export function temperature(vx: ArrayLike<number>, vy: ArrayLike<number>): number {
  const N = vx.length;
  let s = 0;
  for (let i = 0; i < N; i++) s += vx[i] * vx[i] + vy[i] * vy[i];
  return (0.5 * MASS * s) / N;
}

/** eta = N pi sigma^2 / (4 L^2). */
export function packingFraction(N: number, L: number): number {
  return (N * Math.PI * SIGMA * SIGMA) / (4 * L * L);
}

/** Henderson contact value of the pair distribution for hard disks. */
export function chiHenderson(eta: number): number {
  return (1 - (7 * eta) / 16) / ((1 - eta) * (1 - eta));
}

/** Virial equation of state for hard disks: Z = 1 + 2 eta chi. */
export function zVirial(eta: number): number {
  return 1 + 2 * eta * chiHenderson(eta);
}

/**
 * Wall correction to the pair-distance density at contact: two uniform points in a
 * square of side W have density (2r/W^2)(pi - 4r/W + r^2/W^2); divided by 2 pi r / W^2 at r = sigma.
 */
export function wallFactor(W: number): number {
  return 1 - (4 * SIGMA) / (Math.PI * W) + (SIGMA * SIGMA) / (Math.PI * W * W);
}

/** Enskog collision frequency per disk, with the wall correction. */
export function enskogRate(N: number, W: number, kT: number, eta: number): number {
  return ((2 * (N - 1)) / (W * W)) * SIGMA * chiHenderson(eta) * Math.sqrt((Math.PI * kT) / MASS) * wallFactor(W);
}

/** Pressure from wall impulse over time dt on the four walls of the centre square, and Z = P W^2 / (N kT). */
export function compressibilityFromWalls(impulse: number, dt: number, W: number, N: number, kT: number): number {
  const P = impulse / (dt * 4 * W);
  return (P * W * W) / (N * kT);
}

/** Reduced compressibility S0 = kT (dn/dP)_T = 1 / (Z + eta dZ/deta), from the virial Z. */
export function compressibilityS0(eta: number): number {
  const a = 7 / 16;
  const chi = chiHenderson(eta);
  const dChi = (2 - a - a * eta) / Math.pow(1 - eta, 3);
  const Z = 1 + 2 * eta * chi;
  const dZ = 2 * chi + 2 * eta * dChi;
  return 1 / (Z + eta * dZ);
}

/** First-order shift of the mean plug-in entropy above S_ideal from excluded volume. */
export function excludedVolumeShift(N: number, M: number, eta: number): number {
  return ((1 - compressibilityS0(eta)) * (M - 1)) / (2 * N);
}
