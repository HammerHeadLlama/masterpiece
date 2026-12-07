import { qAlpha, type Nuclide } from '../../physics/nuclides';
import type { StationMeta } from '../types';

export const meta: StationMeta = {
  id: 'gamow',
  title: 'Gamow tunnelling and the Geiger–Nuttall law',
  button: 'Tunnelling',
  order: 30,
  applies(nu: Nuclide) {
    if (!nu.modes.some(([m]) => m === 'A')) return false;
    const q = qAlpha(nu.z, nu.n);
    return q !== null && q > 0;
  },
};
