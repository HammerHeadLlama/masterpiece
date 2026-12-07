import { Rng } from '../../physics/rng';

/**
 * Every nucleus "rolls its dice" by drawing an exact exponential lifetime at each member it passes
 * through, so one run spans 164 µs and 4.5 Gyr without a time step. dep[k] holds the sorted times at
 * which nuclei leave member k (k < M−1); the last member is absorbing.
 */
export interface DiceRun {
  n0: number;
  seed: number;
  dep: Float64Array[];
}

export function rollDice(lam: readonly number[], n0: number, seed: number): DiceRun {
  const rng = new Rng(seed);
  const m = lam.length;
  const dep = Array.from({ length: m - 1 }, () => new Float64Array(n0));
  for (let j = 0; j < n0; j++) {
    let t = 0;
    for (let k = 0; k < m - 1; k++) {
      t += -Math.log(rng.nextOpen()) / lam[k];
      dep[k][j] = t;
    }
  }
  for (const d of dep) d.sort();
  return { n0, seed, dep };
}

/** number of entries ≤ t in a sorted array */
function countLE(a: Float64Array, t: number): number {
  let lo = 0, hi = a.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (a[mid] <= t) lo = mid + 1; else hi = mid;
  }
  return lo;
}

/** Atoms in each member at time t. */
export function atomsAt(run: DiceRun, t: number): Int32Array {
  const m = run.dep.length + 1;
  const out = new Int32Array(m);
  let arrived = run.n0;
  for (let k = 0; k < m; k++) {
    const left = k < m - 1 ? countLE(run.dep[k], t) : 0;
    out[k] = arrived - left;
    arrived = left;
  }
  return out;
}

/** Decays of each member in (ta, tb]. */
export function decaysIn(run: DiceRun, ta: number, tb: number): Int32Array {
  const m = run.dep.length + 1;
  const out = new Int32Array(m);
  for (let k = 0; k < m - 1; k++) out[k] = countLE(run.dep[k], tb) - countLE(run.dep[k], ta);
  return out;
}
