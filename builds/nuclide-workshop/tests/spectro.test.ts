import { describe, expect, it } from 'vitest';
import { Rng } from '../src/physics/rng';
import { material } from '../src/physics/attenuation';
import { trackPhoton } from '../src/physics/transport';
import { comptonEdge, dSigmaDT, simpson } from '../src/physics/kn';
import { DETECTORS, simulator } from '../src/physics/detector';
import { emitter, monoEmitter } from '../src/physics/source';

const NaI = material('NaI');

describe('gate 8: pencil-beam transport', () => {
  it('unscattered fraction = exp(−μH)', () => {
    const rng = new Rng(8), N = 100000, H = 2, E = 661.657;
    let none = 0;
    for (let i = 0; i < N; i++) if (trackPhoton([0, 0, -1], [0, 0, 1], E, NaI, { R: 1000, H }, rng).nInt === 0) none++;
    const p = Math.exp(-NaI.muTotal(E) * H);
    const sig = Math.sqrt((N * p * (1 - p)));
    const z = (none - N * p) / sig;
    console.log(`[gate8] μ_tot(662) = ${NaI.muTotal(E).toFixed(4)} /cm; unscattered ${(none / N).toFixed(4)} vs exp(−μH) ${p.toFixed(4)}, z = ${z.toFixed(2)}`);
    expect(Math.abs(z)).toBeLessThan(4);
  });
  it('first-interaction deposits follow KN dσ/dT', () => {
    const rng = new Rng(88), N = 100000, E = 661.657, nb = 30;
    const edge = comptonEdge(E);
    const h = new Float64Array(nb);
    let n = 0;
    for (let i = 0; i < N; i++) {
      const r = trackPhoton([0, 0, -1], [0, 0, 1], E, NaI, { R: 1e9, H: 2 }, rng, { photoOff: true, maxInteractions: 1 });
      if (r.nInt === 0) continue;
      n++;
      h[Math.min(nb - 1, Math.floor((r.first / edge) * nb))]++;
    }
    const tot = simpson((T) => dSigmaDT(E, T), 0, edge * (1 - 1e-12), 3000);
    let chi2 = 0;
    for (let i = 0; i < nb; i++) {
      const lo = (edge * i) / nb, hi = (edge * (i + 1)) / nb;
      const exp = (n * simpson((T) => dSigmaDT(E, T), lo, Math.min(hi, edge * (1 - 1e-12)), 40)) / tot;
      chi2 += (h[i] - exp) ** 2 / exp;
    }
    console.log(`[gate8] first-deposit χ²/dof = ${(chi2 / nb).toFixed(3)} over ${nb} bins (n = ${n})`);
    expect(chi2 / nb).toBeLessThan(1.6);
  });
});

describe('gate 9: summing rule', () => {
  const sim = simulator(DETECTORS.nai);
  const E1 = 1173.228, E2 = 1332.492;
  const peakEff = (E: number, d: number, N: number, seed: number) => {
    const rng = new Rng(seed);
    const src = monoEmitter(E);
    let k = 0;
    for (let i = 0; i < N; i++) if (Math.abs(sim.event(src.decay(rng, false), rng, { d, correlated: false }) - E) < 0.01) k++;
    return k / N;
  };
  const sumFrac = (d: number, N: number, seed: number) => {
    const rng = new Rng(seed);
    const co = emitter('60co');
    let k = 0;
    for (let i = 0; i < N; i++) if (Math.abs(sim.event(co.decay(rng, false), rng, { d, correlated: false }) - (E1 + E2)) < 0.01) k++;
    return k / N;
  };
  it('sum-peak fraction = ε1·ε2 and falls with distance', () => {
    const N = 200000;
    // per-decay peak efficiencies: emission probability × photopeak efficiency
    const co = emitter('60co');
    const p1 = co.lines.find((l) => l.E === E1)!.perDecay, p2 = co.lines.find((l) => l.E === E2)!.perDecay;
    const f1 = peakEff(E1, 1, N, 91), f2 = peakEff(E2, 1, N, 92);
    const e1 = p1 * f1, e2 = p2 * f2;
    const s = sumFrac(1, N, 93);
    const pred = e1 * e2;
    const sigS = Math.sqrt((s * (1 - s)) / N);
    const sigP = pred * Math.sqrt((1 - f1) / (f1 * N) + (1 - f2) / (f2 * N));
    const z = (s - pred) / Math.hypot(sigS, sigP);
    console.log(`[gate9] d=1 cm: ε1 = ${e1.toFixed(4)}, ε2 = ${e2.toFixed(4)}, ε1ε2 = ${pred.toFixed(5)}, sum fraction = ${s.toFixed(5)}, z = ${z.toFixed(2)}`);
    expect(Math.abs(z)).toBeLessThan(4);
    const s10 = sumFrac(10, N, 94);
    console.log(`[gate9] sum fraction d=10 cm = ${s10.toFixed(5)}; ratio to d=1 cm = ${(s10 / s).toFixed(3)}`);
    expect(s10).toBeLessThan(0.2 * s);
  });
});

