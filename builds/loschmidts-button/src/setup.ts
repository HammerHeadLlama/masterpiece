import { Gas, SIGMA } from './gas';
import { mulberry32 } from './prng';

export const N_DISKS = 256;
export const L_BOX = 80;
export const LATTICE_SIDE = 16;
export const LATTICE_SPACING = 1.25;
export const LATTICE_ORIGIN = 30.625; // centres the 16 x 16 lattice on L/2
export const V0 = 1;

/** 16 x 16 square lattice in the middle of the box, speed v0, uniform random directions. */
export function blob(seed: number): Gas {
  const rng = mulberry32(seed);
  const x = new Float64Array(N_DISKS);
  const y = new Float64Array(N_DISKS);
  const vx = new Float64Array(N_DISKS);
  const vy = new Float64Array(N_DISKS);
  for (let ky = 0; ky < LATTICE_SIDE; ky++) {
    for (let kx = 0; kx < LATTICE_SIDE; kx++) {
      const i = ky * LATTICE_SIDE + kx;
      x[i] = LATTICE_ORIGIN + LATTICE_SPACING * kx;
      y[i] = LATTICE_ORIGIN + LATTICE_SPACING * ky;
      const th = 2 * Math.PI * rng();
      vx[i] = V0 * Math.cos(th);
      vy[i] = V0 * Math.sin(th);
    }
  }
  return new Gas(L_BOX, x, y, vx, vy);
}

/**
 * Equilibrium start (gates only): random sequential placement of N non-overlapping
 * disks over the whole box, speed v0 in random directions, then relax until
 * `relaxPerDisk` collisions per disk have happened.
 */
export function equilibrium(seed: number, relaxPerDisk = 10): Gas {
  const rng = mulberry32(seed);
  const lo = SIGMA / 2;
  const W = L_BOX - SIGMA;
  const x = new Float64Array(N_DISKS);
  const y = new Float64Array(N_DISKS);
  const vx = new Float64Array(N_DISKS);
  const vy = new Float64Array(N_DISKS);
  for (let i = 0; i < N_DISKS; i++) {
    for (;;) {
      const px = lo + W * rng();
      const py = lo + W * rng();
      let ok = true;
      for (let j = 0; j < i; j++) {
        const dx = px - x[j];
        const dy = py - y[j];
        if (dx * dx + dy * dy < SIGMA * SIGMA) {
          ok = false;
          break;
        }
      }
      if (ok) {
        x[i] = px;
        y[i] = py;
        break;
      }
    }
  }
  for (let i = 0; i < N_DISKS; i++) {
    const th = 2 * Math.PI * rng();
    vx[i] = V0 * Math.cos(th);
    vy[i] = V0 * Math.sin(th);
  }
  const gas = new Gas(L_BOX, x, y, vx, vy);
  while (gas.collisionsPerDisk() < relaxPerDisk) gas.step();
  return gas;
}
