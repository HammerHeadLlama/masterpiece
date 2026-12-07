import type { StationMeta } from '../types';

export const meta: StationMeta = {
  id: 'shell',
  title: 'Shell-model builder',
  button: 'Shell model',
  order: 50,
  applies: (nu) => nu.a >= 4,
};
