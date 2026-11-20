import { describe, expect, it } from 'vitest';
import type { Gas } from '../src/gas';
import {
  cellEntropy,
  chiHenderson,
  compressibilityFromWalls,
  enskogRate,
  excludedVolumeShift,
  kappaMicrocanonical,
  kurtosisRatio,
  packingFraction,
  sIdeal,
  temperature,
  zVirial,
} from '../src/observables';
import { mulberry32 } from '../src/prng';
import { blob, equilibrium, L_BOX, N_DISKS } from '../src/setup';

const SEEDS = [1, 2, 3];
const RELAX = 10; // collisions per disk before measuring
const MEASURE = 200; // collisions per disk measured, one sample each
const M_CELLS = 64;
const W = L_BOX - 1;
const ETA = packingFraction(N_DISKS, L_BOX);
const S_ID = sIdeal(N_DISKS, M_CELLS);

interface EqRun {
  nu: number; // collisions per disk per unit time
  Z: number;
  kT: number;
  kappaMean: number;
  sMean: number;
  dt: number;
}

function measure(seed: number): EqRun {
  const g: Gas = equilibrium(seed, RELAX);
  const t0 = g.t;
  const pc0 = g.pairCollisions;
  const imp0 = g.wallImpulse;
  const perDisk = g.N / 2; // pair collisions per collision per disk
  const px = new Float64Array(g.N);
  const py = new Float64Array(g.N);
  let kSum = 0;
  let sSum = 0;
  let samples = 0;
  let nextSample = pc0 + perDisk;
  const end = pc0 + MEASURE * perDisk;
  while (g.pairCollisions < end) {
    g.step();
    if (g.pairCollisions === nextSample) {
      g.positionsAt(g.t, px, py);
      sSum += cellEntropy(px, py, g.lo, W);
      kSum += kurtosisRatio(g.vx, g.vy);
      samples++;
      nextSample += perDisk;
    }
  }
  const dt = g.t - t0;
  const kT = temperature(g.vx, g.vy);
  return {
    nu: MEASURE / dt,
    Z: compressibilityFromWalls(g.wallImpulse - imp0, dt, W, g.N, kT),
    kT,
    kappaMean: kSum / samples,
    sMean: sSum / samples,
    dt,
  };
}

const runs = new Map<number, EqRun>();
function run(seed: number): EqRun {
  let r = runs.get(seed);
  if (!r) {
    r = measure(seed);
    runs.set(seed, r);
  }
  return r;
}

describe('Gate 4: Enskog collision frequency', () => {
  for (const seed of SEEDS) {
    it(`seed ${seed}: nu within 3% of nu_E`, () => {
      const r = run(seed);
      const nuE = enskogRate(N_DISKS, W, r.kT, ETA);
      const rel = r.nu / nuE - 1;
      console.log(
        `[gate4] seed ${seed}: nu = ${r.nu.toFixed(5)}, nu_E = ${nuE.toFixed(5)} (chi = ${chiHenderson(ETA).toFixed(5)}, kT = ${r.kT}), ${(100 * rel).toFixed(2)}% over dt = ${r.dt.toFixed(1)}`,
      );
      expect(Math.abs(rel)).toBeLessThan(0.03);
    });
  }
});

describe('Gate 5: equation of state from the wall', () => {
  for (const seed of SEEDS) {
    it(`seed ${seed}: Z within 2% of 1 + 2 eta chi`, () => {
      const r = run(seed);
      const Zv = zVirial(ETA);
      const rel = r.Z / Zv - 1;
      console.log(`[gate5] seed ${seed}: Z = ${r.Z.toFixed(5)}, 1 + 2 eta chi = ${Zv.toFixed(5)}, ${(100 * rel).toFixed(2)}%`);
      expect(Math.abs(rel)).toBeLessThan(0.02);
    });
  }
});

