import { describe, expect, it } from 'vitest';
import { NUCLIDES, get, massPerNucleon, qAlpha, qBetaMinus, label } from '../src/physics/nuclides';
import { fitSemf, residualPeaks } from '../src/physics/semf';
import { chain, countModes } from '../src/physics/chains';

describe('gate 1: data integrity', () => {
  it('counts, max B/A, min mass per nucleon', () => {
    const stable = NUCLIDES.filter((n) => n.cat === 'stable').length;
    console.log(`[gate1] nuclides = ${NUCLIDES.length}, stable = ${stable}`);
    expect(NUCLIDES.length).toBe(3386);
    expect(stable).toBe(244);
    const withBA = NUCLIDES.filter((n) => n.ba !== null && !n.sys);
    const best = withBA.reduce((a, b) => (b.ba! > a.ba! ? b : a));
    console.log(`[gate1] max B/A = ${label(best)} ${best.ba} keV`);
    expect(label(best)).toBe('Ni-62');
    expect(best.ba).toBe(8794.5555);
    const withM = NUCLIDES.filter((n) => massPerNucleon(n) !== null);
    const light = withM.reduce((a, b) => (massPerNucleon(b)! < massPerNucleon(a)! ? b : a));
    console.log(`[gate1] min mass per nucleon = ${label(light)} ${massPerNucleon(light)!.toFixed(4)} µu`);
    expect(label(light)).toBe('Fe-56');
  });
});

describe('gate 2-3: SEMF fit and magic numbers', () => {
  const fit = fitSemf();
  it('coefficients and RMS', () => {
    console.log(`[gate2] coef = ${fit.coef.map((c) => c.toFixed(4)).join(', ')}; n = ${fit.n}; rms = ${fit.rms.toFixed(4)} MeV`);
    const ref = [15.4138, 16.8602, 0.6952, 22.4975, 12.0278];
    fit.coef.forEach((c, k) => expect(Math.abs(c - ref[k])).toBeLessThanOrEqual(0.001));
    expect(fit.n).toBe(2484);
    expect(Math.abs(fit.rms - 3.313)).toBeLessThanOrEqual(0.001);
  });
  it('residual peaks find magic numbers', () => {
    const byN = residualPeaks(fit, 'n');
    const byZ = residualPeaks(fit, 'z');
    console.log(`[gate3] peaks by N = ${byN.join(', ')}; by Z = ${byZ.join(', ')}`);
    expect(byN).toContain(50);
    expect(byN).toContain(82);
    expect(byN.includes(125) || byN.includes(126)).toBe(true);
    expect(byZ).toContain(50);
    expect(byZ).toContain(82);
  });
});

describe('gate 4: Q values from mass excesses', () => {
  it('Qα and Qβ− match the table', () => {
    let na = 0, wa = 0, nb = 0, wb = 0;
    // measured pairs only: neither mass from AME systematics (SPEC gate 4)
    const measured = (z: number, n: number) => { const x = get(z, n); return !!x && !x.sys; };
    for (const nu of NUCLIDES) {
      if (nu.sys) continue;
      if (nu.qa !== null && measured(nu.z - 2, nu.n - 2)) {
        const q = qAlpha(nu.z, nu.n);
        if (q !== null) { na++; wa = Math.max(wa, Math.abs(q - nu.qa)); }
      }
      if (nu.qbm !== null && measured(nu.z + 1, nu.n - 1)) {
        const q = qBetaMinus(nu.z, nu.n);
        if (q !== null) { nb++; wb = Math.max(wb, Math.abs(q - nu.qbm)); }
      }
    }
    console.log(`[gate4] Qα n = ${na}, worst |Δ| = ${wa.toFixed(5)} keV; Qβ− n = ${nb}, worst |Δ| = ${wb.toFixed(5)} keV`);
    expect(na).toBeGreaterThan(2000);
    expect(nb).toBeGreaterThan(2000);
    expect(wa).toBeLessThanOrEqual(0.002);
    expect(wb).toBeLessThanOrEqual(0.002);
  });
});

describe('gate 5: natural decay chains', () => {
  const cases: [number, number, string, number, number][] = [
    [92, 146, 'Pb-206', 8, 6],
    [92, 143, 'Pb-207', 7, 4],
    [90, 142, 'Pb-208', 6, 4],
  ];
  for (const [z, n, end, a, b] of cases) {
    it(`${label(get(z, n)!)} → ${end}`, () => {
      const c = chain(get(z, n)!);
      const m = countModes(c.steps);
      console.log(`[gate5] ${label(get(z, n)!)} → ${label(c.end)}: ${m.alpha}α ${m.betaMinus}β− ${m.other} other`);
      expect(c.complete).toBe(true);
      expect(label(c.end)).toBe(end);
      expect(m.alpha).toBe(a);
      expect(m.betaMinus).toBe(b);
      expect(m.other).toBe(0);
    });
  }
});
