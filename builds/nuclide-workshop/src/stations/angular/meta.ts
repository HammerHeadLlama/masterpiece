import type { StationMeta } from '../types';

export const meta: StationMeta = {
  id: 'angular',
  title: 'γγ angular correlation (Co-60 → Ni-60, 4⁺→2⁺→0⁺)',
  button: 'γγ correlation',
  order: 40,
  applies: (nu) => nu.z === 27 && nu.n === 33,
};
