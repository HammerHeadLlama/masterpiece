#!/usr/bin/env node
// Runs the build and the test suite, then rewrites the README gate table and the quoted
// gate 10 sentence from the [gateN] log lines. Tolerance and prototype columns quote SPEC.md;
// the Measured column and the quote come only from this test run.
//
//   npm run readme:gates -- --browser-checked=2026-11-27
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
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
for (const m of plain.matchAll(/^\[gate(\d+)\] (.*)$/gm)) (logs[m[1]] ??= []).push(m[2].trim());
const need = (g, re) => {
  const line = (logs[g] ?? []).find((l) => re.test(l));
  if (!line) throw new Error(`gate ${g}: no log line matching ${re}`);
  return line.match(re);
};
/** Every line of gate g matching re (which captures the seed first), sorted by seed. */
const bySeed = (g, re, n) => {
  const rows = (logs[g] ?? [])
    .map((l) => l.match(re))
    .filter(Boolean)
    .sort((a, b) => Number(a[1]) - Number(b[1]));
  if (rows.length !== n) throw new Error(`gate ${g}: expected ${n} lines matching ${re}, got ${rows.length}`);
  return rows;
};
const col = (rows, k, f = (v) => v) => rows.map((r) => f(r[k])).join(' / ');
const pct = (v) => `${Number(v) > 0 ? '+' : ''}${v}%`;
const sci = (v) => Number(v).toExponential(1);

// Gate 1
const g1h = need(1, /head-on: t_c = (\S+), v = \((.*?)\), x\(5\) = \((.*?)\)/);
const g1g = need(1, /glancing: t_c - \(10 - 1\/sqrt2\) = (\S+),.*v_A\.v_B = (\S+)/);
const g1d = need(1, /one disk: hits = (\d+), r\(40\) = \((.*?)\), v = \((.*?)\)/);
// Gate 2
const g2 = bySeed(
  2,
  /seed (\d+): (\d+) pair collisions .*max \|E\/E0-1\| = (\S+), min gap = (\S+), max wall excursion = (\S+), decreasing event times = (\d+)/,
  3,
);
// Gate 3
const g3a = need(3, /two runs: (\w+) vs (\w+)/);
const g3b = need(3, /one call vs 1,000 steps: (\w+) vs (\w+)/);
const same = (m) => (m[1] === m[2] ? `identical (${m[1].slice(0, 8)}…)` : 'DIFFERENT');
// Gates 4-6
const g4 = bySeed(4, /seed (\d+): nu = (\S+), nu_E = (\S+) .*?, (-?[\d.]+)% over/, 3);
const g5 = bySeed(5, /seed (\d+): Z = (\S+), 1 \+ 2 eta chi = (\S+), (-?[\d.]+)%/, 3);
const g6k0 = need(6, /max \|kappa\(0\) - 1\| = (\S+)/)[1];
const g6 = bySeed(6, /seed (\d+): mean kappa = (\S+), 2N\/\(N\+1\) = (\S+)/, 3);
// Gate 7
const g7m = need(7, /S_ideal\(256, 64\) = (\S+), multinomial mean = (\S+), diff = (\S+)/);
const g7b0 = need(7, /blob max \|S\(0\) - ln 4\| = (\S+)/)[1];
const g7e = bySeed(7, /equilibrium seed (\d+): mean S - S_ideal = (\S+) \(excluded-volume prediction (\S+)\)/, 3);
const g7p = bySeed(7, /blob seed (\d+): mean S\(100\.\.240\) - S_ideal = (\S+)/, 3);
// Gates 8-9
const rev = (g, tag, n) =>
  bySeed(
    g,
    new RegExp(
      `seed (\\d+) ${tag}: final Delta = (\\S+), home = (\\d+)/256, exact partner reversals = (\\d+)/256, S\\(t_r\\) - S_ideal = (\\S+), S_end - ln 4 = (\\S+), S_end - S_ideal = (\\S+), \\|E/E0-1\\| = (\\S+)`,
    ),
    n,
  );
const g8a = rev(8, 't_r = 20', 3);
const g8b = rev(8, 't_r = 32', 3);
const g9a = rev(9, 't_r = 32 eps = 1e-3', 3);
const g9b = rev(9, 't_r = 150', 3);
// Gate 10
const g10f = need(10, /forward\s+t\* = .*; R\^2 = (\S+)/)[1];
const g10b = need(10, /backward s\* = .*; R\^2 = (\S+)/)[1];
const g10s = need(10, /slope: forward (\S+), backward (\S+) time per decade; x nu = (\S+): forward (\S+), backward (\S+) collisions per disk per decade/);
const g10r = need(10, /backward\/forward slope = (\S+) \(seeds 1-8: (\S+), seeds 9-16: (\S+)\)/);
const g10z = need(10, /eps = 0: seed-mean s\* = (\S+), fit at 2\^-46 = (\S+) \((-?[\d.]+)%\), equivalent nudge = (\S+) sigma/);
const seeds10 = plain.match(/Gate 10: sensitivity law \((\d+) equilibrium seeds\)/)[1];
const maxAbs = (rows, k) => Math.max(...rows.map((r) => Math.abs(Number(r[k]))));

