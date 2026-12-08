import type { StationMeta } from '../types';

// Cards with a γ source the spectrometer already models: Cs-137 and Co-60.
const CARDS = new Set(['55,82', '27,33']);

export const meta: StationMeta = {
  id: 'shield',
  title: 'Lead shield and backscatter',
  button: 'Lead shield',
  order: 70,
  applies: (nu) => CARDS.has(`${nu.z},${nu.n}`),
};
