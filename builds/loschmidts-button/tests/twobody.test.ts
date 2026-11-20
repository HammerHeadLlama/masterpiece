import { describe, expect, it } from 'vitest';
import { Gas } from '../src/gas';

const TOL = 1e-12;

function close(a: number, b: number): boolean {
  return Math.abs(a - b) < TOL;
}

describe('Gate 1: two-body and wall analytics', () => {
  it('head-on: collide at t = 4.5, swap velocities, A at 14 and B at 16 at t = 5', () => {
    const g = new Gas(30, [10, 20], [15, 15], [1, -1], [0, 0]);
    const times: number[] = [];
    g.onEvent = (t) => times.push(t);
    g.runUntil(5);
    const px = new Float64Array(2);
    const py = new Float64Array(2);
    g.positionsAt(5, px, py);
    console.log(
      `[gate1] head-on: t_c = ${times[0]}, v = (${g.vx[0]}, ${g.vx[1]}), x(5) = (${px[0]}, ${px[1]})`,
    );
    expect(times.length).toBe(1);
    expect(g.pairCollisions).toBe(1);
    expect(close(times[0], 4.5)).toBe(true);
    expect(close(g.vx[0], -1) && close(g.vx[1], 1)).toBe(true);
    expect(close(g.vy[0], 0) && close(g.vy[1], 0)).toBe(true);
    expect(close(px[0], 14) && close(px[1], 16)).toBe(true);
    expect(close(py[0], 15) && close(py[1], 15)).toBe(true);
  });

  it('glancing: contact at t = 10 - 1/sqrt 2, v_A = (0.5, -0.5), v_B = (0.5, 0.5)', () => {
    const g = new Gas(30, [10, 20], [15, 15 + Math.SQRT1_2], [1, 0], [0, 0]);
    const times: number[] = [];
    g.onEvent = (t) => times.push(t);
    g.runUntil(9.5);
    const dot = g.vx[0] * g.vx[1] + g.vy[0] * g.vy[1];
    console.log(
      `[gate1] glancing: t_c - (10 - 1/sqrt2) = ${times[0] - (10 - Math.SQRT1_2)}, v_A = (${g.vx[0]}, ${g.vy[0]}), v_B = (${g.vx[1]}, ${g.vy[1]}), v_A.v_B = ${dot}`,
    );
    expect(times.length).toBe(1);
    expect(close(times[0], 10 - Math.SQRT1_2)).toBe(true);
    expect(close(g.vx[0], 0.5) && close(g.vy[0], -0.5)).toBe(true);
    expect(close(g.vx[1], 0.5) && close(g.vy[1], 0.5)).toBe(true);
    expect(Math.abs(dot)).toBeLessThan(TOL);
  });

  it('one disk, L = 11: after 6 wall hits it is back at (3, 4) with v = (1, 0.5) at t = 40', () => {
    const g = new Gas(11, [3], [4], [1], [0.5]);
    g.runUntil(40);
    const px = new Float64Array(1);
    const py = new Float64Array(1);
    g.positionsAt(40, px, py);
    console.log(`[gate1] one disk: hits = ${g.wallHits}, r(40) = (${px[0]}, ${py[0]}), v = (${g.vx[0]}, ${g.vy[0]})`);
    expect(g.wallHits).toBe(6);
    expect(close(px[0], 3) && close(py[0], 4)).toBe(true);
    expect(close(g.vx[0], 1) && close(g.vy[0], 0.5)).toBe(true);
  });
});
