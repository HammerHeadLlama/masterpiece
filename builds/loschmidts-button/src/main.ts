// Milestone 1 placeholder: run the blob forward and draw it. Replaced in milestone 4.
import { SIGMA } from './gas';
import { blob } from './setup';

const PX_PER_SIGMA = 7;
const SPEED = 8; // time units per second of animation
const T_MAX = 400;

const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') ?? 1) >>> 0;

const gas = blob(seed);
const E0 = gas.energy();
const px = new Float64Array(gas.N);
const py = new Float64Array(gas.N);

const canvas = document.getElementById('box') as HTMLCanvasElement;
canvas.width = canvas.height = gas.L * PX_PER_SIGMA;
const ctx = canvas.getContext('2d')!;
const roT = document.getElementById('ro-t')!;
const roC = document.getElementById('ro-c')!;
const roE = document.getElementById('ro-e')!;

let target = 0;

function draw(): void {
  gas.positionsAt(target, px, py);
  const color = getComputedStyle(document.documentElement).getPropertyValue('--disk').trim();
  const s = canvas.width / gas.L; // px per sigma
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = color;
  const r = (SIGMA / 2) * s;
  for (let i = 0; i < gas.N; i++) {
    ctx.beginPath();
    // Flip y so the box reads with y up.
    ctx.arc(px[i] * s, canvas.height - py[i] * s, r, 0, 2 * Math.PI);
    ctx.fill();
  }
  roT.textContent = target.toFixed(2);
  roC.textContent = gas.collisionsPerDisk().toFixed(2);
  roE.textContent = Math.abs(gas.energy() / E0 - 1).toExponential(1);
}

function frame(): void {
  // Fixed increment per frame, never wall-clock time.
  target = Math.min(T_MAX, target + SPEED / 60);
  gas.runUntil(target);
  draw();
  if (target < T_MAX) requestAnimationFrame(frame);
}

draw();
requestAnimationFrame(frame);
