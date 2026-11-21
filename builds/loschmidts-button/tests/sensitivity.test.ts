import { describe, expect, it } from 'vitest';
import { ForwardTape, horizon, linearFit, nudgeDirections } from '../src/reversal';
import { equilibrium, N_DISKS } from '../src/setup';

const SEEDS = Array.from({ length: 16 }, (_, i) => i + 1);
const EPS = [1e-10, 1e-8, 1e-6, 1e-4];
const X = EPS.map((e) => Math.log10(1 / e)); // decades
const T_REV = 80; // backward: run 80, then reverse
const T_FWD_MAX = 60; // forward twins: run at most 60
const THRESHOLD = 0.1;
const X_ULP = 46 * Math.log10(2); // eps = 2^-46: one ulp of a position near x = 64

interface SeedResult {
  tStar: number[]; // forward horizon per EPS
  sStar: number[]; // backward horizon per EPS
  s0: number; // backward horizon with no nudge
  nu: number; // collisions per disk per unit time on the forward run
}

function runSeed(seed: number): SeedResult {
  const base = equilibrium(seed).clone(0);
  const N = base.N;
  const { ux, uy } = nudgeDirections(seed, N);

  // Forward reference path: twin A, and the film the backward runs are compared against.
  const fwd = base.clone();
  const tape = new ForwardTape(N, 1);
  tape.recordUpTo(fwd, T_REV);
  const nu = fwd.collisionsPerDisk() / T_REV;

  const px = new Float64Array(N);
  const py = new Float64Array(N);

  const tStar = EPS.map((eps) => {
    const b = base.clone();
    b.nudge(eps, ux, uy);
    const s: number[] = [];
    const d: number[] = [];
    for (let k = 0; k <= T_FWD_MAX; k++) {
      b.runUntil(k);
      b.positionsAt(k, px, py);
      s.push(k);
      d.push(tape.compare(k, px, py));
      if (d[k] > THRESHOLD) break;
    }
    return horizon(s, d, THRESHOLD);
  });

  const back = (eps: number): number => {
    const g = fwd.clone();
    g.reverseAt(T_REV, eps, ux, uy);
    const s: number[] = [];
    const d: number[] = [];
    for (let k = 0; k <= T_REV; k++) {
      const t = T_REV + k;
      g.runUntil(t);
      g.positionsAt(t, px, py);
      s.push(k);
      d.push(tape.compare(T_REV - k, px, py));
      if (d[k] > THRESHOLD) break;
    }
    return horizon(s, d, THRESHOLD);
  };

  return { tStar, sStar: EPS.map(back), s0: back(0), nu };
}

let cache: SeedResult[] | undefined;
function results(): SeedResult[] {
  cache ??= SEEDS.map(runSeed);
  return cache;
}

function mean(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

function fits(rs: SeedResult[]) {
  const tMean = EPS.map((_, j) => mean(rs.map((r) => r.tStar[j])));
  const sMean = EPS.map((_, j) => mean(rs.map((r) => r.sStar[j])));
  return { tMean, sMean, fwd: linearFit(X, tMean), back: linearFit(X, sMean) };
}

describe('Gate 10: sensitivity law (16 equilibrium seeds)', () => {
  it('(a) seed-mean t* and s* are linear in ln(1/eps), R^2 > 0.99', { timeout: 120_000 }, () => {
    const rs = results();
    const f = fits(rs);
    const nu = mean(rs.map((r) => r.nu));
    console.log(`[gate10] eps = ${EPS.join(', ')}`);
    console.log(`[gate10] forward  t* = ${f.tMean.map((v) => v.toFixed(2)).join(', ')}; R^2 = ${f.fwd.r2.toFixed(5)}`);
    console.log(`[gate10] backward s* = ${f.sMean.map((v) => v.toFixed(2)).join(', ')}; R^2 = ${f.back.r2.toFixed(5)}`);
    console.log(
      `[gate10] slope: forward ${f.fwd.slope.toFixed(3)}, backward ${f.back.slope.toFixed(3)} time per decade; ` +
        `x nu = ${nu.toFixed(5)}: forward ${(f.fwd.slope * nu).toFixed(4)}, backward ${(f.back.slope * nu).toFixed(4)} collisions per disk per decade`,
    );
    expect(f.fwd.r2).toBeGreaterThan(0.99);
    expect(f.back.r2).toBeGreaterThan(0.99);
  });

  it('(b) backward slope / forward slope within 20% of 1', { timeout: 120_000 }, () => {
    const rs = results();
    const f = fits(rs);
    const ratio = f.back.slope / f.fwd.slope;
    const h1 = fits(rs.slice(0, 8));
    const h2 = fits(rs.slice(8));
    console.log(
      `[gate10] backward/forward slope = ${ratio.toFixed(3)} (seeds 1-8: ${(h1.back.slope / h1.fwd.slope).toFixed(3)}, seeds 9-16: ${(h2.back.slope / h2.fwd.slope).toFixed(3)})`,
    );
    expect(Math.abs(ratio - 1)).toBeLessThan(0.2);
  });

  it('(c) the eps = 0 horizon matches the backward fit at one ulp (2^-46) to 15%', { timeout: 120_000 }, () => {
    const rs = results();
    const f = fits(rs);
    const s0 = mean(rs.map((r) => r.s0));
    const predicted = f.back.intercept + f.back.slope * X_ULP;
    const xEq = (s0 - f.back.intercept) / f.back.slope;
    console.log(
      `[gate10] eps = 0: seed-mean s* = ${s0.toFixed(2)}, fit at 2^-46 = ${predicted.toFixed(2)} (${(100 * (s0 / predicted - 1)).toFixed(1)}%), equivalent nudge = ${Math.pow(10, -xEq).toExponential(2)} sigma`,
    );
    expect(Math.abs(s0 / predicted - 1)).toBeLessThan(0.15);
  });

  it('every horizon was reached', { timeout: 120_000 }, () => {
    const rs = results();
    const all = rs.flatMap((r) => [...r.tStar, ...r.sStar, r.s0]);
    expect(all.every(Number.isFinite)).toBe(true);
    expect(all.length).toBe(SEEDS.length * (2 * EPS.length + 1));
    expect(N_DISKS).toBe(256);
  });
});
