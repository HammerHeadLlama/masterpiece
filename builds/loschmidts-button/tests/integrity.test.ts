import { describe, expect, it } from 'vitest';
import { Gas, SIGMA } from '../src/gas';
import { blob } from '../src/setup';

async function sha256(g: Gas): Promise<string> {
  const bytes = g.stateBytes();
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function minGap(px: Float64Array, py: Float64Array): number {
  let m2 = Infinity;
  const N = px.length;
  for (let i = 0; i < N; i++) {
    for (let j = i + 1; j < N; j++) {
      const dx = px[j] - px[i];
      const dy = py[j] - py[i];
      const d2 = dx * dx + dy * dy;
      if (d2 < m2) m2 = d2;
    }
  }
  return Math.sqrt(m2) - SIGMA;
}

describe('Gate 2: conservation and integrity (blob, t = 240, sampled every 1)', () => {
  for (const seed of [1, 2, 3]) {
    it(`seed ${seed}`, () => {
      const g = blob(seed);
      const E0 = g.energy();
      let lastT = -Infinity;
      let decreasing = 0;
      g.onEvent = (t) => {
        if (t < lastT) decreasing++;
        lastT = t;
      };
      const px = new Float64Array(g.N);
      const py = new Float64Array(g.N);
      let worstE = 0;
      let worstGap = Infinity;
      let worstOut = 0; // largest excursion outside [lo, hi]
      for (let s = 0; s <= 240; s++) {
        g.runUntil(s);
        g.positionsAt(s, px, py);
        worstE = Math.max(worstE, Math.abs(g.energy() / E0 - 1));
        worstGap = Math.min(worstGap, minGap(px, py));
        for (let i = 0; i < g.N; i++) {
          worstOut = Math.max(worstOut, g.lo - px[i], px[i] - g.hi, g.lo - py[i], py[i] - g.hi);
        }
      }
      console.log(
        `[gate2] seed ${seed}: ${g.pairCollisions} pair collisions (${g.collisionsPerDisk().toFixed(1)} per disk), ${g.wallHits} wall hits, max |E/E0-1| = ${worstE.toExponential(2)}, min gap = ${worstGap.toExponential(2)}, max wall excursion = ${worstOut.toExponential(2)}, decreasing event times = ${decreasing}`,
      );
      expect(worstE).toBeLessThan(1e-12);
      expect(worstGap).toBeGreaterThan(-1e-9);
      expect(worstOut).toBeLessThan(1e-9);
      expect(decreasing).toBe(0);
    });
  }
});

describe('Gate 3: determinism (SHA-256 of x, y, vx, vy, t_state)', () => {
  it('same seed, two runs to t = 100: identical hash', async () => {
    const a = blob(1);
    const b = blob(1);
    a.runUntil(100);
    b.runUntil(100);
    const ha = await sha256(a);
    const hb = await sha256(b);
    // Guard against a hash that ignores the state: another seed must differ.
    const c = blob(2);
    c.runUntil(100);
    const hc = await sha256(c);
    console.log(`[gate3] two runs: ${ha.slice(0, 16)} vs ${hb.slice(0, 16)} (seed 2: ${hc.slice(0, 16)})`);
    expect(ha).toBe(hb);
    expect(hc).not.toBe(ha);
  });

  it('one runUntil(100) against 1,000 steps of 0.1 with a read after each: identical hash', async () => {
    const a = blob(1);
    a.runUntil(100);
    const b = blob(1);
    const px = new Float64Array(b.N);
    const py = new Float64Array(b.N);
    for (let k = 1; k <= 1000; k++) {
      const t = k / 10;
      b.runUntil(t);
      b.positionsAt(t, px, py);
    }
    const ha = await sha256(a);
    const hb = await sha256(b);
    console.log(`[gate3] one call vs 1,000 steps: ${ha.slice(0, 16)} vs ${hb.slice(0, 16)}, t_state = ${a.t}`);
    expect(hb).toBe(ha);
  });
});
