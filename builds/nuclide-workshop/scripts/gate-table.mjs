#!/usr/bin/env node
// Runs the build and the test suite, then rewrites the README gate table from the [gateN] log lines.
// Tolerance and prototype columns quote SPEC.md; the Measured column comes only from this test run.
//
//   npm run readme:gates -- --browser-checked=2026-12-07
import { execSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const readmePath = join(root, 'README.md');
const browserArg = process.argv.find((a) => a.startsWith('--browser-checked='));
const browserChecked = browserArg ? browserArg.split('=')[1] : null;

execSync('npm run build', { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
let out;
try {
  out = execSync('npx vitest run --reporter=verbose', { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
} catch (e) {
  process.stdout.write(e.stdout ?? '');
  console.error('Tests failed: README not updated.');
  process.exit(1);
}
const plain = out.replace(/\x1b\[[0-9;]*m/g, '');
const summary = plain.match(/Tests\s+(\d+) passed \((\d+)\)/);
if (!summary || summary[1] !== summary[2] || /\bfailed\b/.test(plain)) {
  console.error('Not every test passed: README not updated.');
  process.exit(1);
}

const logs = {};
for (const m of plain.matchAll(/^\[gate([\w.]+)\] (.*)$/gm)) (logs[m[1]] ??= []).push(m[2].trim());
const measured = (g, n) => {
  const l = logs[g] ?? [];
  if (l.length !== n) throw new Error(`gate ${g}: expected ${n} log lines, got ${l.length}`);
  return l.join('; ').replace(/\|/g, '\|');
};

const rows = [
  ['Gate', 'Check', 'Tolerance', 'Spec prototype', 'Measured'],
  ['1', 'nuclide and stable counts; max B/A; min mass per nucleon', 'exact', '3386, 244; Ni-62; Fe-56', measured(1, 3)],
  ['2', 'SEMF least-squares coefficients (MeV), n, RMS', '±0.001 each; n exact', '15.4138, 16.8602, 0.6952, 22.4975, 12.0278; 2484; 3.3130', measured(2, 1)],
  ['3', 'magic numbers as peaks of mean residual (none supplied)', 'N ⊇ {50, 82, 125 or 126}; Z ⊇ {50, 82}', 'N 16, 50, 82, 125; Z 50, 82', measured(3, 1)],
  ['4', 'Qα, Qβ− recomputed from mass excesses vs table', '≤ 0.002 keV', 'n 2376, worst 0.00097; n 2249, worst 0.0010', measured(4, 1)],
  ['5', 'natural chains U-238, U-235, Th-232', 'exact', '8α 6β−; 7α 4β−; 6α 4β−', measured(5, 3)],
  ['6', 'KN closed-form σ vs Simpson; Co-60 edges and backscatter', '1e-9 relative; 0.01 keV', '≤ 3.6e-13; 963.42, 1118.10, 209.81, 214.39', measured(6, 2)],
  ['7', 'KN cosθ sampler, 2e5 samples at 1332.5 keV', 'χ²/dof < 1.6, max |z| < 4.5', '≈ 1.0, 2.6', measured(7, 1)],
  ['8', 'pencil beam through 2 cm NaI at 662 keV', 'exp(−μH) within 4σ; KN dσ/dT χ²/dof < 1.6', 'n/a', measured(8, 2)],
  ['9', 'true-coincidence sum peak vs ε₁ε₂ at 1 cm; fall-off to 10 cm', '4σ; ratio < 0.2', 'n/a', measured(9, 2)],
  ['10', 'γγ correlation fit a₂, a₄ from 1e6 samples', 'within 4σ of 1/8, 1/24', '0.1209 ± 0.0095, 0.0477 ± 0.0109', measured(10, 1)],
  ['11', 'tsc + vite build; page in a browser', 'clean; no console errors', 'n/a',
    `build ok; ${summary[1]}/${summary[2]} tests pass; ` + (browserChecked ? `console clean (browser check ${browserChecked})` : 'browser check not recorded')],
  ['12', 'per-decay photon yields over 1e6 decays', 'within 4σ of the tables', 'n/a', measured(12, 5)],
  ['13', 'sideband net peak area vs true full-energy events', '|z| < 4', 'n/a', measured(13, 3)],
];
// Station gates: src/stations/<id>/gates.json = [{ "gate": "bateman.1", "check": "...", "tolerance": "...",
// "prototype": "...", "lines": 1 }]. Tests print "[gatebateman.1] <measured>" exactly `lines` times.
const stationsDir = join(root, 'src', 'stations');
if (existsSync(stationsDir)) {
  for (const id of readdirSync(stationsDir).sort()) {
    const f = join(stationsDir, id, 'gates.json');
    if (!existsSync(f)) continue;
    for (const g of JSON.parse(readFileSync(f, 'utf8'))) rows.push([g.gate, g.check, g.tolerance, g.prototype ?? 'n/a', measured(g.gate, g.lines)]);
  }
}
const table = [
  `| ${rows[0].join(' | ')} |`,
  `|${rows[0].map(() => '---').join('|')}|`,
  ...rows.slice(1).map((r) => `| ${r.join(' | ')} |`),
].join('\n');

const readme = readFileSync(readmePath, 'utf8');
const start = '<!-- gates:start -->';
const end = '<!-- gates:end -->';
const i = readme.indexOf(start);
const j = readme.indexOf(end);
if (i < 0 || j < i) throw new Error('README is missing the gate markers');
writeFileSync(readmePath, `${readme.slice(0, i + start.length)}\n${table}\n${readme.slice(j)}`);
console.log(table);
