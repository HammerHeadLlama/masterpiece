import type { StationMeta } from '../types';

// Cards whose decay goes through a long-lived isomer in the baked data:
// Co-60 (Co-60m), Cs-137 (→ Ba-137m), Ba-133 (Ba-133m), Tc-99 (Tc-99m).
const CARDS = new Set(['27,33', '55,82', '56,77', '43,56']);

export const meta: StationMeta = {
  id: 'isomer',
  title: 'Isomers: why some excited states wait',
  button: 'Isomers',
  order: 60,
  applies: (nu) => CARDS.has(`${nu.z},${nu.n}`),
};
