import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/physics/rng';
import {
  GATE_OPTS, chiSquare, binIndex, degEdges, derive, expectedInBin, fire, integrate, recoverR, rminOfB,
  scanEnergy, thetaOfB, touchedFraction, bMaxFor, type Setup,
} from '../../src/stations/rutherford/physics';

const BTS = [0.01, 0.03, 0.1, 0.3, 0.5, 1, 2, 5, 10, 30, 100];
const AU = { Z: 79, A: 197 };
const deg = Math.PI / 180;

describe('rutherford gates 1–3: single trajectories', () => {
  const runs = BTS.map((bt) => ({ bt, t: integrate(bt, GATE_OPTS) }));
  it('gate rutherford.1: integrated θ vs 2 arctan(d/2b)', () => {
    const worst = Math.max(...runs.map(({ bt, t }) => Math.abs(t.theta - thetaOfB(bt))));
    console.log(`[gaterutherford.1] worst |Δθ| = ${worst.toExponential(2)} rad over b/d = ${BTS[0]}–${BTS[BTS.length - 1]} (${BTS.length} trajectories)`);
    expect(worst).toBeLessThanOrEqual(1e-8);
  });
  it('gate rutherford.2: energy and angular momentum conservation', () => {
    const dE = Math.max(...runs.map((r) => r.t.maxDE));
    const dL = Math.max(...runs.map((r) => r.t.maxDL));
    console.log(`[gaterutherford.2] worst relative ΔE = ${dE.toExponential(2)}, ΔL = ${dL.toExponential(2)} (inside r ≤ 1000 d)`);
    expect(dE).toBeLessThanOrEqual(1e-10);
    expect(dL).toBeLessThanOrEqual(1e-10);
    expect(dE).toBeGreaterThan(0); // the check really ran
  });
  it('gate rutherford.3: closest approach vs analytic', () => {
    const worst = Math.max(...runs.map(({ bt, t }) => Math.abs(t.rmin / rminOfB(bt) - 1)));
    console.log(`[gaterutherford.3] worst relative r_min error = ${worst.toExponential(2)}`);
    expect(worst).toBeLessThanOrEqual(1e-9);
  });
});

describe('rutherford gate 4: histogram vs Rutherford formula', () => {
  it('Au-197 at 7.7 MeV, 2e5 α, 20°–180°', { timeout: 120000 }, () => {
    const s: Setup = { ...AU, E: 7.7, r0: 1.2, thetaMin: 20 * deg };
    const N = 200000, edges = degEdges(20, 180, 10), rng = new Rng(4);
    const h = new Array(edges.length - 1).fill(0);
    let touched = 0;
    for (let i = 0; i < N; i++) {
      const sh = fire(s, rng);
      if (sh.touched) { touched++; continue; }
      const j = binIndex(sh.theta, edges);
      if (j >= 0) h[j]++;
    }
    const bm = bMaxFor(s.thetaMin);
    const ex = h.map((_, j) => expectedInBin(N, edges[j], edges[j + 1], bm));
    const c = chiSquare(h, ex);
    console.log(`[gaterutherford.4] χ²/dof = ${(c.chi2 / c.dof).toFixed(3)} (dof ${c.dof}), max |z| = ${c.maxZ.toFixed(2)}, min expected ${Math.min(...ex).toFixed(1)}, touched ${touched}`);
    expect(c.dof).toBe(16);
    expect(c.chi2 / c.dof).toBeLessThan(2.6);
    expect(c.maxZ).toBeLessThan(4);
    expect(touched).toBe(0);
  });
});

describe('rutherford gate 5: contact counting', () => {
  it('Au-197 at 40 MeV, r0 1.2 fm: touched count vs N(R² − Rd)/b_max²', { timeout: 120000 }, () => {
    const s: Setup = { ...AU, E: 40, r0: 1.2, thetaMin: 10 * deg };
    const N = 100000, rng = new Rng(5);
    let touched = 0;
    for (let i = 0; i < N; i++) if (fire(s, rng).touched) touched++;
    const p = touchedFraction(derive(s));
    const z = (touched - N * p) / Math.sqrt(N * p * (1 - p));
    console.log(`[gaterutherford.5] touched ${touched} vs expected ${(N * p).toFixed(1)} (p = ${p.toFixed(5)}), z = ${z.toFixed(2)}`);
    expect(Math.abs(z)).toBeLessThan(4);
  });
});

describe('rutherford gate 6: recover r0 from an energy scan', () => {
  it('Au-197, r0 = 1.2 fm, 10–60 MeV', { timeout: 120000 }, () => {
    const rng = new Rng(6), edges = degEdges(10, 180, 5), pts = [];
    for (let i = 0; i <= 20; i++) {
      const s: Setup = { ...AU, E: 10 + 2.5 * i, r0: 1.2, thetaMin: 10 * deg };
      pts.push(scanEnergy(s, 20000, edges, rng));
    }
    const { R, r0 } = recoverR(pts, AU.A);
    const rel = r0 / 1.2 - 1;
    console.log(`[gaterutherford.6] R̂ = ${R.toFixed(4)} fm, r̂0 = ${r0.toFixed(5)} fm, relative error ${rel.toExponential(2)}`);
    expect(Math.abs(rel)).toBeLessThanOrEqual(1e-3);
  });
});
