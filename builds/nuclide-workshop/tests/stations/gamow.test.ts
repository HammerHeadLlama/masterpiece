import { describe, expect, it } from 'vitest';
import { get, label } from '../../src/physics/nuclides';
import { emitters, gamowNumeric, gateSet, gnLines, halfLifeSpan, modelStats, predictFor, reducedMassMeV } from '../../src/stations/gamow/physics';
import { meta } from '../../src/stations/gamow/meta';

describe('gamow station', () => {
  it('gamow.1 numeric WKB integral vs closed form', () => {
    const all = emitters();
    let worst = 0;
    for (const e of all) {
      const p = predictFor(e.nu)!;
      expect(p).not.toBeNull();
      const gn = gamowNumeric(p.zd, p.q, p.mu, p.r);
      worst = Math.max(worst, Math.abs(gn - p.g) / p.g);
    }
    console.log(`[gategamow.1] n = ${all.length}, worst relative = ${worst.toExponential(2)}`);
    expect(all.length).toBe(761);
    expect(worst).toBeLessThanOrEqual(1e-9);
  });

  it('gamow.2-3 predicted vs measured log t½, even-even α-dominated', () => {
    const s = modelStats();
    console.log(`[gategamow.2] n = ${s.n}, RMS = ${s.rms.toFixed(3)} dex, bias = ${s.bias.toFixed(3)} dex`);
    console.log(`[gategamow.3] slope = ${s.slope.toFixed(4)}, r = ${s.r.toFixed(4)}`);
    expect(s.n).toBe(127);
    expect(s.rms).toBeLessThanOrEqual(1.1);
    expect(Math.abs(s.slope - 1)).toBeLessThanOrEqual(0.05);
    expect(s.r).toBeGreaterThanOrEqual(0.995);
  });

  it('gamow.4 Geiger–Nuttall lines per Z', () => {
    const L = gnLines();
    const worst = L.reduce((a, b) => (b.r < a.r ? b : a));
    console.log(`[gategamow.4] ${L.length} lines, Z = ${L.map((l) => l.z).join(', ')}; min r = ${worst.r.toFixed(4)} (Z = ${worst.z})`);
    expect(L.map((l) => l.z)).toEqual([78, 84, 86, 88, 90, 92, 94, 96, 98, 100]);
    for (const l of L) expect(l.r).toBeGreaterThanOrEqual(0.98);
  });

  it('gamow.5 half-life span of measured α emitters', () => {
    const s = halfLifeSpan();
    console.log(`[gategamow.5] n = ${s.n}; ${label(s.lo.nu)} ${s.lo.meas!.toFixed(2)} to ${label(s.hi.nu)} ${s.hi.meas!.toFixed(2)}: ${s.orders.toFixed(2)} orders`);
    expect(s.n).toBe(555);
    expect(label(s.lo.nu)).toBe('Be-8');
    expect(label(s.hi.nu)).toBe('Bi-209');
    expect(Math.abs(s.orders - 42.89)).toBeLessThanOrEqual(0.01);
  });

  it('gamow.6 spot checks U-238 and Po-212', () => {
    const cases: [string, number, number, number, number][] = [['U-238', 92, 146, 88.006, 16.689], ['Po-212', 84, 128, 32.295, -7.545]];
    for (const [name, z, n, g, t] of cases) {
      const p = predictFor(get(z, n)!)!;
      console.log(`[gategamow.6] ${name}: G = ${p.g.toFixed(3)}, predicted log t½ = ${p.log10T.toFixed(3)}`);
      expect(Math.abs(p.g - g)).toBeLessThanOrEqual(0.01);
      expect(Math.abs(p.log10T - t)).toBeLessThanOrEqual(0.01);
    }
  });

  it('applies on α emitters only', () => {
    expect(meta.applies(get(92, 146)!)).toBe(true);
    expect(meta.applies(get(84, 128)!)).toBe(true);
    expect(meta.applies(get(27, 33)!)).toBe(false);
    expect(gateSet().every((e) => reducedMassMeV(e.nu) !== null)).toBe(true);
  });
});
