#!/usr/bin/env node
// Turns the committed IAEA LiveChart + NIST downloads in data/raw into the JSON the app imports.
// Nothing here computes physics: it only reshapes tables. Run: npm run bake
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const raw = (f) => join(root, 'data', 'raw', f);
const outDir = join(root, 'src', 'data');
mkdirSync(outDir, { recursive: true });

function parseCsv(path) {
  if (!existsSync(path)) return [];
  const lines = readFileSync(path, 'utf8').split(/\r?\n/).filter((l) => l.trim() !== '');
  if (lines.length < 2) return [];
  const head = lines[0].split(',');
  return lines.slice(1).map((l) => {
    const cells = l.split(',');
    const row = {};
    head.forEach((h, i) => {
      // duplicate header names (unc_me twice in *_bm): keep the first
      if (!(h in row)) row[h] = cells[i] ?? '';
    });
    return row;
  });
}
const num = (s) => {
  if (s === undefined || s === null || String(s).trim() === '') return null;
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
};

// ---------- nuclides (columnar) ----------
const gs = parseCsv(raw('ground_states.csv'));
const cols = {
  z: [], n: [], sym: [], hl: [], hlText: [], jp: [], modes: [], ba: [], me: [], mass: [], sys: [],
  sn: [], sp: [], qa: [], qbm: [], qec: [], abund: [],
};
for (const r of gs) {
  const z = num(r.z);
  const n = num(r.n);
  if (z === null || n === null) continue;
  cols.z.push(z);
  cols.n.push(n);
  cols.sym.push(r.symbol);
  const stable = r.half_life === 'STABLE';
  cols.hl.push(stable ? -1 : num(r.half_life_sec));
  cols.hlText.push(stable ? 'stable' : r.half_life ? `${r.operator_hl ? r.operator_hl + ' ' : ''}${r.half_life} ${r.unit_hl}`.trim() : '');
  cols.jp.push(r.jp || '');
  const modes = [];
  for (const k of [1, 2, 3]) {
    const m = r[`decay_${k}`];
    if (m) modes.push([m, num(r[`decay_${k}_%`])]);
  }
  cols.modes.push(modes);
  cols.ba.push(num(r.binding));
  cols.me.push(num(r.massexcess));
  cols.mass.push(num(r.atomic_mass));
  cols.sys.push(r.me_systematics === 'Y' ? 1 : 0);
  cols.sn.push(num(r.sn));
  cols.sp.push(num(r.sp));
  cols.qa.push(num(r.qa));
  cols.qbm.push(num(r.qbm));
  cols.qec.push(num(r.qec));
  cols.abund.push(num(r.abundance));
}
writeFileSync(join(outDir, 'nuclides.json'), JSON.stringify(cols));
console.log(`nuclides.json: ${cols.z.length} nuclides`);

