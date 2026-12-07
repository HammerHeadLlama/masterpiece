import type { StationMeta } from '../types';

// Stable (or longer-lived than ~3×10⁸ yr) targets heavy enough for a Coulomb-dominated foil.
export const meta: StationMeta = {
  id: 'rutherford',
  title: 'Rutherford scattering (Geiger–Marsden)',
  button: 'Scattering foil',
  order: 40,
  applies: (nu) => nu.z >= 6 && (nu.hl === -1 || (nu.hl != null && nu.hl >= 1e16)),
};