describe('gate 12: emission frequencies', () => {
  const check = (key: '60co' | '22na' | '137cs', N: number, seed: number) => {
    const em = emitter(key);
    const rng = new Rng(seed);
    const counts = new Map<number, number>();
    for (let i = 0; i < N; i++) for (const ph of em.decay(rng, true)) counts.set(ph.E, (counts.get(ph.E) ?? 0) + 1);
    return { em, counts };
  };
  it('Co-60, Cs-137 and Na-22 line yields match the tables', () => {
    const N = 1_000_000;
    for (const [key, E] of [['60co', 1173.228], ['60co', 1332.492], ['137cs', 661.657], ['22na', 1274.537], ['22na', 510.99895]] as const) {
      const { em, counts } = check(key, N, 1200 + Math.round(E));
      const line = em.lines.find((l) => l.E === E)!;
      const k = counts.get(E) ?? 0;
      const p = line.perDecay;
      // annihilation photons come in pairs: variance of 2·Bernoulli(q) is 4q(1−q)
      const sig = E === 510.99895 ? 2 * Math.sqrt(N * (p / 2) * (1 - p / 2)) : Math.sqrt(N * p * Math.max(1e-12, 1 - p));
      const z = (k - N * p) / sig;
      console.log(`[gate12] ${key} ${E} keV: ${(k / N).toFixed(5)} per decay vs table ${p.toFixed(5)}, z = ${z.toFixed(2)}`);
      expect(Math.abs(z)).toBeLessThan(4);
    }
  });
});

describe('gate 13: net peak area recovers the full-energy count', () => {
  it('Co-60 on NaI at 2 cm and Cs-137 on HPGe: sideband net area = true photopeak events', async () => {
    const { Hist } = await import('../src/physics/detector');
    const { netArea } = await import('../src/physics/peakarea');
    const cases: { key: '60co' | '137cs'; det: 'nai' | 'hpge'; lines: number[] }[] = [
      { key: '60co', det: 'nai', lines: [1173.228, 1332.492] },
      { key: '137cs', det: 'hpge', lines: [661.657] },
    ];
    for (const c of cases) {
      const rng = new Rng(1313), sim = simulator(DETECTORS[c.det]), em = emitter(c.key);
      const h = new Hist(4096, 3000);
      const truth = c.lines.map(() => 0);
      const N = 150000;
      for (let i = 0; i < N; i++) {
        const dep = sim.event(em.decay(rng, true), rng, { d: 2, correlated: true });
        if (dep <= 0) continue;
        c.lines.forEach((E, j) => { if (Math.abs(dep - E) < 0.01) truth[j]++; });
        h.fill(sim.smear(dep, rng));
      }
      c.lines.forEach((E, j) => {
        const a = netArea(h.counts, 3000 / 4096, E, DETECTORS[c.det].fwhm, c.lines)!;
        expect(a).not.toBeNull();
        const z = (a.net - truth[j]) / a.sig;
        console.log(`[gate13] ${c.key}/${c.det} ${E} keV: net ${a.net.toFixed(0)} ± ${a.sig.toFixed(0)} vs true ${truth[j]} (z = ${z.toFixed(2)}, Gaussian share window ${a.fWin.toFixed(3)} / sidebands ${a.fSide.toFixed(3)})`);
        expect(Math.abs(z)).toBeLessThan(4);
      });
    }
  });
});
