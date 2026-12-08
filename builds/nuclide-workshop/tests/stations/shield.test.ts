import { describe, expect, it } from 'vitest';
import { Hist } from '../../src/physics/detector';
import { netArea } from '../../src/physics/peakarea';
import { Rng } from '../../src/physics/rng';
import {
  bumpPeak, centroid, cosSlab, CRYSTAL, EMAX, fitHVL, K_EDGE, K_MEAN, KEV_PER_CH, narrowBeam, NB, P_K, PB,
  runStratum, scatterAt, weightedArea,
} from '../../src/stations/shield/physics';

const CS = 661.657;

describe('station shield: lead shield and backscatter', () => {
  it('gate shield.0: Pb data as read from the NIST table', () => {
    console.log(`[gateshield.0] Pb μ_total(662) = ${PB.muTotal(CS).toFixed(4)} /cm, μ_KN = ${PB.muCompton(CS).toFixed(4)} /cm; K edge ${K_EDGE.E.toFixed(2)} keV, jump ${K_EDGE.jump.toFixed(3)}, P_K ${P_K.toFixed(3)}`);
    expect(K_EDGE.E).toBeCloseTo(88.0, 0);
    expect(PB.muTotal(CS)).toBeGreaterThan(PB.muCompton(CS));
  });

  let pts: { x: number; T: number; sigma: number }[] = [];
  const mu = PB.muTotal(CS);

  it('gate shield.1: narrow-beam uncollided transmission vs exp(−μx)', () => {
    pts = [0.5, 1, 2, 3].map((x, i) => ({ x, ...narrowBeam(CS, x, 100000, new Rng(500 + i)) }));
    for (const p of pts) {
      const z = (p.T - Math.exp(-mu * p.x)) / p.sigma;
      console.log(`[gateshield.1] x = ${p.x} cm: T = ${p.T.toFixed(5)} ± ${p.sigma.toFixed(5)} vs exp(−μx) ${Math.exp(-mu * p.x).toFixed(5)} (z = ${z.toFixed(2)})`);
      expect(Math.abs(z)).toBeLessThan(4);
    }
  }, 120000);

  it('gate shield.2: half-value layer from the fitted transmission', () => {
    const f = fitHVL(pts);
    const z = (f.hvl - Math.LN2 / mu) / f.sHvl;
    console.log(`[gateshield.2] HVL fit ${f.hvl.toFixed(4)} ± ${f.sHvl.toFixed(4)} cm vs ln2/μ ${(Math.LN2 / mu).toFixed(4)} (z = ${z.toFixed(2)})`);
    expect(Math.abs(z)).toBeLessThan(4);
    expect(f.hvl).toBeGreaterThan(0.5);
    expect(f.hvl).toBeLessThan(0.7);
  });

  it('gate shield.3: backscatter bump from the wall sits on the flat top of E′(θ), 120°–180°', () => {
    [CS, 1173.228, 1332.492].forEach((E, i) => {
      const st = runStratum([{ E, perDecay: 1 }], { x: 0, wall: true }, false, 1_000_000, new Rng(600 + i));
      const pk = bumpPeak(st.h, 120, 350);
      const lo = scatterAt(E, 180), hi = scatterAt(E, 120);
      let n = 0;
      for (let c = Math.floor(120 / KEV_PER_CH); c <= Math.floor(350 / KEV_PER_CH); c++) n += st.h.counts[c];
      console.log(`[gateshield.3] E = ${E} keV: bump at ${pk.toFixed(1)} keV; E′(180°) ${lo.toFixed(1)}, E′(120°) ${hi.toFixed(1)}; ${n} counts in 120–350 keV`);
      expect(pk).toBeGreaterThanOrEqual(lo);
      expect(pk).toBeLessThanOrEqual(hi);
    });
  }, 240000);

  // gates 4 and 5 share the runs: forward cone that holds the slab, Cs-137 662 keV photons only
  const lead = new Map<number, Hist>(), pred = new Map<number, { h: Hist; h2: Hist }>();
  let bare: Hist | null = null;
  // both runs use the cone that holds slab x; the no-lead run carries each event's narrow-beam weight exp(−μx/cosθ)
  const runLead = (x: number, n: number) => {
    if (lead.has(x)) return;
    const c = cosSlab(x);
    lead.set(x, runStratum([{ E: CS, perDecay: 1 }], { x, wall: false }, true, n, new Rng(700 + 10 * x), undefined, c).h);
    const w = { h: new Hist(NB, EMAX), h2: new Hist(NB, EMAX), x };
    const st = runStratum([{ E: CS, perDecay: 1 }], { x: 0, wall: false }, true, n, new Rng(800 + 10 * x), w, c);
    pred.set(x, w);
    if (x === 1) bare = st.h;
  };

  it('gate shield.4: photopeak follows the narrow-beam prediction; total counts show buildup', () => {
    for (const [x, n] of [[1, 1_500_000], [2, 600_000]] as const) {
      runLead(x, n);
      const h = lead.get(x)!, w = pred.get(x)!;
      const pk = netArea(h.counts, KEV_PER_CH, CS, CRYSTAL.fwhm)!;
      const pr = weightedArea(w.h, w.h2, CS)!;
      const zp = (pk.net - pr.net) / Math.hypot(pk.sig, pr.sig);
      const c100 = Math.floor(100 / KEV_PER_CH);
      let tot = 0, totp = 0, varp = 0;
      for (let i = c100; i < NB; i++) { tot += h.counts[i]; totp += w.h.counts[i]; varp += w.h2.counts[i]; }
      const B = tot / totp, sB = B * Math.sqrt(1 / tot + varp / (totp * totp));
      const zB = (B - 1) / sB;
      console.log(`[gateshield.4] x = ${x} cm: photopeak ${pk.net.toFixed(0)} ± ${pk.sig.toFixed(0)} vs narrow-beam ${pr.net.toFixed(0)} ± ${pr.sig.toFixed(0)} (z = ${zp.toFixed(2)}); counts > 100 keV / narrow-beam = ${B.toFixed(3)} ± ${sB.toFixed(3)} (z = ${zB.toFixed(1)})`);
      expect(Math.abs(zp)).toBeLessThan(4);
      expect(zB).toBeGreaterThan(4);
    }
  }, 300000);

  it('gate shield.5: Pb K x-ray peak appears only with lead', () => {
    runLead(1, 1_500_000);
    const h = lead.get(1)!, h0 = bare!;
    const fw = CRYSTAL.fwhm(K_MEAN);
    const a = netArea(h.counts, KEV_PER_CH, K_MEAN, CRYSTAL.fwhm)!;
    const a0 = netArea(h0.counts, KEV_PER_CH, K_MEAN, CRYSTAL.fwhm)!;
    const cen = centroid(h, 55, 100);
    console.log(`[gateshield.5] Pb K x-ray at ${K_MEAN.toFixed(1)} keV: 1 cm Pb net ${a.net.toFixed(0)} ± ${a.sig.toFixed(0)} (z = ${(a.net / a.sig).toFixed(1)}); no lead ${a0.net.toFixed(0)} ± ${a0.sig.toFixed(0)} (z = ${(a0.net / a0.sig).toFixed(2)}); centroid ${cen.toFixed(1)} keV (${(Math.abs(cen - K_MEAN) / fw).toFixed(2)} FWHM off)`);
    expect(a.net / a.sig).toBeGreaterThan(4);
    expect(Math.abs(a0.net / a0.sig)).toBeLessThan(4);
    expect(Math.abs(cen - K_MEAN)).toBeLessThan(fw);
  }, 300000);
});
