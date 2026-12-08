import table from '../data/attenuation.json';
import { sigmaKN } from './kn';

type Row = [number, number, number];
interface El { Z: number; A: number; rows: Row[] }
const T = table as unknown as {
  elements: Record<string, El>;
  materials: Record<string, { density: number; parts: [string, number][] }>;
  avogadro: number;
};

/** total μ/ρ (cm²/g) of one element at E (MeV), log–log interpolation; above-edge value at an edge. */
function muRhoElement(el: El, E: number): number {
  const r = el.rows;
  if (E <= r[0][0]) return r[0][1];
  if (E >= r[r.length - 1][0]) return r[r.length - 1][1];
  let hi = 1;
  while (hi < r.length - 1 && r[hi][0] <= E) hi++;
  // r[hi-1][0] <= E < r[hi][0]; at a repeated (edge) energy, hi-1 is the above-edge row
  const lo = hi - 1;
  if (r[lo][0] === E) return r[lo][1];
  const t = Math.log(E / r[lo][0]) / Math.log(r[hi][0] / r[lo][0]);
  return Math.exp(Math.log(r[lo][1]) + t * Math.log(r[hi][1] / r[lo][1]));
}

export type MaterialName = 'NaI' | 'Ge' | 'Pb';

export interface Material {
  name: MaterialName;
  density: number;
  /** electrons per cm³ */
  ne: number;
  /** total μ (1/cm) at E keV, from tables */
  muTotal(Ekev: number): number;
  /** Compton μ (1/cm) from Klein–Nishina × electron density */
  muCompton(Ekev: number): number;
  /** photo-like absorption μ = total − Compton, clamped ≥ 0 */
  muPhoto(Ekev: number): number;
}

export function material(name: MaterialName): Material {
  const m = T.materials[name];
  let ePerGram = 0;
  for (const [el, w] of m.parts) ePerGram += (w * T.elements[el].Z) / T.elements[el].A;
  const ne = m.density * ePerGram * T.avogadro;
  const muTotal = (E: number) => {
    let s = 0;
    for (const [el, w] of m.parts) s += w * muRhoElement(T.elements[el], E / 1000);
    return s * m.density;
  };
  const muCompton = (E: number) => sigmaKN(E) * ne;
  return {
    name,
    density: m.density,
    ne,
    muTotal,
    muCompton,
    muPhoto: (E: number) => Math.max(0, muTotal(E) - muCompton(E)),
  };
}

/** An absorption edge of one element read from the table: the energy (keV) that repeats with a jump in μ/ρ,
 *  the first one above `aboveKev`, and the jump ratio r = μ/ρ(above) / μ/ρ(below). */
export function absorptionEdge(element: string, aboveKev: number): { E: number; jump: number } {
  const r = T.elements[element].rows;
  for (let i = 1; i < r.length; i++)
    if (r[i][0] === r[i - 1][0] && r[i][0] * 1000 > aboveKev) return { E: r[i][0] * 1000, jump: r[i][1] / r[i - 1][1] };
  throw new Error(`no edge above ${aboveKev} keV for ${element}`);
}
