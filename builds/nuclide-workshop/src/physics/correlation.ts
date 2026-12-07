import type { Rng } from './rng';
import { choleskySolve } from './semf';

/** γγ directional correlation for a 4→2→0 cascade (pure E2–E2): W = 1 + a2 cos² + a4 cos⁴. */
export const A2_420 = 1 / 8;
export const A4_420 = 1 / 24;

export function W(c: number, a2 = A2_420, a4 = A4_420): number {
  const c2 = c * c;
  return 1 + a2 * c2 + a4 * c2 * c2;
}

/** Sample cosθ12 from W by rejection; W_max = W(±1) for positive coefficients. */
export function sampleCorrelatedCos(rng: Rng, a2 = A2_420, a4 = A4_420): number {
  const wmax = 1 + Math.max(0, a2) + Math.max(0, a4);
  for (;;) {
    const c = 2 * rng.next() - 1;
    if (rng.next() * wmax < W(c, a2, a4)) return c;
  }
}

/** Random unit vector making angle acos(c) with unit vector u. */
export function rotateTo(u: [number, number, number], c: number, rng: Rng): [number, number, number] {
  const s = Math.sqrt(Math.max(0, 1 - c * c));
  const phi = 2 * Math.PI * rng.next();
  // orthonormal basis (e1, e2) perpendicular to u
  const [ux, uy, uz] = u;
  let e1: [number, number, number];
  if (Math.abs(uz) < 0.9) {
    const n = Math.hypot(uy, ux);
    e1 = [-uy / n, ux / n, 0];
  } else {
    const n = Math.hypot(uz, uy);
    e1 = [0, -uz / n, uy / n];
  }
  const e2: [number, number, number] = [uy * e1[2] - uz * e1[1], uz * e1[0] - ux * e1[2], ux * e1[1] - uy * e1[0]];
  const cp = Math.cos(phi) * s, sp = Math.sin(phi) * s;
  return [c * ux + cp * e1[0] + sp * e2[0], c * uy + cp * e1[1] + sp * e2[1], c * uz + cp * e1[2] + sp * e2[2]];
}

export function isotropic(rng: Rng): [number, number, number] {
  const c = 2 * rng.next() - 1;
  const s = Math.sqrt(1 - c * c);
  const phi = 2 * Math.PI * rng.next();
  return [s * Math.cos(phi), s * Math.sin(phi), c];
}

/**
 * Weighted least-squares fit of N(c) = p0 (1 + a2 c² + a4 c⁴) to a histogram over [-1, 1].
 * Uses bin-averaged c² and c⁴ and Poisson weights from the fitted model's linear form.
 */
export function fitA2A4(counts: ArrayLike<number>): { a2: number; a4: number; sa2: number; sa4: number } {
  const nb = counts.length;
  const M = Array.from({ length: 3 }, () => new Float64Array(3));
  const v = new Float64Array(3);
  for (let i = 0; i < nb; i++) {
    const lo = -1 + (2 * i) / nb, hi = -1 + (2 * (i + 1)) / nb;
    const m2 = (hi ** 3 - lo ** 3) / 3 / (hi - lo);
    const m4 = (hi ** 5 - lo ** 5) / 5 / (hi - lo);
    const x = [1, m2, m4];
    const y = counts[i];
    const w = 1 / Math.max(1, y);
    for (let a = 0; a < 3; a++) {
      v[a] += w * x[a] * y;
      for (let b = 0; b < 3; b++) M[a][b] += w * x[a] * x[b];
    }
  }
  const p = choleskySolve(M, v);
  const cov = invert3(M);
  const [p0, p1, p2] = p;
  // a2 = p1/p0, a4 = p2/p0; first-order error propagation
  const g2 = [-p1 / (p0 * p0), 1 / p0, 0];
  const g4 = [-p2 / (p0 * p0), 0, 1 / p0];
  const q = (g: number[]) => {
    let s = 0;
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) s += g[a] * cov[a][b] * g[b];
    return Math.sqrt(s);
  };
  return { a2: p1 / p0, a4: p2 / p0, sa2: q(g2), sa4: q(g4) };
}

function invert3(M: Float64Array[]): number[][] {
  const [a, b, c] = [M[0][0], M[0][1], M[0][2]];
  const [d, e, f] = [M[1][0], M[1][1], M[1][2]];
  const [g, h, i] = [M[2][0], M[2][1], M[2][2]];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  return [
    [A / det, -(b * i - c * h) / det, (b * f - c * e) / det],
    [B / det, (a * i - c * g) / det, -(a * f - c * d) / det],
    [C / det, -(a * h - b * g) / det, (a * e - b * d) / det],
  ];
}
