import type { Nuclide } from '../../physics/nuclides';
import { label } from '../../physics/nuclides';
import { Rng } from '../../physics/rng';
import type { MountStation } from '../types';
import { cfont, TEACHER_EVENT, THEME_EVENT } from '../../ui/teacher';
import {
  LIVE_OPTS, bMaxFor, binIndex, chiSquare, degEdges, derive, dNdTheta, expectedInBin, fire,
  recoverR, scanEnergy, touchedFraction, type Derived, type ScanPoint, type Setup,
} from './physics';
import './rutherford.css';

const DEG = Math.PI / 180;
const THETA_MIN = 10 * DEG;
const EDGES = degEdges(10, 180, 5);
const NB = EDGES.length - 1;
const MAX_TRACKS = 60;
const SCAN_N = 2000;
const SCAN_STEPS = 21;
const MAX_FIRED = 2e6;

interface Track { pts: number[]; touched: boolean; flip: number }

function fmt(x: number, p = 3): string {
  if (!isFinite(x)) return '–';
  const a = Math.abs(x);
  if (a !== 0 && (a < 1e-3 || a >= 1e5)) return x.toExponential(2);
  return a >= 10 ** p ? x.toFixed(0) : x.toPrecision(p);
}

function css(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888';
}

function sizeCanvas(c: HTMLCanvasElement): CanvasRenderingContext2D {
  const dpr = window.devicePixelRatio || 1;
  const w = c.clientWidth || 300, h = c.clientHeight || 200;
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
  }
  const g = c.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  return g;
}

