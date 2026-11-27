#!/usr/bin/env node
// Runs gate 10 and writes src/measured.json from its [gate10] log lines, so the
// page can quote the 16-seed sensitivity fit without a hand-typed number.
//
//   npm run measure
import { execSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let out;
try {
  out = execSync('npx vitest run tests/sensitivity.test.ts --reporter=verbose', {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
} catch (e) {
  process.stdout.write(e.stdout ?? '');
  console.error('Gate 10 failed: src/measured.json not updated.');
  process.exit(1);
}
const plain = out.replace(/\x1b\[[0-9;]*m/g, '');
const summary = plain.match(/Tests\s+(\d+) passed \((\d+)\)/);
if (!summary || summary[1] !== summary[2]) {
  console.error('Not every gate 10 test passed: src/measured.json not updated.');
  process.exit(1);
}
const slope = plain.match(
  /\[gate10\] slope: forward ([\d.]+), backward ([\d.]+) time per decade; x nu = ([\d.]+): forward ([\d.]+), backward ([\d.]+) collisions per disk per decade/,
);
const ratio = plain.match(/\[gate10\] backward\/forward slope = ([\d.]+)/);
const seeds = plain.match(/Gate 10: sensitivity law \((\d+) equilibrium seeds\)/);
if (!slope || !ratio || !seeds) {
  console.error('Gate 10 log lines not found: src/measured.json not updated.');
  process.exit(1);
}
const measured = {
  source: 'tests/sensitivity.test.ts (gate 10)',
  generated: new Date().toISOString().slice(0, 10),
  seeds: Number(seeds[1]),
  forwardTimePerDecade: Number(slope[1]),
  backwardTimePerDecade: Number(slope[2]),
  collisionRate: Number(slope[3]),
  forwardCollisionsPerDecade: Number(slope[4]),
  backwardCollisionsPerDecade: Number(slope[5]),
  backwardOverForward: Number(ratio[1]),
};
writeFileSync(join(root, 'src/measured.json'), JSON.stringify(measured, null, 2) + '\n');
console.log(measured);