const rows = [
  ['Gate', 'Check', 'Tolerance', 'Spec prototype', 'Measured (seed 1 / 2 / 3)'],
  ['0', 'build, tests, page', 'succeed; no console errors', 'n/a',
    `build ok; ${summary[1]}/${summary[2]} tests pass; ` +
      (browserChecked ? `console clean (browser check ${browserChecked})` : 'browser check not recorded')],
  ['1', 'head-on contact, velocities, x(5); glancing contact, v_A·v_B; one disk after 40', '1e-12', 'n/a',
    `t_c = ${g1h[1]}, v = (${g1h[2]}), x(5) = (${g1h[3]}); contact error ${g1g[1]}, v_A·v_B = ${sci(g1g[2])}; ${g1d[1]} hits, back at (${g1d[2]}) with v = (${g1d[3]})`],
  ['2', 'blob to t = 240: \\|E/E₀ − 1\\|; min gap; wall excursion; decreasing event times', '< 1e-12; > −1e-9σ; < 1e-9σ; 0',
    '≤ 2.2e-16 (4,300 collisions); −3.2e-13 (equilibrium)',
    `${col(g2, 3, sci)}; ${col(g2, 4, sci)}; ${col(g2, 5, sci)}; ${col(g2, 6)}`],
  ['3', 'SHA-256 of the state: same seed twice; one runUntil(100) vs 1,000 steps', 'identical', 'n/a', `${same(g3a)}; ${same(g3b)}`],
  ['4', 'collision frequency ν vs Enskog ν_E', 'within 3%', '+1.1%, −0.1%, −0.2%', col(g4, 4, pct)],
  ['5', 'wall pressure Z vs 1 + 2ηχ', 'within 2%', '+0.1%, −0.1%, +0.1%', col(g5, 4, pct)],
  ['6', 'κ(0); mean κ vs 2N/(N + 1) = 1.99222', '1e-12; ±0.05', 'n/a; 1.981, 1.980, 1.984', `${sci(g6k0)}; ${col(g6, 2)}`],
  ['7', 'S_ideal vs 20,000 multinomial samples; blob S(0) − ln 4; equilibrium S̄ − S_ideal; blob mean S(100–240) − S_ideal',
    '0.002; 1e-12; (0, 0.03); ±0.06', '4.0278; n/a; +0.0143, +0.0130, +0.0125; +0.014, +0.004, +0.029',
    `${g7m[1]} vs ${g7m[2]}; ${sci(g7b0)}; ${col(g7e, 2)} (prediction ${g7e[0][3]}); ${col(g7p, 2)}`],
  ['8', 't_r = 20: final Δ, exact partner reversals, S_end − ln 4. t_r = 32: S(32) − S_ideal, final Δ, disks home',
    '< 1e-5σ, 256/256, 1e-12; > −0.1, < 1e-2σ, 256', '3.1e-9 to 7.2e-9, 256/256; within 0.02, 2.4e-7 to 4.7e-5, 256',
    `${col(g8a, 2, sci)}, ${col(g8a, 4)}, ${col(g8a, 6, sci)}. ${col(g8b, 5)}, ${col(g8b, 2, sci)}, ${col(g8b, 3)}`],
  ['9', 't_r = 32, ε = 1e-3: final Δ, home. t_r = 150, no nudge: final Δ, home, S_end − S_ideal, \\|E/E₀ − 1\\|',
    '> 1σ, < 64; > 5σ, < 13, > −0.15, < 1e-12', '5.4 to 9.2, 9 to 21; 29.4 to 30.2, 0, −0.009 to +0.010',
    `${col(g9a, 2, (v) => Number(v).toFixed(2))}, ${col(g9a, 3)}. ${col(g9b, 2, (v) => Number(v).toFixed(1))}, ${col(g9b, 3)}, ${col(g9b, 7)}, max ${sci(maxAbs(g9b, 8))}`],
  ['10', `${seeds10} equilibrium seeds: R² of t*, s* vs ln(1/ε); backward/forward slope; ε = 0 horizon vs fit at 2⁻⁴⁶; slope`,
    '> 0.99; within 20% of 1; within 15%; logged', '0.9998, 0.9986; 1.001; 47.2 vs 47.5; 3.70 time and 0.393 collisions per disk per decade',
    `${g10f}, ${g10b}; ${g10r[1]} (halves ${g10r[2]}, ${g10r[3]}); ${g10z[1]} vs ${g10z[2]} (${pct(g10z[3])}), equivalent nudge ${g10z[4]}σ; ` +
      `backward ${g10s[2]} time and ${g10s[5]} collisions per disk per decade (forward ${g10s[1]}, ${g10s[4]})`],
];
const table = [
  `| ${rows[0].join(' | ')} |`,
  `|${rows[0].map(() => '---').join('|')}|`,
  ...rows.slice(1).map((r) => `| ${r.join(' | ')} |`),
].join('\n');

const quote =
  `Each extra collision per disk costs about ${(1 / Number(g10s[5])).toFixed(1)} decimal digits of precision: ` +
  `over ${seeds10} seeds (gate 10) the film loses one decade every ${Number(g10s[2]).toFixed(2)} σ/v₀ run backwards ` +
  `and every ${Number(g10s[1]).toFixed(2)} σ/v₀ run forwards.`;

function replaceBlock(text, name, body, inline = false) {
  const start = `<!-- ${name}:start -->`;
  const end = `<!-- ${name}:end -->`;
  const i = text.indexOf(start);
  const j = text.indexOf(end);
  if (i < 0 || j < i) throw new Error(`README is missing the ${name} markers`);
  const sep = inline ? '' : '\n';
  return `${text.slice(0, i + start.length)}${sep}${body}${sep}${text.slice(j)}`;
}

let readme = readFileSync(readmePath, 'utf8');
readme = replaceBlock(readme, 'gates', table);
readme = replaceBlock(readme, 'quote', quote, true);
writeFileSync(readmePath, readme);
console.log(quote);
console.log(table);