describe('Gate 6: velocity relaxation', () => {
  it('kappa = 1 to 1e-12 at t = 0 (blob and equilibrium starts)', () => {
    let worst = 0;
    for (const seed of SEEDS) {
      const b = blob(seed);
      const e = equilibrium(seed, 0);
      worst = Math.max(worst, Math.abs(kurtosisRatio(b.vx, b.vy) - 1), Math.abs(kurtosisRatio(e.vx, e.vy) - 1));
    }
    console.log(`[gate6] max |kappa(0) - 1| = ${worst.toExponential(2)}`);
    expect(worst).toBeLessThan(1e-12);
  });

  for (const seed of SEEDS) {
    it(`seed ${seed}: mean kappa within 0.05 of 2N/(N+1)`, () => {
      const r = run(seed);
      const target = kappaMicrocanonical(N_DISKS);
      console.log(`[gate6] seed ${seed}: mean kappa = ${r.kappaMean.toFixed(4)}, 2N/(N+1) = ${target.toFixed(5)}`);
      expect(Math.abs(r.kappaMean - target)).toBeLessThan(0.05);
    });
  }
});

describe('Gate 7: entropy', () => {
  it('S_ideal(1, M) = 0', () => {
    expect(sIdeal(1, M_CELLS)).toBe(0);
  });

  it('S_ideal(256, 64) agrees with 20,000 multinomial samples to 0.002', () => {
    const rng = mulberry32(12345);
    const counts = new Int32Array(M_CELLS);
    const SAMPLES = 20000;
    let sum = 0;
    for (let s = 0; s < SAMPLES; s++) {
      counts.fill(0);
      for (let i = 0; i < N_DISKS; i++) counts[Math.floor(M_CELLS * rng())]++;
      let S = 0;
      for (let k = 0; k < M_CELLS; k++) {
        if (counts[k] === 0) continue;
        const p = counts[k] / N_DISKS;
        S -= p * Math.log(p);
      }
      sum += S;
    }
    const mean = sum / SAMPLES;
    console.log(`[gate7] S_ideal(256, 64) = ${S_ID.toFixed(5)}, multinomial mean = ${mean.toFixed(5)}, diff = ${(mean - S_ID).toExponential(2)}`);
    expect(Math.abs(mean - S_ID)).toBeLessThan(0.002);
  });

  it('blob: S(0) = ln 4 to 1e-12', () => {
    let worst = 0;
    for (const seed of SEEDS) {
      const g = blob(seed);
      worst = Math.max(worst, Math.abs(cellEntropy(g.x, g.y, g.lo, W) - Math.log(4)));
    }
    console.log(`[gate7] blob max |S(0) - ln 4| = ${worst.toExponential(2)}`);
    expect(worst).toBeLessThan(1e-12);
  });

  for (const seed of SEEDS) {
    it(`equilibrium seed ${seed}: 0 < mean S - S_ideal < 0.03`, () => {
      const r = run(seed);
      const shift = r.sMean - S_ID;
      console.log(
        `[gate7] equilibrium seed ${seed}: mean S - S_ideal = ${shift >= 0 ? '+' : ''}${shift.toFixed(4)} (excluded-volume prediction +${excludedVolumeShift(N_DISKS, M_CELLS, ETA).toFixed(4)})`,
      );
      expect(shift).toBeGreaterThan(0);
      expect(shift).toBeLessThan(0.03);
    });
  }

  for (const seed of SEEDS) {
    it(`blob seed ${seed}: mean S over t in [100, 240] within 0.06 of S_ideal`, () => {
      const g = blob(seed);
      const px = new Float64Array(g.N);
      const py = new Float64Array(g.N);
      let sum = 0;
      let n = 0;
      for (let t = 100; t <= 240; t++) {
        g.runUntil(t);
        g.positionsAt(t, px, py);
        sum += cellEntropy(px, py, g.lo, W);
        n++;
      }
      const d = sum / n - S_ID;
      console.log(`[gate7] blob seed ${seed}: mean S(100..240) - S_ideal = ${d >= 0 ? '+' : ''}${d.toFixed(4)}`);
      expect(Math.abs(d)).toBeLessThan(0.06);
    });
  }
});
