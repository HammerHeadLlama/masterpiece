import { describe, expect, it } from 'vitest';
import { get, label } from '../../src/physics/nuclides';
import {
  M_N, bohrMottelson, cleanJp, harmonic, largestGaps, numerovLevels, predictJpi, spectrum,
} from '../../src/stations/shell/solver';

describe('gate shell.1: harmonic-oscillator limit', () => {
  it('E = ħω(N + 3/2) and (N+1)(N+2) occupancy', () => {
    const hw = 10;
    const V = harmonic(hw, M_N);
    let worst = 0;
    const occ = new Array(7).fill(0);
    for (let l = 0; l <= 7; l++) {
      const Es = numerovLevels(V, M_N, l, 0, { h: 0.005, rMax: 16, eMax: 80 });
      Es.forEach((E, nr) => {
        const N = 2 * nr + l;
        if (N > 6) return;
        worst = Math.max(worst, Math.abs(E - hw * (N + 1.5)) / (hw * (N + 1.5)));
        // group by computed energy, not by the formula's N
        const shell = Math.round(E / hw - 1.5);
        if (Math.abs(E / hw - 1.5 - shell) < 1e-4) occ[shell] += 2 * (2 * l + 1);
      });
    }
    console.log(`[gateshell.1] worst relative error = ${worst.toExponential(2)}; occupancy N=0..6 = ${occ.join(', ')}`);
    expect(worst).toBeLessThanOrEqual(1e-6);
    occ.forEach((o, N) => expect(o).toBe((N + 1) * (N + 2)));
  });
});

describe('gate shell.2: Numerov vs finite differences', () => {
  it('same levels, max |ΔE| ≤ 1e-4 MeV', () => {
    const cases: [string, number, number, 'n' | 'p'][] = [['Pb-208 n', 82, 126, 'n'], ['Pb-208 p', 82, 126, 'p'], ['O-16 n', 8, 8, 'n']];
    const parts: string[] = [];
    for (const [name, z, n, kind] of cases) {
      const w = bohrMottelson(z, n, kind);
      const a = spectrum(w, 'numerov');
      const b = spectrum(w, 'fd');
      expect(a.map((x) => x.label)).toEqual(b.map((x) => x.label));
      const d = Math.max(...a.map((x, i) => Math.abs(x.E - b[i].E)));
      parts.push(`${name}: ${a.length} levels, max |ΔE| = ${d.toExponential(2)} MeV`);
      expect(d).toBeLessThanOrEqual(1e-4);
    }
    console.log(`[gateshell.2] ${parts.join('; ')}`);
  });
});

describe('gate shell.3: magic numbers from the largest gaps', () => {
  it('spin–orbit moves the gaps onto 2, 8, 20, 28, 50, 82, 126', () => {
    const pbSo = largestGaps(spectrum(bohrMottelson(82, 126, 'n', true)), 6);
    const niSo = largestGaps(spectrum(bohrMottelson(28, 28, 'n', true)), 4);
    const pbNo = largestGaps(spectrum(bohrMottelson(82, 126, 'n', false)), 6);
    console.log(`[gateshell.3] Pb-208 n SO on: ${pbSo.join(', ')}; Ni-56 n SO on: ${niSo.join(', ')}; Pb-208 n SO off: ${pbNo.join(', ')}`);
    expect(pbSo).toEqual([2, 8, 20, 50, 82, 126]);
    expect(niSo).toEqual([2, 8, 20, 28]);
    expect(pbNo).toEqual([2, 8, 20, 40, 92, 138]);
  });
});

describe('gate shell.4: ground-state Jπ of near-magic odd-A nuclides', () => {
  it('19/19 hits against the dataset', () => {
    const set: [number, number][] = [[7, 8], [8, 7], [8, 9], [9, 8], [19, 20], [20, 19], [20, 21], [21, 20], [20, 29], [28, 29],
      [38, 49], [39, 50], [40, 51], [51, 82], [50, 83], [81, 126], [82, 125], [82, 127], [83, 126]];
    let hits = 0;
    const misses: string[] = [];
    for (const [z, n] of set) {
      const nu = get(z, n)!;
      const oddZ = z % 2 === 1;
      const lv = spectrum(bohrMottelson(z, n, oddZ ? 'p' : 'n'));
      const p = predictJpi(z, n, oddZ ? [] : lv, oddZ ? lv : []);
      if (p.jp === cleanJp(nu.jp)) hits++; else misses.push(`${label(nu)} ${p.jp} vs ${nu.jp}`);
    }
    console.log(`[gateshell.4] hits = ${hits}/${set.length}${misses.length ? `; misses: ${misses.join(', ')}` : ''}`);
    expect(hits).toBe(19);
  });
});
