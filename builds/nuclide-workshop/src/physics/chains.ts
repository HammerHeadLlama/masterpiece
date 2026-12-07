import { get, type Nuclide } from './nuclides';

export interface ChainStep {
  from: Nuclide;
  mode: string;
  to: Nuclide;
}

/** Daughter (Z, N) for a decay mode, or null for modes the chain stepper does not follow. */
export function daughterOf(z: number, n: number, mode: string): [number, number] | null {
  switch (mode) {
    case 'A': return [z - 2, n - 2];
    case 'B-': return [z + 1, n - 1];
    case 'B+': case 'EC': case 'EC+B+': return [z - 1, n + 1];
    case 'IT': return [z, n];
    case 'P': return [z - 1, n];
    case 'N': return [z, n - 1];
    case 'B-N': return [z + 1, n - 2];
    case '2B-': return [z + 2, n - 2];
    default: return null;
  }
}

/** Follow decay_1 until a stable nuclide (or an unfollowable mode). */
export function chain(start: Nuclide, maxSteps = 60): { steps: ChainStep[]; end: Nuclide; complete: boolean } {
  const steps: ChainStep[] = [];
  let cur = start;
  for (let k = 0; k < maxSteps; k++) {
    if (cur.cat === 'stable') return { steps, end: cur, complete: true };
    const mode = cur.modes[0]?.[0];
    if (!mode) break;
    const d = daughterOf(cur.z, cur.n, mode);
    if (!d || (d[0] === cur.z && d[1] === cur.n)) break;
    const next = get(d[0], d[1]);
    if (!next) break;
    steps.push({ from: cur, mode, to: next });
    cur = next;
  }
  return { steps, end: cur, complete: cur.cat === 'stable' };
}

export function countModes(steps: ChainStep[]): { alpha: number; betaMinus: number; other: number } {
  let alpha = 0, betaMinus = 0, other = 0;
  for (const s of steps) {
    if (s.mode === 'A') alpha++;
    else if (s.mode === 'B-') betaMinus++;
    else other++;
  }
  return { alpha, betaMinus, other };
}