// ---------- decay schemes for curated sources ----------
const SOURCES = [
  { key: '60co', z: 27, n: 33 },
  { key: '137cs', z: 55, n: 82 },
  { key: '22na', z: 11, n: 11 },
  { key: '133ba', z: 56, n: 77 },
  { key: '241am', z: 95, n: 146 },
  { key: '232u', z: 92, n: 140 },
  { key: '226ra', z: 88, n: 138 },
  { key: '99tc', z: 43, n: 56 },
];
const schemes = {};
for (const s of SOURCES) {
  const g = parseCsv(raw(`${s.key}_g.csv`));
  const a = parseCsv(raw(`${s.key}_a.csv`));
  const bm = parseCsv(raw(`${s.key}_bm.csv`));
  const bp = parseCsv(raw(`${s.key}_bp.csv`));
  const ground = (r) => (num(r.p_energy) ?? 0) === 0;
  const isomerRows = g.filter((r) => !ground(r));
  const gammas = [];
  const xrays = [];
  for (const r of g.filter(ground)) {
    const e = num(r.energy);
    const I = num(r.intensity);
    if (e === null || I === null) continue;
    const from = num(r.start_level_energy);
    const to = num(r.end_level_energy);
    if (from === null || to === null) xrays.push({ e, I });
    else gammas.push({ e, I, from, to, alpha: num(r.conversion_coeff) ?? 0, mult: r.multipolarity || '' });
  }
  const anyRow = [...g, ...a, ...bm, ...bp].find(ground);
  const daughter = anyRow ? { z: num(anyRow.d_z), n: num(anyRow.d_n), sym: anyRow.d_symbol } : null;
  schemes[s.key] = {
    z: s.z,
    n: s.n,
    sym: anyRow?.p_symbol ?? '',
    jp: anyRow?.jp ?? '',
    hlText: anyRow ? `${anyRow.half_life} ${anyRow.unit_hl}` : '',
    hlSec: num(anyRow?.half_life_sec),
    q: num(anyRow?.q),
    daughter,
    gammas,
    xrays,
    alphas: a.filter(ground).map((r) => ({ e: num(r.energy), I: num(r.intensity), level: num(r.daughter_level_energy) })).filter((x) => x.e !== null && x.I !== null),
    betaMinus: bm.filter(ground).map((r) => ({ eMax: num(r.max_energy), eMean: num(r.mean_energy), I: num(r.intensity_beta), level: num(r.daughter_level_energy) })).filter((x) => x.I !== null),
    betaPlus: bp.filter(ground).map((r) => ({ eMean: num(r.mean_energy), I: num(r.intensity_beta), level: num(r.daughter_level_energy) })).filter((x) => x.I !== null),
    isomer: isomerRows.length
      ? {
          energy: num(isomerRows[0].p_energy),
          hlText: `${isomerRows[0].half_life} ${isomerRows[0].unit_hl}`,
          jp: isomerRows[0].jp,
          modes: [...new Set(isomerRows.map((r) => `${r.decay} ${r['decay_%']}%`))],
        }
      : null,
  };
  // Daughter adopted levels (ENSDF via IAEA LiveChart, fields=levels) for the level-scheme Jπ labels.
  // Kept only up to the highest level the decay feeds or a gamma starts from.
  if (daughter) {
    const a = daughter.z + daughter.n;
    const file = daughter.z === 28 && a === 60 ? 'ni60_levels.csv' : `${a}${String(daughter.sym).toLowerCase()}_levels.csv`;
    const top = Math.max(0, ...gammas.map((x) => x.from), ...schemes[s.key].alphas.map((x) => x.level ?? 0),
      ...schemes[s.key].betaMinus.map((x) => x.level ?? 0), ...schemes[s.key].betaPlus.map((x) => x.level ?? 0));
    schemes[s.key].levels = parseCsv(raw(file))
      .map((r) => ({ e: num(r.energy), jp: r.jp || '' }))
      .filter((l) => l.e !== null && l.e <= top + 2);
  }
}
// Ni-60 adopted levels (for the Co-60 card)
schemes.ni60Levels = parseCsv(raw('ni60_levels.csv'))
  .map((r) => ({ e: num(r.energy), jp: r.jp, hl: `${r.half_life} ${r.unit_hl}`.trim() }))
  .filter((l) => l.e !== null && l.e <= 2600);
writeFileSync(join(outDir, 'schemes.json'), JSON.stringify(schemes, null, 1));
console.log(`schemes.json: ${SOURCES.length} sources`);

// ---------- attenuation (NIST XrayMassCoef) ----------
function nistTable(file) {
  const html = readFileSync(raw(file), 'utf8');
  const rows = [];
  const re = /<TD>([0-9.]+E[-+][0-9]+)<\/TD>\s*<TD>([0-9.]+E[-+][0-9]+)<\/TD>\s*<TD>([0-9.]+E[-+][0-9]+)<\/TD>/g;
  let m;
  while ((m = re.exec(html))) {
    const row = [Number(m[1]), Number(m[2]), Number(m[3])];
    const last = rows[rows.length - 1];
    if (last && last[0] === row[0] && last[1] === row[1]) continue; // duplicated row
    rows.push(row);
  }
  // keep only strictly-sorted energies; at an absorption edge the energy repeats (below, above)
  return rows;
}
const NA = 6.02214076e23;
const na = nistTable('nist_z11.html');
const iod = nistTable('nist_z53.html');
const ge = nistTable('nist_ge.html');
writeFileSync(
  join(outDir, 'attenuation.json'),
  JSON.stringify({
    source: 'NIST XrayMassCoef (Hubbell & Seltzer), total mu/rho incl. coherent, cm^2/g; energies MeV',
    elements: {
      Na: { Z: 11, A: 22.98977, rows: na },
      I: { Z: 53, A: 126.90447, rows: iod },
      Ge: { Z: 32, A: 72.63, rows: ge },
    },
    materials: {
      NaI: { density: 3.667, parts: [['Na', 22.98977 / 149.894], ['I', 126.90447 / 149.894]] },
      Ge: { density: 5.323, parts: [['Ge', 1]] },
    },
    avogadro: NA,
  }),
);
console.log(`attenuation.json: Na ${na.length}, I ${iod.length}, Ge ${ge.length} rows`);
