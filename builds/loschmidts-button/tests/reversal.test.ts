import { describe, expect, it } from 'vitest';
import { cellEntropy, sIdeal } from '../src/observables';
import { ForwardTape, homeCount, nudgeDirections, PartnerLog, quantise } from '../src/reversal';
import { blob, L_BOX, N_DISKS } from '../src/setup';

const DT_SNAP = 0.25;
const W = L_BOX - 1;
const S_ID = sIdeal(N_DISKS, 64);
const SEEDS = [1, 2, 3];

interface ReversalResult {
  finalDelta: number;
  home: number;
  sEnd: number;
  sAtTr: number;
  exact: number;
  energyErr: number;
}

function runReversal(seed: number, tr: number, eps: number): ReversalResult {
  const g = blob(seed);
  const E0 = g.energy();
  const log = new PartnerLog(g);
  const tape = new ForwardTape(g.N, DT_SNAP);
  const kr = Math.round(quantise(tr, DT_SNAP) / DT_SNAP);
  const trq = kr * DT_SNAP;
  tape.recordUpTo(g, trq);
  const sAtTr = cellEntropy(tape.frameX(kr), tape.frameY(kr), g.lo, W);

  const { ux, uy } = nudgeDirections(seed, g.N);
  g.reverseAt(trq, eps, ux, uy);
  log.startReturn();

  const px = new Float64Array(g.N);
  const py = new Float64Array(g.N);
  const e = new Float64Array(g.N);
  let delta = NaN;
  for (let ks = 1; ks <= kr; ks++) {
    const t = trq + ks * DT_SNAP;
    g.runUntil(t);
    g.positionsAt(t, px, py);
    delta = tape.compare(kr - ks, px, py, e);
  }
  return {
    finalDelta: delta,
    home: homeCount(e),
    sEnd: cellEntropy(px, py, g.lo, W),
    sAtTr,
    exact: log.exactReversals(),
    energyErr: Math.abs(g.energy() / E0 - 1),
  };
}

function fmt(r: ReversalResult): string {
  return `final Delta = ${r.finalDelta.toExponential(2)}, home = ${r.home}/${N_DISKS}, exact partner reversals = ${r.exact}/${N_DISKS}, S(t_r) - S_ideal = ${(r.sAtTr - S_ID).toFixed(4)}, S_end - ln 4 = ${(r.sEnd - Math.log(4)).toExponential(2)}, S_end - S_ideal = ${(r.sEnd - S_ID).toFixed(4)}, |E/E0-1| = ${r.energyErr.toExponential(2)}`;
}

describe('Gate 8: the reversal works (no nudge)', () => {
  for (const seed of SEEDS) {
    it(`seed ${seed}, t_r = 20: Delta < 1e-5, every partner sequence reversed, S back to ln 4`, () => {
      const r = runReversal(seed, 20, 0);
      console.log(`[gate8] seed ${seed} t_r = 20: ${fmt(r)}`);
      expect(r.finalDelta).toBeLessThan(1e-5);
      expect(r.exact).toBe(N_DISKS);
      expect(Math.abs(r.sEnd - Math.log(4))).toBeLessThan(1e-12);
    });
  }

  for (const seed of SEEDS) {
    it(`seed ${seed}, t_r = 32: box looks full, Delta < 1e-2, all 256 home`, () => {
      const r = runReversal(seed, 32, 0);
      console.log(`[gate8] seed ${seed} t_r = 32: ${fmt(r)}`);
      expect(r.sAtTr).toBeGreaterThan(S_ID - 0.1);
      expect(r.finalDelta).toBeLessThan(1e-2);
      expect(r.home).toBe(N_DISKS);
    });
  }
});

describe('Gate 9: the reversal fails', () => {
  for (const seed of SEEDS) {
    it(`seed ${seed}, t_r = 32, eps = 1e-3: Delta > 1, fewer than 64 home`, () => {
      const r = runReversal(seed, 32, 1e-3);
      console.log(`[gate9] seed ${seed} t_r = 32 eps = 1e-3: ${fmt(r)}`);
      expect(r.finalDelta).toBeGreaterThan(1);
      expect(r.home).toBeLessThan(64);
    });
  }

  for (const seed of SEEDS) {
    it(`seed ${seed}, t_r = 150, no nudge: Delta > 5, fewer than 13 home, S stays high, energy conserved`, () => {
      const r = runReversal(seed, 150, 0);
      console.log(`[gate9] seed ${seed} t_r = 150: ${fmt(r)}`);
      expect(r.finalDelta).toBeGreaterThan(5);
      expect(r.home).toBeLessThan(13);
      expect(r.sEnd).toBeGreaterThan(S_ID - 0.15);
      expect(r.energyErr).toBeLessThan(1e-12);
    });
  }
});
