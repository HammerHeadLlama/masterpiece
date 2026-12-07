import type { StationMeta } from '../types';
import { chain } from '../../physics/chains';

export const meta: StationMeta = {
  id: 'bateman',
  title: 'Bateman lab: decay-chain dice',
  button: 'Decay dice',
  order: 30,
  applies: (nu) => nu.hl !== null && nu.hl > 0 && chain(nu).steps.length >= 1,
};
