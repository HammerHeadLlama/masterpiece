// Independent stiff solver for gate bateman.1: Radau IIA (3 stages, order 5, L-stable) on dN/dt = A N,
// A lower-bidiagonal (−λ_n on the diagonal, +λ_{n−1} below). Stages are solved species by species.
const s6 = Math.sqrt(6);
const RA = [
  [(88 - 7 * s6) / 360, (296 - 169 * s6) / 1800, (-2 + 3 * s6) / 225],
  [(296 + 169 * s6) / 1800, (88 + 7 * s6) / 360, (-2 - 3 * s6) / 225],
  [(16 - s6) / 36, (16 + s6) / 36, 1 / 9],
];

function solve3(M: number[][], b: number[]): number[] {
  // Gaussian elimination with partial pivoting
  const a = M.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < 3; c++) {
    let p = c;
    for (let r = c + 1; r < 3; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    [a[c], a[p]] = [a[p], a[c]];
    for (let r = c + 1; r < 3; r++) {
      const f = a[r][c] / a[c][c];
      for (let q = c; q < 4; q++) a[r][q] -= f * a[c][q];
    }
  }
  const x = [0, 0, 0];
  for (let r = 2; r >= 0; r--) {
    let s = a[r][3];
    for (let q = r + 1; q < 3; q++) s -= a[r][q] * x[q];
    x[r] = s / a[r][r];
  }
  return x;
}

function step(x: Float64Array, lam: readonly number[], h: number): Float64Array {
  const y = new Float64Array(x.length);
  let Yp: number[] = [0, 0, 0];
  for (let n = 0; n < lam.length; n++) {
    const hl = h * lam[n];
    // scale rows by 1/(1+hλ) so huge hλ (1e20) stays well conditioned
    const sc = 1 / (1 + hl);
    const M = RA.map((row, i) => row.map((a, j) => ((i === j ? 1 : 0) + hl * a) * sc));
    const rhs = [0, 1, 2].map((i) => {
      let r = x[n];
      if (n > 0) r += h * lam[n - 1] * (RA[i][0] * Yp[0] + RA[i][1] * Yp[1] + RA[i][2] * Yp[2]);
      return r * sc;
    });
    const Y = solve3(M, rhs);
    y[n] = Y[2]; // stiffly accurate: last stage is the step result
    Yp = Y;
  }
  return y;
}

/** N_n(t)/N₀ at each of the sorted `times`; step h = r·t from t₀ = 1e-8/λ_max. */
export function radauFractions(lam: readonly number[], times: readonly number[], r = 0.001): Float64Array[] {
  const lmax = Math.max(...lam);
  const t0 = 1e-8 / lmax;
  let x: Float64Array = new Float64Array(lam.length);
  x[0] = 1;
  let t = 0;
  const out: Float64Array[] = [];
  for (const T of times) {
    while (t < T) {
      let h = t > 0 ? Math.max(r * t, t0) : t0;
      if (t + h >= T) h = T - t;
      x = step(x, lam, h);
      t = t + h >= T ? T : t + h;
    }
    out.push(x.slice());
  }
  return out;
}
