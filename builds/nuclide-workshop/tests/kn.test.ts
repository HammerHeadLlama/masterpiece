import { describe, expect, it } from 'vitest';
import { Rng } from '../src/physics/rng';
import { sigmaKN, sigmaKNNumeric, comptonEdge, backscatterPeak, sampleCos, dSigmaDOmega, simpson } from '../src/physics/kn';
import { sampleCorrelatedCos, fitA2A4, A2_420, A4_420 } from '../src/physics/correlation';

describe('gate 6: Klein–Nishina closed form and kinematics', () => {
  it('closed form = numerical integral', () => {
    let worst = 0;
    for (const E of [50, 100, 200, 356, 511, 662, 1173.228, 1332.492, 2000, 3000]) {
      const rel = Math.abs(sigmaKN(E) / sigmaKNNumeric(E, 20000) - 1);
      worst = Math.max(worst, rel);
    }
    console.log(`[gate6] worst relative error closed form vs Simpson (50 keV–3 MeV) = ${worst.toExponential(2)}`);
    expect(worst).toBeLessThanOrEqual(1e-9);
  });
  it('Compton edges and backscatter peaks for Co-60', () => {
    const e1 = comptonEdge(1173.228), e2 = comptonEdge(1332.492);
    const b1 = backscatterPeak(1173.228), b2 = backscatterPeak(1332.492);
    console.log(`[gate6] edges = ${e1.toFixed(2)}, ${e2.toFixed(2)} keV; backscatter = ${b1.toFixed(2)}, ${b2.toFixed(2)} keV`);
    expect(Math.abs(e1 - 963.42)).toBeLessThanOrEqual(0.01);
    expect(Math.abs(e2 - 1118.1)).toBeLessThanOrEqual(0.01);
    expect(Math.abs(b1 - 209.81)).toBeLessThanOrEqual(0.01);
    expect(Math.abs(b2 - 214.39)).toBeLessThanOrEqual(0.01);
  });
});

describe('gate 7: KN angular sampler', () => {
  it('χ² against the integrated density', () => {
    const E = 1332.5, N = 200000, nb = 40;
    const rng = new Rng(7);
    const h = new Float64Array(nb);
    for (let i = 0; i < N; i++) {
      const c = sampleCos(E, rng);
      h[Math.min(nb - 1, Math.floor(((c + 1) / 2) * nb))]++;
    }
    const tot = simpson((c) => dSigmaDOmega(E, c), -1, 1, 2000);
    let chi2 = 0, maxZ = 0;
    for (let i = 0; i < nb; i++) {
      const lo = -1 + (2 * i) / nb, hi = lo + 2 / nb;
      const exp = (N * simpson((c) => dSigmaDOmega(E, c), lo, hi, 20)) / tot;
      const z = (h[i] - exp) / Math.sqrt(exp);
      chi2 += z * z;
      maxZ = Math.max(maxZ, Math.abs(z));
    }
    console.log(`[gate7] χ²/dof = ${(chi2 / nb).toFixed(3)}, max |z| = ${maxZ.toFixed(2)}`);
    expect(chi2 / nb).toBeLessThan(1.6);
    expect(maxZ).toBeLessThan(4.5);
  });
});

describe('gate 10: γγ angular correlation sampler', () => {
  it('fit recovers a2 = 1/8 and a4 = 1/24', () => {
    const rng = new Rng(10);
    const nb = 40, N = 1_000_000;
    const h = new Float64Array(nb);
    for (let i = 0; i < N; i++) {
      const c = sampleCorrelatedCos(rng);
      h[Math.min(nb - 1, Math.floor(((c + 1) / 2) * nb))]++;
    }
    const f = fitA2A4(h);
    console.log(`[gate10] a2 = ${f.a2.toFixed(4)} ± ${f.sa2.toFixed(4)} (1/8), a4 = ${f.a4.toFixed(4)} ± ${f.sa4.toFixed(4)} (1/24)`);
    expect(Math.abs(f.a2 - A2_420)).toBeLessThan(4 * f.sa2);
    expect(Math.abs(f.a4 - A4_420)).toBeLessThan(4 * f.sa4);
  });
});
