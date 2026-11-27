// mulberry32: small, fast, seedable 32-bit generator. Returns floats in [0, 1).
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Uniformly distributed unit vector, by rejection from the unit disk.
 * Uses only + - x / and sqrt, which are exactly rounded, so every JS engine gets
 * the same bits. Math.cos / Math.sin are implementation-approximated and are not.
 */
export function unitVector(rng: () => number): [number, number] {
  for (;;) {
    const a = 2 * rng() - 1;
    const b = 2 * rng() - 1;
    const r2 = a * a + b * b;
    if (r2 > 0 && r2 <= 1) {
      const r = Math.sqrt(r2);
      return [a / r, b / r];
    }
  }
}
