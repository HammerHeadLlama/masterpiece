import { describe, expect, it } from 'vitest';
import { get, label } from '../../src/physics/nuclides';
import { batemanFractions, chainModel, equilibriumRatios, expectedDecays, relActivity } from '../../src/stations/bateman/bateman';
import { radauFractions } from '../../src/stations/bateman/radau';
import { atomsAt, decaysIn, rollDice } from '../../src/stations/bateman/dice';
import { meta } from '../../src/stations/bateman/meta';

const U238 = get(92, 146)!, U235 = get(92, 143)!, TH232 = get(90, 142)!;
const logTimes = (a: number, b: number, n: number) => Array.from({ length: n }, (_, i) => 10 ** (a + ((b - a) * i) / (n - 1)));
const e = (x: number) => x.toExponential(2);

describe('bateman station', () => {
  it('applies to unstable nuclides with a chain and not to stable ones', () => {
    expect(meta.applies(U238)).toBe(true);
    expect(meta.applies(get(26, 30)!)).toBe(false); // Fe-56
    expect(chainModel(U238).members.map(label).at(-1)).toBe('Pb-206');
  });

  it('gate bateman.1: divided-difference Bateman vs Radau IIA', () => {
    const times = logTimes(-8, 18.5, 60);
    const res: string[] = [];
    for (const nu of [U238, U235, TH232]) {
      const { lam } = chainModel(nu);
      const rad = radauFractions(lam, times);
      let worst = 0;
      times.forEach((t, i) => {
        const dd = batemanFractions(lam, t);
        const a = relActivity(lam, dd);
        for (let n = 0; n < lam.length; n++) {
          const big = lam[n] === 0 ? dd[n] >= 1e-12 : a[n] >= 1e-12;
          if (!big) continue;
          worst = Math.max(worst, Math.abs(dd[n] - rad[i][n]) / dd[n]);
        }
      });
      expect(worst).toBeLessThanOrEqual(1e-9);
      res.push(`${label(nu)} ${e(worst)}`);
    }
    console.log(`[gatebateman.1] max rel |N_dd − N_radau| = ${res.join(', ')}`);
  }, 120_000);

  it('gate bateman.2: Monte-Carlo mean vs Bateman (N0 = 1000, 400 seeds)', () => {
    const N0 = 1000, S = 400;
    const times = logTimes(-6, 18, 49);
    for (const nu of [U238, TH232]) {
      const { lam } = chainModel(nu);
      const M = lam.length;
      const sumA = times.map(() => new Float64Array(M));
      const sumD = times.slice(1).map(() => new Float64Array(M));
      for (let s = 1; s <= S; s++) {
        const run = rollDice(lam, N0, s);
        times.forEach((t, i) => { const a = atomsAt(run, t); for (let n = 0; n < M; n++) sumA[i][n] += a[n]; });
        for (let i = 1; i < times.length; i++) {
          const d = decaysIn(run, times[i - 1], times[i]);
          for (let n = 0; n < M; n++) sumD[i - 1][n] += d[n];
        }
      }
      let zA = 0, kA = 0, zD = 0, kD = 0, chi = 0, kChi = 0;
      times.forEach((t, i) => {
        const p = batemanFractions(lam, t);
        for (let n = 0; n < M; n++) {
          const q = Math.min(1, Math.max(0, p[n]));
          if (S * N0 * q < 20 || S * N0 * (1 - q) < 20) continue;
          const z = (sumA[i][n] / S - N0 * q) / Math.sqrt((N0 * q * (1 - q)) / S);
          zA = Math.max(zA, Math.abs(z)); kA++;
        }
        if (i === 0) return;
        const mu = expectedDecays(lam, times[i - 1], t);
        for (let n = 0; n < M; n++) {
          const m = N0 * mu[n];
          if (S * m < 20 || S * (N0 - m) < 20) continue;
          const z = (sumD[i - 1][n] / S - m) / Math.sqrt(m / S);
          zD = Math.max(zD, Math.abs(z)); kD++;
          // χ² only over the parent's decays per bin: disjoint bins are independent Poisson cells.
          // Atoms are cumulative (correlated across time) and daughters in equilibrium repeat the parent's
          // count, so a χ² over those cells counts one draw many times and is not a χ² (see SPEC gate 2).
          if (n === 0) { chi += z * z; kChi++; }
        }
      });
      expect(kA).toBeGreaterThanOrEqual(10);
      expect(kD).toBeGreaterThanOrEqual(10);
      expect(zA).toBeLessThan(4);
      expect(zD).toBeLessThan(4);
      expect(kChi).toBeGreaterThanOrEqual(5);
      expect(chi / kChi).toBeLessThan(1.5);
      console.log(`[gatebateman.2] ${label(nu)}: atoms max|z| ${zA.toFixed(2)} (${kA} cells); decays max|z| ${zD.toFixed(2)} (${kD} cells); parent decays/bin χ²/dof ${(chi / kChi).toFixed(2)} (${kChi} bins)`);
    }
  }, 120_000);

  it('gate bateman.3: conservation', () => {
    let mcOk = true, worst = 0;
    const times = logTimes(-8, 18.5, 60);
    for (const nu of [U238, U235, TH232]) {
      const { lam } = chainModel(nu);
      for (let s = 1; s <= 20; s++) {
        const run = rollDice(lam, 1000, s);
        for (const t of times) if (atomsAt(run, t).reduce((a, b) => a + b, 0) !== 1000) mcOk = false;
      }
      for (const t of times) worst = Math.max(worst, Math.abs(batemanFractions(lam, t).reduce((a, b) => a + b, 0) - 1));
    }
    expect(mcOk).toBe(true);
    expect(worst).toBeLessThanOrEqual(1e-12);
    console.log(`[gatebateman.3] MC Σ N = N0 at every time and seed: ${mcOk}; analytic max |ΣN/N0 − 1| = ${e(worst)}`);
  });

  it('gate bateman.4: equal and near-equal λ', () => {
    const times = logTimes(-3, 2, 41);
    const lamEq = [1, 1, 1, 1, 0];
    let worstEq = 0;
    for (const t of times) {
      const f = batemanFractions(lamEq, t);
      let fact = 1;
      for (let k = 0; k < 4; k++) {
        if (k > 0) fact *= k;
        const ref = (t ** k / fact) * Math.exp(-t);
        worstEq = Math.max(worstEq, Math.abs(f[k] - ref) / ref);
      }
    }
    expect(worstEq).toBeLessThanOrEqual(1e-12);
    let worstNear = 0, finite = true;
    for (const d of [1e-12, 1e-8, 1e-4, 1e-2]) {
      const lam = [1, 1 + d, 1 + 2 * d, 1 + 3 * d, 0];
      const rad = radauFractions(lam, times);
      times.forEach((t, i) => {
        const f = batemanFractions(lam, t);
        for (let n = 0; n < lam.length; n++) {
          if (!Number.isFinite(f[n])) finite = false;
          if (f[n] >= 1e-12) worstNear = Math.max(worstNear, Math.abs(f[n] - rad[i][n]) / f[n]);
        }
      });
    }
    expect(finite).toBe(true);
    expect(worstNear).toBeLessThanOrEqual(1e-9);
    console.log(`[gatebateman.4] equal λ vs t^k e^-t/k!: ${e(worstEq)}; near-equal (δ = 1e-12…1e-2) finite: ${finite}, vs Radau ${e(worstNear)}`);
  }, 60_000);

  it('gate bateman.5: secular equilibrium in the U-238 chain', () => {
    const { lam, members } = chainModel(U238);
    const t = 1e8 * 3.15576e7;
    const a1 = relActivity(lam, batemanFractions(lam, t));
    const a = a1.map((x) => x / a1[0]); // A_n(t)/A_1(t)
    const lim = equilibriumRatios(lam);
    let vsLim = 0, dev = 0;
    for (let n = 1; n < lam.length - 1; n++) {
      vsLim = Math.max(vsLim, Math.abs(a[n] - lim[n]) / lim[n]);
      dev = Math.max(dev, Math.abs(a[n] - 1));
    }
    expect(vsLim).toBeLessThanOrEqual(1e-9);
    expect(dev).toBeLessThan(1e-4);
    const ta = 1e16, tb = 1e16 * 10 ** (1 / 6);
    const run = rollDice(lam, 1e5, 238);
    const c = decaysIn(run, ta, tb);
    const mu = expectedDecays(lam, ta, tb);
    let zMax = 0;
    for (let n = 1; n < lam.length - 1; n++) {
      const r = mu[n] / mu[0];
      const sigma = r * Math.sqrt(1 / c[n] + 1 / c[0]);
      zMax = Math.max(zMax, Math.abs(c[n] / c[0] - r) / sigma);
    }
    expect(zMax).toBeLessThan(4);
    console.log(`[gatebateman.5] ${label(members[0])} at 1e8 y: A_n/A1 vs limit ${e(vsLim)}, max |A_n/A1 − 1| ${e(dev)}; MC (N0 = 1e5, ${c[0]} U-238 decays in bin) max |z| ${zMax.toFixed(2)}`);
  });
});
