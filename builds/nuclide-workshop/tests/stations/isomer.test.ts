import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/physics/rng';
import {
  alphaFromIntensities, expectedPhotons, fitHalfLife, hindrance, IsomerMC, isomerByKey, weisskopfRate, type Kind,
} from '../../src/stations/isomer/physics';

// Krane, Introductory Nuclear Physics, §10.6: λ in s⁻¹ with E in MeV: coefficient and power of A.
const TEXTBOOK: [Kind, number, number, number][] = [
  ['E', 1, 1.0e14, 2 / 3], ['E', 2, 7.3e7, 4 / 3], ['E', 3, 34, 2], ['E', 4, 1.1e-5, 8 / 3],
  ['M', 1, 5.6e13, 0], ['M', 2, 3.5e7, 2 / 3], ['M', 3, 16, 4 / 3], ['M', 4, 4.5e-6, 2],
];

describe('station isomer: why some excited states wait', () => {
  it('gate isomer.1: Weisskopf rates vs textbook coefficients', () => {
    let worst = 0, which = '';
    for (const [k, L, c, p] of TEXTBOOK) {
      for (const A of [20, 60, 137, 238]) for (const E of [0.05, 0.5, 2]) {
        const d = Math.abs(weisskopfRate(k, L, E, A) / (c * A ** p * E ** (2 * L + 1)) - 1);
        if (d > worst) { worst = d; which = `${k}${L}`; }
      }
    }
    console.log(`[gateisomer.1] worst |formula/textbook − 1| = ${(100 * worst).toFixed(2)}% (${which}); M3 coefficient ${weisskopfRate('M', 3, 1, 1).toFixed(2)} vs 16`);
    expect(worst).toBeLessThan(0.07);
  });

  it('gate isomer.2: α of Ba-137m from intensities', () => {
    const ba = isomerByKey('137cs');
    const { alpha, sigma } = alphaFromIntensities(ba);
    const z = (alpha - ba.out[0].alpha) / sigma;
    console.log(`[gateisomer.2] α from I(662)/I(feed) = ${alpha.toFixed(4)} ± ${sigma.toFixed(4)} vs quoted ${ba.out[0].alpha} (z = ${z.toFixed(2)})`);
    expect(Math.abs(z)).toBeLessThan(2);
  });

  it('gate isomer.3: Monte Carlo Ba-137m half-life and e⁻/γ ratio', () => {
    const ba = isomerByKey('137cs');
    const mc = new IsomerMC(ba, new Rng(1371));
    const N = 100000;
    const times = new Float64Array(N);
    let g = 0, ce = 0;
    for (let i = 0; i < N; i++) {
      const ev = mc.decay();
      times[i] = ev.t;
      for (const l of ev.lines) if (l.gamma) g++; else ce++;
    }
    const f = fitHalfLife(times);
    const zt = (f.t - ba.hlSec) / f.sigma;
    const r = ce / g, sr = r * Math.sqrt(1 / ce + 1 / g), zr = (r - ba.out[0].alpha) / sr;
    console.log(`[gateisomer.3] T½ = ${f.t.toFixed(2)} ± ${f.sigma.toFixed(2)} s vs ${ba.hlSec} (z = ${zt.toFixed(2)}); e⁻/γ = ${r.toFixed(4)} ± ${sr.toFixed(4)} vs α = ${ba.out[0].alpha} (z = ${zr.toFixed(2)})`);
    expect(Math.abs(zt)).toBeLessThan(4);
    expect(Math.abs(zr)).toBeLessThan(4);
  });

  it('gate isomer.4: Tc-99m 140.5 keV photons per decay', () => {
    const tc = isomerByKey('99tc');
    const mc = new IsomerMC(tc, new Rng(9943));
    const N = 1000000;
    let k = 0;
    for (let i = 0; i < N; i++) for (const l of mc.decay().lines) if (l.gamma && Math.abs(l.e - 140.511) < 0.5) k++;
    const p = k / N, model = expectedPhotons(tc, 140.511);
    const z = (p - model) / Math.sqrt((model * (1 - model)) / N);
    const line = tc.below.find((b) => Math.abs(b.e - 140.511) < 0.5)!;
    const zd = (p - line.I / 100) / (line.dI! / 100);
    console.log(`[gateisomer.4] 140.5 keV per decay = ${p.toFixed(5)} vs model ${model.toFixed(5)} (z = ${z.toFixed(2)}); vs dataset ${line.I / 100} ± ${line.dI! / 100} (z = ${zd.toFixed(2)})`);
    expect(Math.abs(z)).toBeLessThan(4);
    expect(Math.abs(zd)).toBeLessThan(1);
  });

  it('gate isomer.5: M4 isomers sit near the Weisskopf line', () => {
    const ba = hindrance(isomerByKey('137cs'), isomerByKey('137cs').out[0])!;
    const tc = isomerByKey('99tc');
    const tm = hindrance(tc, tc.out.find((t) => t.mult === 'M4')!)!;
    console.log(`[gateisomer.5] log10 F: Ba-137m M4 ${ba.logF.toFixed(2)} (T½γ ${ba.tGamma.toExponential(3)} s, T½W ${ba.tW.toExponential(3)} s); Tc-99m 142.6 keV M4 ${tm.logF.toFixed(2)} (T½γ ${tm.tGamma.toExponential(3)} s, T½W ${tm.tW.toExponential(3)} s)`);
    for (const h of [ba, tm]) {
      expect(h.kind).toBe('M');
      expect(h.L).toBe(4);
      expect(h.logF).toBeGreaterThan(-1);
      expect(h.logF).toBeLessThan(2);
    }
  });
});
