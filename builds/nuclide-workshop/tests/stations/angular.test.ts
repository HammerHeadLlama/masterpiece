import { describe, expect, it } from 'vitest';
import { A2_420, A4_420 } from '../../src/physics/correlation';
import { Rng } from '../../src/physics/rng';
import {
  ANISO_IDEAL, anisotropyData, anisotropyPred, Coincidence, DEG, fitW, flatChi2, qk, qkNumeric, type Point,
} from '../../src/stations/angular/physics';

const SCAN = [90, 100, 110, 120, 130, 140, 150, 160, 170, 180];

function scan(alphaDeg: number, iso: boolean, decays: number, seed: number, angles = SCAN): Point[] {
  const sim = new Coincidence(alphaDeg * DEG, iso, new Rng(seed));
  return angles.map((t) => ({ theta: t * DEG, counts: sim.run(t * DEG, decays), decays }));
}

describe('station angular: γγ correlation experiment', () => {
  it('gate angular.1: fit a2, a4 from simulated coincidences (α = 3°)', () => {
    const pts = scan(3, false, 1e11, 4201);
    const f = fitW(pts)!;
    const an = anisotropyData(pts[0], pts[pts.length - 1])!;
    const mean = pts.reduce((s, q) => s + q.counts, 0) / pts.length;
    console.log(`[gateangular.1] a2 = ${f.a2.toFixed(4)} ± ${f.sa2.toFixed(4)} (1/8), a4 = ${f.a4.toFixed(4)} ± ${f.sa4.toFixed(4)} (1/24), χ²/dof = ${f.chi2.toFixed(2)}/${f.dof}; ${mean.toFixed(0)} counts per angle`);
    console.log(`[gateangular.1] anisotropy = ${an.value.toFixed(4)} ± ${an.sigma.toFixed(4)} vs ${ANISO_IDEAL.toFixed(4)} (z = ${((an.value - ANISO_IDEAL) / an.sigma).toFixed(2)})`);
    expect(Math.abs(f.a2 - A2_420)).toBeLessThan(4 * f.sa2);
    expect(Math.abs(f.a4 - A4_420)).toBeLessThan(4 * f.sa4);
    expect(Math.abs(an.value - ANISO_IDEAL)).toBeLessThan(4 * an.sigma);
  });

  it('gate angular.2: isotropic control is flat', () => {
    const pts = scan(10, true, 1e9, 4202);
    const fl = flatChi2(pts);
    const f = fitW(pts)!;
    console.log(`[gateangular.2] flat χ² = ${fl.chi2.toFixed(2)} (${fl.dof} dof); a2 = ${f.a2.toFixed(4)} ± ${f.sa2.toFixed(4)}, a4 = ${f.a4.toFixed(4)} ± ${f.sa4.toFixed(4)}`);
    expect(fl.dof).toBe(9);
    expect(fl.chi2).toBeLessThan(27.88);
    expect(Math.abs(f.a2)).toBeLessThan(4 * f.sa2);
    expect(Math.abs(f.a4)).toBeLessThan(4 * f.sa4);
  });

  it('gate angular.3: Q_k closed form vs Simpson', () => {
    let worst = 0, worstQ2 = 0;
    for (const d of [1, 3, 5, 10, 15, 20, 30, 45]) {
      const a = d * DEG;
      for (const k of [2, 4]) worst = Math.max(worst, Math.abs(qk(k, a) - qkNumeric(k, a, 2000)));
      worstQ2 = Math.max(worstQ2, Math.abs(qk(2, a) - 0.5 * Math.cos(a) * (1 + Math.cos(a))));
    }
    console.log(`[gateangular.3] worst |Q_k closed − Simpson| = ${worst.toExponential(2)}; |Q2 − ½cosα(1+cosα)| = ${worstQ2.toExponential(2)}; Q2(20°) = ${qk(2, 20 * DEG).toFixed(5)}, Q4(20°) = ${qk(4, 20 * DEG).toFixed(5)}`);
    expect(worst).toBeLessThan(1e-9);
    expect(worstQ2).toBeLessThan(1e-12);
  });

  it('gate angular.4: finite detectors (α = 20°) wash out the anisotropy as Q_k predicts', () => {
    const pts = scan(20, false, 1e8, 4204, [90, 180]);
    const an = anisotropyData(pts[0], pts[1])!;
    const pred = anisotropyPred(20 * DEG);
    const z = (an.value - pred) / an.sigma;
    const zi = (an.value - ANISO_IDEAL) / an.sigma;
    console.log(`[gateangular.4] anisotropy = ${an.value.toFixed(4)} ± ${an.sigma.toFixed(4)} vs Q_k prediction ${pred.toFixed(5)} (z = ${z.toFixed(2)}); vs ideal ${ANISO_IDEAL.toFixed(4)} z = ${zi.toFixed(2)}`);
    expect(Math.abs(z)).toBeLessThan(4);
    expect(zi).toBeLessThan(-4);
  });
});