export const mount: MountStation = (host: HTMLElement, nu: Nuclide) => {
  host.innerHTML = `
    <p class="rf-lede">α particles of energy E fly at a bare <b>${label(nu)}</b> nucleus (Z = ${nu.z}).
    Every track is integrated numerically; the histogram is compared with Rutherford's formula with no free normalisation.</p>
    <div class="rf-controls">
      <label>α energy E <input type="range" class="rf-E" min="1" max="60" step="0.1" value="7.7"> <output class="rf-Eo"></output> MeV</label>
      <label>r₀ <input type="range" class="rf-r0" min="1" max="1.6" step="0.01" value="1.2"> <output class="rf-r0o"></output> fm</label>
      <label>rate <select class="rf-rate"><option value="20">20 / frame</option><option value="100" selected>100 / frame</option><option value="400">400 / frame</option></select></label>
      <button type="button" class="btn primary rf-run">Pause</button>
      <button type="button" class="btn rf-reset">Reset</button>
      <button type="button" class="btn rf-scan">Energy scan</button>
      <label class="rf-chk"><input type="checkbox" class="rf-log" checked> log y</label>
    </div>
    <div class="rf-grid">
      <figure><canvas class="rf-tracks" role="img"></canvas>
        <figcaption>Last ${MAX_TRACKS} tracks near the nucleus. Grey: elastic. Red: reached the contact radius R (absorbed, removed from the histogram). Dashed circle: head-on distance d.</figcaption></figure>
      <figure><canvas class="rf-hist" role="img"></canvas>
        <figcaption>Counts per 5° bin. Line: Rutherford dN/dθ·Δθ; ticks: its exact per-bin integral. Red: touched events.</figcaption></figure>
    </div>
    <dl class="rf-read"></dl>
    <div class="rf-scanbox" hidden>
      <figure><canvas class="rf-scanplot" role="img"></canvas>
        <figcaption class="rf-scancap"></figcaption></figure>
    </div>
    <p class="rf-note">Assumptions: target fixed (no recoil correction), non-relativistic α, bare nucleus (no electron screening),
    black-disc contact at R = r₀(A<sup>1/3</sup> + 4<sup>1/3</sup>), single scattering, beam uniform over a disc so every α scatters by at least 10°.</p>`;

  const q = <T extends Element>(s: string) => host.querySelector(s) as T;
  const eIn = q<HTMLInputElement>('.rf-E'), eOut = q<HTMLOutputElement>('.rf-Eo');
  const rIn = q<HTMLInputElement>('.rf-r0'), rOut = q<HTMLOutputElement>('.rf-r0o');
  const rateSel = q<HTMLSelectElement>('.rf-rate');
  const runBtn = q<HTMLButtonElement>('.rf-run'), resetBtn = q<HTMLButtonElement>('.rf-reset');
  const scanBtn = q<HTMLButtonElement>('.rf-scan'), logChk = q<HTMLInputElement>('.rf-log');
  const cTracks = q<HTMLCanvasElement>('.rf-tracks'), cHist = q<HTMLCanvasElement>('.rf-hist');
  const cScan = q<HTMLCanvasElement>('.rf-scanplot'), scanBox = q<HTMLDivElement>('.rf-scanbox');
  const scanCap = q<HTMLElement>('.rf-scancap'), read = q<HTMLDListElement>('.rf-read');

  let s: Setup = { Z: nu.z, A: nu.a, E: 7.7, r0: 1.2, thetaMin: THETA_MIN };
  let dv: Derived = derive(s);
  let seed = 1;
  let rng = new Rng(seed);
  let elastic = new Float64Array(NB), touchedB = new Float64Array(NB);
  let N = 0, nTouched = 0;
  let tracks: Track[] = [];
  // reduced motion: start paused, the student presses Fire to begin the stream
  let running = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  let dirty = true;
  let scan: { energies: number[]; pts: ScanPoint[]; rng: Rng; r0: number } | null = null;
  let scanResult: { R: number; r0: number; pts: ScanPoint[]; Rin: number } | null = null;

  const viewHalf = () => Math.max(4 * dv.d, 2.5 * dv.R); // fm

  function reset(): void {
    s = { ...s, E: +eIn.value, r0: +rIn.value };
    dv = derive(s);
    rng = new Rng(++seed);
    elastic = new Float64Array(NB);
    touchedB = new Float64Array(NB);
    N = 0; nTouched = 0; tracks = [];
    eOut.value = s.E.toFixed(1);
    rOut.value = s.r0.toFixed(2);
    dirty = true;
  }

  function shoot(k: number): void {
    const W = viewHalf();
    const opts = { ...LIVE_OPTS, recordInside: (1.5 * W) / dv.d };
    for (let i = 0; i < k && N < MAX_FIRED; i++) {
      const sh = fire(s, rng, opts);
      N++;
      const j = binIndex(sh.theta, EDGES);
      if (sh.touched) { nTouched++; if (j >= 0) touchedB[j]++; } else if (j >= 0) elastic[j]++;
      if (sh.path && sh.bt * dv.d < 1.2 * W) {
        tracks.push({ pts: sh.path, touched: sh.touched, flip: rng.next() < 0.5 ? -1 : 1 });
        if (tracks.length > MAX_TRACKS) tracks.shift();
      }
    }
    dirty = true;
  }

  // ---------- drawing ----------
  function drawTracks(): void {
    const g = sizeCanvas(cTracks);
    const w = cTracks.clientWidth, h = cTracks.clientHeight;
    const W = viewHalf(), sc = Math.min(w, h) / (2 * W), cx = w / 2, cy = h / 2;
    const fg = css('--fg'), muted = css('--muted'), acc = css('--accent');
    g.lineWidth = 1;
    for (const t of tracks) {
      g.strokeStyle = t.touched ? acc : muted;
      g.globalAlpha = t.touched ? 0.9 : 0.55;
      g.beginPath();
      for (let i = 0; i < t.pts.length; i += 2) {
        if (t.touched && Math.hypot(t.pts[i], t.pts[i + 1]) * dv.d < dv.R) break; // absorbed at contact
        const X = cx + t.pts[i] * dv.d * sc, Y = cy - t.flip * t.pts[i + 1] * dv.d * sc;
        if (i === 0) g.moveTo(X, Y); else g.lineTo(X, Y);
      }
      g.stroke();
    }
    g.globalAlpha = 1;
    g.fillStyle = fg;
    g.beginPath(); g.arc(cx, cy, Math.max(2, dv.R * sc), 0, 2 * Math.PI); g.fill();
    g.setLineDash([4, 4]); g.strokeStyle = muted;
    g.beginPath(); g.arc(cx, cy, dv.d * sc, 0, 2 * Math.PI); g.stroke();
    g.setLineDash([]);
    // scale bar: a round number of fm near a fifth of the view
    const raw = (2 * W) / 5, p = 10 ** Math.floor(Math.log10(raw));
    const bar = [1, 2, 5, 10].map((m) => m * p).filter((v) => v <= raw).pop() ?? p;
    g.strokeStyle = fg; g.lineWidth = 2;
    g.beginPath(); g.moveTo(12, h - 14); g.lineTo(12 + bar * sc, h - 14); g.stroke();
    g.fillStyle = fg; g.font = cfont(11, css('--font-num'));
    g.fillText(`${fmt(bar, 2)} fm`, 12, h - 20);
    g.fillText('beam →', 12, 16);
    cTracks.setAttribute('aria-label', `Trajectories: ${tracks.length} shown, view ±${fmt(W)} fm, d = ${fmt(dv.d)} fm, R = ${fmt(dv.R)} fm`);
  }

  function drawHist(): void {
    const g = sizeCanvas(cHist);
    const w = cHist.clientWidth, h = cHist.clientHeight;
    const L = 46, Rm = 10, T = 10, B = 28, pw = w - L - Rm, ph = h - T - B;
    const fg = css('--fg'), muted = css('--muted'), acc = css('--accent'), blue = css('--blue'), grid = css('--grid');
    const bm = bMaxFor(THETA_MIN), logY = logChk.checked;
    const exp = Array.from({ length: NB }, (_, j) => expectedInBin(N, EDGES[j], EDGES[j + 1], bm));
    let ymax = 1;
    for (let j = 0; j < NB; j++) ymax = Math.max(ymax, elastic[j] + touchedB[j], exp[j]);
    const ymin = logY ? Math.max(0.3, Math.min(...exp.filter((e) => e > 0), 1) / 3) : 0;
    const Y = (v: number) => {
      if (logY) {
        const lv = Math.log10(Math.max(v, ymin)), a = Math.log10(ymin), b = Math.log10(ymax * 1.6);
        return T + ph * (1 - (lv - a) / (b - a));
      }
      return T + ph * (1 - v / (ymax * 1.1));
    };
    const X = (th: number) => L + (pw * th) / Math.PI;
    // axes + grid
    g.strokeStyle = grid; g.fillStyle = muted; g.font = cfont(11, css('--font-num')); g.lineWidth = 1;
    for (let d = 0; d <= 180; d += 30) {
      g.beginPath(); g.moveTo(X(d * DEG), T); g.lineTo(X(d * DEG), T + ph); g.stroke();
      xLabel(g, `${d}°`, X(d * DEG), w, h - 12);
    }
    if (logY) {
      for (let e = Math.ceil(Math.log10(ymin)); e <= Math.log10(ymax * 1.6); e++) {
        const y = Y(10 ** e);
        g.beginPath(); g.moveTo(L, y); g.lineTo(L + pw, y); g.stroke();
        g.fillText(e === 0 ? '1' : `1e${e}`, 4, y + 3);
      }
    } else {
      for (let k = 0; k <= 4; k++) {
        const v = (ymax * 1.1 * k) / 4, y = Y(v);
        g.beginPath(); g.moveTo(L, y); g.lineTo(L + pw, y); g.stroke();
        g.fillText(fmt(v, 2), 4, y + 3);
      }
    }
    xLabel(g, 'θ', w, w, h - 1);
    // bars
    for (let j = 0; j < NB; j++) {
      const x0 = X(EDGES[j]) + 1, x1 = X(EDGES[j + 1]) - 1;
      if (elastic[j] > 0) { g.fillStyle = blue; g.globalAlpha = 0.45; g.fillRect(x0, Y(elastic[j]), x1 - x0, Y(ymin) - Y(elastic[j])); }
      if (touchedB[j] > 0) {
        const top = Y(elastic[j] + touchedB[j]), bot = elastic[j] > 0 ? Y(elastic[j]) : Y(ymin);
        g.fillStyle = acc; g.globalAlpha = 0.8; g.fillRect(x0, top, x1 - x0, bot - top);
      }
    }
    g.globalAlpha = 1;
    if (N > 0) {
      // smooth curve: dN/dθ · Δθ
      g.strokeStyle = fg; g.lineWidth = 1.5; g.beginPath();
      const dth = EDGES[1] - EDGES[0];
      for (let i = 0; i <= 200; i++) {
        const th = EDGES[0] + ((EDGES[NB] - EDGES[0]) * i) / 200;
        const v = dNdTheta(N, Math.min(th, Math.PI - 1e-9), bm) * dth;
        if (i === 0) g.moveTo(X(th), Y(v)); else g.lineTo(X(th), Y(v));
      }
      g.stroke();
      // exact per-bin integral ticks
      g.lineWidth = 2;
      for (let j = 0; j < NB; j++) {
        g.beginPath(); g.moveTo(X(EDGES[j]) + 2, Y(exp[j])); g.lineTo(X(EDGES[j + 1]) - 2, Y(exp[j])); g.stroke();
      }
    }
    if (dv.thetaC != null) {
      g.strokeStyle = acc; g.setLineDash([4, 3]); g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(X(dv.thetaC), T); g.lineTo(X(dv.thetaC), T + ph); g.stroke();
      g.setLineDash([]); g.fillStyle = acc; g.font = cfont(11, css('--font-num'));
      g.fillText(`θc ${fmt(dv.thetaC / DEG)}°`, Math.min(X(dv.thetaC) + 4, L + pw - 70), T + 12);
    }
    const tot = elastic.reduce((a, b) => a + b, 0);
    cHist.setAttribute('aria-label', `Histogram of ${N} α: ${tot} elastic in 10°–180°, ${nTouched} touched` +
      (dv.thetaC != null ? `, contact angle ${fmt(dv.thetaC / DEG)}°` : ', below contact energy'));
  }

  function chi() {
    // compare only bins wholly below the contact angle, where Rutherford should hold
    const bm = bMaxFor(THETA_MIN), obs: number[] = [], ex: number[] = [];
    for (let j = 0; j < NB; j++) {
      if (dv.thetaC != null && EDGES[j + 1] > dv.thetaC) continue;
      obs.push(elastic[j]);
      ex.push(expectedInBin(N, EDGES[j], EDGES[j + 1], bm));
    }
    return chiSquare(obs, ex);
  }

  function drawRead(): void {
    const c = chi(), pT = touchedFraction(dv);
    const rows: [string, string][] = [
      ['head-on distance d', `${fmt(dv.d)} fm`],
      ['contact radius R', `${fmt(dv.R)} fm`],
      ['contact energy E_c', `${fmt(dv.Ec)} MeV`],
      ['beam radius b_max', `${fmt(dv.bMax)} fm`],
      ['α fired N', `${N}`],
      ['touched (removed)', `${nTouched} (expected ${fmt(N * pT)})`],
      [`χ²/dof, bins${dv.thetaC != null ? ' below θc' : ''}`, c.dof > 0 ? `${fmt(c.chi2 / c.dof)} (dof ${c.dof}, max |z| ${fmt(c.maxZ, 2)})` : '–'],
      ['contact angle θc', dv.thetaC != null ? `${fmt(dv.thetaC / DEG)}°` : `none (E < E_c)`],
    ];
    if (scanResult) {
      rows.push(['scan: R̂ = min ρ (elastic)', `${fmt(scanResult.R, 4)} fm`]);
      rows.push(['scan: r̂₀', `${fmt(scanResult.r0, 4)} fm (input ${fmt(scanResult.Rin, 3)})`]);
    }
    read.innerHTML = rows.map(([k, v]) => `<div${v.length > 14 ? ' class="wide"' : ''}><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  }

  function drawScan(): void {
    if (!scanResult && !scan) return;
    const pts = scan ? scan.pts : scanResult!.pts;
    const g = sizeCanvas(cScan);
    const w = cScan.clientWidth, h = cScan.clientHeight;
    const L = 40, Rm = 10, T = 10, B = 28, pw = w - L - Rm, ph = h - T - B;
    const fg = css('--fg'), muted = css('--muted'), acc = css('--accent'), blue = css('--blue'), grid = css('--grid');
    const xmax = 3 * dv.R, X = (r: number) => L + (pw * r) / xmax, Y = (v: number) => T + ph * (1 - v / 1.4);
    g.strokeStyle = grid; g.fillStyle = muted; g.font = cfont(11, css('--font-num')); g.lineWidth = 1;
    for (let v = 0; v <= 1.4001; v += 0.2) {
      g.beginPath(); g.moveTo(L, Y(v)); g.lineTo(L + pw, Y(v)); g.stroke();
      g.fillText(v.toFixed(1), 6, Y(v) + 3);
    }
    const step = 10 ** Math.floor(Math.log10(xmax / 3));
    for (let r = 0; r <= xmax; r += step) {
      g.beginPath(); g.moveTo(X(r), T); g.lineTo(X(r), T + ph); g.stroke();
      xLabel(g, `${fmt(r, 2)}`, X(r), w, h - 12);
    }
    xLabel(g, 'ρ (fm)', w, w, h - 1);
    g.strokeStyle = fg; g.setLineDash([2, 3]);
    g.beginPath(); g.moveTo(L, Y(1)); g.lineTo(L + pw, Y(1)); g.stroke(); g.setLineDash([]);
    g.fillStyle = blue;
    for (const p of pts) for (let j = 0; j < p.counts.length; j++) {
      if (p.expect[j] < 10 || p.rho[j] > xmax) continue;
      const r = p.counts[j] / p.expect[j];
      g.beginPath(); g.arc(X(p.rho[j]), Y(Math.min(r, 1.4)), 2.2, 0, 2 * Math.PI); g.fill();
    }
    if (scanResult) {
      g.strokeStyle = acc; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(X(scanResult.R), T); g.lineTo(X(scanResult.R), T + ph); g.stroke();
      g.fillStyle = acc; g.font = cfont(11, css('--font-num'));
      g.fillText(`R̂ ${fmt(scanResult.R, 4)} fm`, Math.min(X(scanResult.R) + 4, L + pw - 90), T + 12);
    }
    const E0 = scan ? scan.energies[0] : pts[0]?.E, E1 = scan ? scan.energies[SCAN_STEPS - 1] : pts[pts.length - 1]?.E;
    scanCap.textContent = scan
      ? `Energy scan running: ${pts.length} / ${SCAN_STEPS} energies (${SCAN_N} α each)…`
      : `Energy scan ${fmt(E0)}–${fmt(E1)} MeV, ${SCAN_N} α per energy. Each dot: one bin's data/Rutherford at the closest approach ρ = (d/2)(1 + 1/sin(θ/2)) inferred from θ and E. ` +
        `Below R̂ (the smallest ρ any elastic α reached) the ratio falls: those α hit the nucleus.`;
    cScan.setAttribute('aria-label', scanCap.textContent);
  }

  function stepScan(): void {
    if (!scan) return;
    const i = scan.pts.length;
    const sE: Setup = { ...s, E: scan.energies[i], r0: scan.r0 };
    scan.pts.push(scanEnergy(sE, SCAN_N, EDGES, scan.rng));
    if (scan.pts.length === SCAN_STEPS) {
      const rr = recoverR(scan.pts, s.A);
      scanResult = { ...rr, pts: scan.pts, Rin: scan.r0 };
      scan = null;
      scanBtn.disabled = false;
      scanBtn.textContent = 'Energy scan';
    }
    dirty = true;
  }

  // ---------- events ----------
  const onSlide = () => { reset(); };
  const onRun = () => { running = !running; runBtn.textContent = running ? 'Pause' : 'Fire'; };
  const onScan = () => {
    const lo = Math.max(1, 0.4 * dv.Ec), hi = 60;
    const energies = Array.from({ length: SCAN_STEPS }, (_, i) => lo + ((hi - lo) * i) / (SCAN_STEPS - 1));
    scan = { energies, pts: [], rng: new Rng(1000 + seed), r0: s.r0 };
    scanResult = null;
    scanBox.hidden = false;
    scanBtn.disabled = true;
    scanBtn.textContent = 'Scanning…';
    dirty = true;
  };
  const onLog = () => { dirty = true; };
  eIn.addEventListener('input', onSlide);
  rIn.addEventListener('input', onSlide);
  runBtn.addEventListener('click', onRun);
  resetBtn.addEventListener('click', onSlide);
  scanBtn.addEventListener('click', onScan);
  logChk.addEventListener('change', onLog);
  const ro = new ResizeObserver(() => { dirty = true; });
  const onTheme = () => { dirty = true; };
  addEventListener(THEME_EVENT, onTheme);
  addEventListener(TEACHER_EVENT, onTheme);
  ro.observe(host);

  let raf = 0, alive = true;
  const frame = () => {
    if (!alive) return;
    if (scan) stepScan();
    else if (running && N < MAX_FIRED) shoot(+rateSel.value);
    if (dirty) {
      dirty = false;
      drawTracks(); drawHist(); drawRead(); drawScan();
    }
    raf = requestAnimationFrame(frame);
  };
  runBtn.textContent = running ? 'Pause' : 'Fire';
  reset();
  raf = requestAnimationFrame(frame);

  return () => {
    alive = false;
    cancelAnimationFrame(raf);
    ro.disconnect();
    removeEventListener(THEME_EVENT, onTheme);
    removeEventListener(TEACHER_EVENT, onTheme);
    eIn.removeEventListener('input', onSlide);
    rIn.removeEventListener('input', onSlide);
    runBtn.removeEventListener('click', onRun);
    resetBtn.removeEventListener('click', onSlide);
    scanBtn.removeEventListener('click', onScan);
    logChk.removeEventListener('change', onLog);
  };
};

/** Draw an x-axis label centred on x, shifted so it never runs past either canvas edge. */
function xLabel(g: CanvasRenderingContext2D, text: string, x: number, w: number, y: number): void {
  const tw = g.measureText(text).width;
  g.fillText(text, Math.max(0, Math.min(w - tw - 2, x - tw / 2)), y);
}
