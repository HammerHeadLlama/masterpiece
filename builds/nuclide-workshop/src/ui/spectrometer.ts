// Gamma spectrometer station: live Monte Carlo pulse-height spectrum.
// Every marker and every number in the readout is computed here from the physics modules.
import { DETECTORS, Hist, simulator, type Simulator } from '../physics/detector';
import { backscatterPeak, comptonEdge, MEC2 } from '../physics/kn';
import { A2_420, A4_420 } from '../physics/correlation';
import { erf, netArea, WIN, type Area } from '../physics/peakarea';
import { Rng } from '../physics/rng';
import { emitter, type Emitter, type SourceKey } from '../physics/source';
import { SPECTRO_SOURCES } from './spectro-sources';
import { cfont, isTeacher, TEACHER_EVENT, THEME_EVENT } from './teacher';

const NB = 4096;
const E_MAX = 3000; // keV
const KEV_PER_CH = E_MAX / NB;
const SPEEDS = [300, 1500, 6000, 25000, 100000]; // target decays per second
const FRAME_BUDGET_MS = 12;

type DetKey = 'nai' | 'hpge';
interface Marker { E: number; kind: 'photo' | 'edge' | 'back' | 'sum'; label: string }
interface PeakDef { tag: string; E: number; kind: 'photo' | 'xray' | 'sum' }

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const st = {
  key: '60co' as SourceKey,
  det: 'nai' as DetKey,
  d: 10,
  speed: 3,
  corr: true,
  log: true,
  running: true,
  em: null as Emitter | null,
  sim: null as Simulator | null,
  hist: new Hist(NB, E_MAX),
  decays: 0,
  trueSum: 0,
  seed: 1,
  rng: new Rng(1),
  raf: 0,
  lastT: 0,
  owed: 0,
  rateShown: 0,
  markers: [] as Marker[],
  peaks: [] as PeakDef[],
  sumPair: null as [number, number] | null,
  hoverX: null as number | null,
  wired: false,
};

/** '1925.28 d' → '5.27 y'; '30.08 Y' → '30.1 y' */
function fmtHl(t: string): string {
  const m = /^([\d.]+)\s*(\w+)$/.exec(t.trim());
  if (!m) return t;
  let v = Number(m[1]);
  let u = m[2].toLowerCase();
  if (u === 'd' && v >= 365.25) { v /= 365.2422; u = 'y'; }
  return `${Number(v.toPrecision(3))} ${u}`;
}
function srcName(em: Emitter): string {
  const s = em.scheme;
  return `${s.sym}-${s.z + s.n}`;
}
function daughterName(em: Emitter): string {
  const d = em.scheme.daughter;
  return `${d.sym}-${d.z + d.n}`;
}

/** Lines worth marking: gammas/annihilation ≥ 5 % per decay and inside the histogram. */
interface Line { tag: string; E: number; perDecay: number; gamma: boolean }
function mainLines(em: Emitter): Line[] {
  const raw = em.lines
    .filter((l) => l.perDecay >= 0.05 && l.E < E_MAX && l.E >= 20)
    .sort((a, b) => a.E - b.E);
  // Lines closer than 1.5 FWHM cannot be separated by this detector: treat them as one peak
  const merged: Line[] = [];
  for (const l of raw) {
    const last = merged[merged.length - 1];
    const gamma = !l.tag.startsWith('X');
    if (last && l.E - last.E < 1.5 * DETECTORS[st.det].fwhm(l.E)) {
      const w = last.perDecay + l.perDecay;
      last.E = (last.E * last.perDecay + l.E * l.perDecay) / w;
      last.perDecay = w;
      last.tag += ` + ${l.tag}`;
      last.gamma = last.gamma && gamma;
    } else merged.push({ ...l, gamma });
  }
  return merged.sort((a, b) => b.perDecay - a.perDecay).slice(0, 8);
}

function setupSource() {
  const em = emitter(st.key);
  st.em = em;
  const lines = mainLines(em);
  const markers: Marker[] = [];
  const peaks: PeakDef[] = [];
  for (const l of lines) {
    markers.push({ E: l.E, kind: 'photo', label: `${l.gamma ? '' : 'X '}${round(l.E, 1)}` });
    peaks.push({ tag: l.tag, E: l.E, kind: l.gamma ? 'photo' : 'xray' });
  }
  // Compton edges and backscatter for the two strongest lines ≥ 150 keV, where they separate from the peak
  for (const l of lines.filter((x) => x.E >= 150).slice(0, 2)) {
    markers.push({ E: comptonEdge(l.E), kind: 'edge', label: `CE ${round(comptonEdge(l.E), 1)}` });
    markers.push({ E: backscatterPeak(l.E), kind: 'back', label: `BS ${round(backscatterPeak(l.E), 1)}` });
  }
  // Sum peak: the two most intense distinct lines when both are emitted in most decays
  // (X-rays are emitted independently of the cascade in this model, so only γ / annihilation lines can sum)
  const strong = lines.filter((l) => l.perDecay >= 0.25 && l.gamma);
  st.sumPair = null;
  if (strong.length >= 2 && Math.abs(strong[0].E - strong[1].E) > 1) {
    const [a, b] = [strong[0].E, strong[1].E].sort((x, y) => x - y);
    const s = a + b;
    if (s < E_MAX) {
      st.sumPair = [a, b];
      markers.push({ E: s, kind: 'sum', label: `Σ ${round(s, 1)}` });
      peaks.push({ tag: `sum ${round(a, 1)} + ${round(b, 1)}`, E: s, kind: 'sum' });
    }
  }
  st.markers = markers;
  st.peaks = peaks;
  $('sp-caption').textContent = caption(em, lines);
}

/** Teacher-mode caption: the IB idea this source shows, with energies taken from the decay data. */
function caption(em: Emitter, lines: Line[]): string {
  const s = em.scheme, d = daughterName(em);
  // individual tabulated γ lines (not the detector-merged peaks), so the energies match the level scheme
  const g = em.lines.filter((l) => l.tag.startsWith('γ') && l.perDecay >= 0.05 && l.E < E_MAX).sort((a, b) => a.E - b.E);
  const list = g.map((l) => round(l.E, 0)).join(', ');
  const out: string[] = [];
  const bm = s.betaMinus.reduce((t, b) => t + b.I, 0), bp = s.betaPlus.reduce((t, b) => t + b.I, 0);
  const how = bm >= 50 ? 'β− decay' : bp >= 50 ? 'β+ decay' : 'Electron capture';
  if (g.length) out.push(`${how} leaves ${d} in an excited state; it drops to its ground state by emitting γ photons of fixed energy (${list} keV). Sharp lines mean discrete nuclear energy levels.`);
  if (bp > 0) out.push(`Each positron annihilates with an electron, giving two ${round(MEC2, 0)} keV photons back to back.`);
  const x = lines.find((l) => !l.gamma); // X-rays as the detector sees them (Kα/Kβ blend)
  if (x && bp < 50) out.push(`Capturing an inner electron leaves a hole in the K shell; refilling it gives X-rays near ${round(x.E, 0)} keV.`);
  if (g.length) out.push(`Left of each photopeak is the Compton continuum: the photon scattered and escaped, leaving at most the Compton edge (${round(comptonEdge(g[g.length - 1].E), 0)} keV for ${list.split(', ').pop()} keV).`);
  if (st.sumPair) out.push(`Move the source close and both photons of one decay land together: the sum peak at ${round(st.sumPair[0] + st.sumPair[1], 0)} keV.`);
  return out.join(' ');
}

function reset() {
  st.sim = simulator(DETECTORS[st.det]);
  st.hist.clear();
  st.decays = 0;
  st.trueSum = 0;
  st.seed += 1;
  st.rng = new Rng(st.seed * 7919);
  st.owed = 0;
  st.lastT = 0;
  draw();
  renderStats();
  describeSpectrum(true);
}

// ---- simulation loop --------------------------------------------------------
function step(t: number) {
  st.raf = 0;
  if (!st.running || $('spectro').hidden) return;
  const dt = st.lastT ? Math.min(0.1, (t - st.lastT) / 1000) : 1 / 60;
  st.lastT = t;
  st.owed += SPEEDS[st.speed - 1] * dt;
  const t0 = performance.now();
  const em = st.em!, sim = st.sim!, rng = st.rng, hist = st.hist;
  const opt = { d: st.d, correlated: st.corr };
  const sumE = st.sumPair ? st.sumPair[0] + st.sumPair[1] : -1;
  let done = 0;
  while (st.owed >= 1) {
    const dep = sim.event(em.decay(rng, st.corr), rng, opt);
    if (dep > 0) {
      if (sumE > 0 && Math.abs(dep - sumE) < 0.01) st.trueSum++;
      hist.fill(sim.smear(dep, rng));
    }
    st.owed -= 1;
    done++;
    if ((done & 255) === 0 && performance.now() - t0 > FRAME_BUDGET_MS) { st.owed = Math.min(st.owed, SPEEDS[st.speed - 1] * 0.05); break; }
  }
  st.decays += done;
  st.rateShown = st.rateShown ? st.rateShown * 0.9 + (done / dt) * 0.1 : done / dt;
  draw();
  renderStats();
  schedule();
}
function schedule() {
  if (!st.raf && st.running) st.raf = requestAnimationFrame(step);
}

// ---- peak areas -------------------------------------------------------------------------
function peakArea(E: number): Area | null {
  return netArea(st.hist.counts, KEV_PER_CH, E, DETECTORS[st.det].fwhm, st.peaks.map((q) => q.E));
}
const blended = (E: number) => peakArea(E) === null;

function renderStats() {
  const N = st.decays;
  const em = st.em!;
  let counted = 0;
  for (let i = 0; i < NB; i++) counted += st.hist.counts[i];
  $('sp-stats').innerHTML =
    `<div>Decays simulated <b>${fmtInt(N)}</b></div>` +
    `<div>Rate <b>${fmtInt(st.running ? st.rateShown : 0)}</b> /s</div>` +
    `<div>Events in detector <b>${fmtInt(counted)}</b> (${N ? ((100 * counted) / N).toFixed(2) : '0'} % of decays)</div>` +
    (st.sumPair
      ? `<div>True sum events <b>${fmtInt(st.trueSum)}</b> = <b>${N ? ((1e6 * st.trueSum) / N).toFixed(1) : '0'}</b> per 10⁶ decays</div>`
      : '');

  const rows = [...st.peaks].sort((a, b) => a.E - b.E).map((p) => {
    const a = peakArea(p.E);
    const col = p.kind === 'sum' ? 'var(--sum)' : 'var(--accent)';
    const area = a ? `${fmtInt(Math.max(0, a.net))} ± ${fmtInt(a.sig)}` : 'blended';
    const per = a && N ? ((1e6 * Math.max(0, a.net)) / N).toFixed(1) : '—';
    const pre = p.kind === 'sum' ? 'Σ ' : p.kind === 'xray' ? 'X ' : '';
    return `<tr title="${p.tag}"><td><span class="sw" style="--c:${col}"></span>${pre}${round(p.E, 1)}</td><td class="num">${area}</td><td class="num">${per}</td></tr>`;
  });
  let extra = '';
  if (st.sumPair && N > 0) {
    const [a, b] = st.sumPair;
    const A1 = peakArea(a), A2 = peakArea(b), AS = peakArea(a + b);
    if ([a, b, a + b].some(blended)) {
      extra = '<p class="sp-sum">Summing check needs three separated peaks; with this detector they blend. Try HPGe.</p>';
    } else if (A1 && A2 && AS && A1.net > 0 && A2.net > 0) {
      const e1 = A1.net / N, e2 = A2.net / N, s = Math.max(0, AS.net) / N;
      extra =
        `<p class="sp-sum">Summing check: ε₁·ε₂ = ${(1e6 * e1 * e2).toFixed(1)} per 10⁶, sum peak = ${(1e6 * s).toFixed(1)} per 10⁶` +
        (AS.net > 3 * AS.sig ? ` (ratio ${(s / (e1 * e2)).toFixed(2)})` : ' (sum peak not yet 3σ above background, so no ratio yet)') +
        '. Each single peak also loses counts when its partner deposits energy at the same time, so close to the crystal the ratio climbs above 1' + (st.key === '60co' ? ' even with the correlation off' : '') + '.</p>';
    }
  }
  describeSpectrum();
  $('sp-table').innerHTML =
    `<table><thead><tr><th>Peak (keV)</th><th class="num">Net area</th><th class="num">per 10⁶ decays</th></tr></thead><tbody>${rows.join('')}</tbody></table>` +
    extra +
    '<p class="sp-legend"><span class="sw" style="--c:var(--accent)"></span>photopeak <span class="sw" style="--c:var(--blue)"></span>Compton edge <span class="sw" style="--c:var(--muted)"></span>backscatter <span class="sw" style="--c:var(--sum)"></span>sum</p>' +
    `<p class="sp-src">${srcName(em)} → ${daughterName(em)}, t½ ${fmtHl(em.scheme.hlText)}. Net area: counts within ±${WIN} FWHM and in the sidebands beside it, solved for a Gaussian peak of known width on a flat background (the window holds ${round(100 * erf(2 * WIN * Math.sqrt(Math.log(2))), 0)} % of the peak, the sidebands a few % of its tail). A sideband that would touch a neighbouring peak is dropped; “blended” means a neighbour sits inside the window itself.</p>`;
}

/** Screen-reader text for the spectrum canvas: source, detector, counts and the largest net peaks.
 *  Rewritten at most every few seconds so the live region does not chatter while the run fills. */
let descAt = -Infinity;
function describeSpectrum(force = false) {
  const now = performance.now();
  if (!force && now - descAt < 4000) return;
  descAt = now;
  const em = st.em!;
  const top = st.peaks
    .map((p) => ({ p, a: peakArea(p.E) }))
    .filter((x) => x.a && x.a.net > 2 * x.a.sig)
    .sort((x, y) => y.a!.net - x.a!.net)
    .slice(0, 3)
    .map((x) => `${round(x.p.E, 1)} keV (${fmtInt(x.a!.net)} net count${Math.round(x.a!.net) === 1 ? '' : 's'})`);
  $('sp-desc').textContent =
    `Pulse-height spectrum of ${srcName(em)} → ${daughterName(em)} in a ${DETECTORS[st.det].name} detector after ${fmtInt(st.decays)} simulated decays. ` +
    (top.length ? `Largest peaks: ${top.join(', ')}.` : 'No peak is yet 2σ above background.');
}

const frac = (x: number) => { const d = Math.round(1 / x); return Math.abs(1 / d - x) < 1e-12 ? `1/${d}` : round(x, 4); };

// ---- drawing --------------------------------------------------------------------
const PAD = { l: 52, r: 12, t: 26, b: 34 };
function css(name: string) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888'; }

function draw() {
  const cv = $<HTMLCanvasElement>('sp-canvas');
  const r = cv.getBoundingClientRect();
  if (r.width < 10) return;
  const dpr = window.devicePixelRatio || 1;
  const W = Math.round(r.width * dpr), H = Math.round(r.height * dpr);
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  const g = cv.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const w = r.width, h = r.height;
  g.clearRect(0, 0, w, h);
  const pw = w - PAD.l - PAD.r, ph = h - PAD.t - PAD.b;
  const fg = css('--fg'), muted = css('--muted'), grid = css('--grid'), accent = css('--accent'), blue = css('--blue'), sumC = css('--sum');

  // rebin to roughly one bin per pixel (integer channels per bin)
  const per = Math.max(1, Math.ceil(NB / Math.max(64, pw)));
  const nb = Math.ceil(NB / per);
  const bins = new Float64Array(nb);
  const c = st.hist.counts;
  for (let i = 0; i < NB; i++) bins[Math.floor(i / per)] += c[i];
  let ymax = 0;
  for (let i = 0; i < nb; i++) if (bins[i] > ymax) ymax = bins[i];
  const logTop = Math.max(1, Math.ceil(Math.log10(Math.max(10, ymax)) + 0.15));
  const linTop = niceCeil(Math.max(10, ymax * 1.08));
  const y = (v: number) =>
    st.log ? PAD.t + ph * (1 - Math.log10(1 + v) / logTop) : PAD.t + ph * (1 - v / linTop);
  const x = (E: number) => PAD.l + (E / E_MAX) * pw;

  // grid + axes
  g.font = cfont(11, 'ui-monospace, Menlo, Consolas, monospace');
  g.lineWidth = 1;
  g.strokeStyle = grid;
  g.fillStyle = muted;
  g.textAlign = 'center';
  g.textBaseline = 'top';
  for (let E = 0; E <= E_MAX; E += 250) {
    const X = Math.round(x(E)) + 0.5;
    g.beginPath(); g.moveTo(X, PAD.t); g.lineTo(X, PAD.t + ph); g.stroke();
    if (E % 500 === 0) g.fillText(String(E), X, PAD.t + ph + 6);
  }
  g.textAlign = 'right';
  g.textBaseline = 'middle';
  if (st.log) {
    for (let k = 0; k <= logTop; k++) {
      const Y = Math.round(y(10 ** k - 1)) + 0.5;
      g.beginPath(); g.moveTo(PAD.l, Y); g.lineTo(PAD.l + pw, Y); g.stroke();
      g.fillText(k === 0 ? '1' : k <= 4 ? String(10 ** k) : `1e${k}`, PAD.l - 6, Y);
    }
  } else {
    const stepV = linTop / 5;
    for (let k = 0; k <= 5; k++) {
      const Y = Math.round(y(k * stepV)) + 0.5;
      g.beginPath(); g.moveTo(PAD.l, Y); g.lineTo(PAD.l + pw, Y); g.stroke();
      g.fillText(fmtInt(k * stepV), PAD.l - 6, Y);
    }
  }
  g.textAlign = 'center';
  g.textBaseline = 'bottom';
  g.fillText('Deposited energy (keV)', PAD.l + pw / 2, h - 2);
  g.save();
  g.translate(12, PAD.t + ph / 2);
  g.rotate(-Math.PI / 2);
  g.textBaseline = 'middle';
  g.fillText(`Counts per ${round(per * KEV_PER_CH, 2)} keV`, 0, 0);
  g.restore();

  // markers (behind the spectrum)
  const colour = { photo: accent, edge: blue, back: muted, sum: sumC };
  g.setLineDash([4, 4]);
  g.globalAlpha = 0.75;
  for (const m of st.markers) {
    const X = Math.round(x(m.E)) + 0.5;
    g.strokeStyle = colour[m.kind];
    g.beginPath(); g.moveTo(X, PAD.t); g.lineTo(X, PAD.t + ph); g.stroke();
  }
  g.setLineDash([]);
  g.globalAlpha = 1;

  // spectrum: filled step
  const bw = (per * KEV_PER_CH);
  g.beginPath();
  g.moveTo(PAD.l, y(0));
  for (let i = 0; i < nb; i++) {
    const X0 = x(i * bw), X1 = x(Math.min(E_MAX, (i + 1) * bw)), Y = y(bins[i]);
    g.lineTo(X0, Y); g.lineTo(X1, Y);
  }
  g.lineTo(PAD.l + pw, y(0));
  g.closePath();
  g.fillStyle = fg;
  g.globalAlpha = 0.14;
  g.fill();
  g.globalAlpha = 1;
  g.strokeStyle = fg;
  g.lineWidth = 1.2;
  g.stroke();
  g.lineWidth = 1;

  // marker labels, staggered so neighbours do not collide
  g.font = cfont(11, 'ui-monospace, Menlo, Consolas, monospace');
  const rowH = isTeacher() ? 17 : 13;
  g.textBaseline = 'top';
  g.textAlign = 'left';
  const placed: { x0: number; x1: number; row: number }[] = [];
  const GAP = 10; // px between labels on one row, about one character
  for (const m of [...st.markers].sort((a, b) => a.E - b.E)) {
    const tw = g.measureText(m.label).width;
    const X = Math.min(x(m.E) + 3, PAD.l + pw - tw);
    let row = 0;
    while (placed.some((p) => p.row === row && X < p.x1 + GAP && X + tw > p.x0 - GAP)) row++;
    placed.push({ x0: X, x1: X + tw, row });
    g.fillStyle = colour[m.kind];
    g.fillText(m.label, X, PAD.t + 2 + row * rowH);
  }

  // hover cursor
  if (st.hoverX !== null) {
    const X = Math.round(st.hoverX) + 0.5;
    g.strokeStyle = muted;
    g.beginPath(); g.moveTo(X, PAD.t); g.lineTo(X, PAD.t + ph); g.stroke();
  }

  if (st.decays === 0) {
    g.fillStyle = muted;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = cfont(13, 'system-ui, sans-serif');
    g.fillText(st.running ? 'Collecting…' : 'Paused. Press Run to collect a spectrum.', PAD.l + pw / 2, PAD.t + ph / 2);
  }
}

function hover(ev: PointerEvent) {
  const cv = $<HTMLCanvasElement>('sp-canvas');
  const r = cv.getBoundingClientRect();
  const pw = r.width - PAD.l - PAD.r;
  const px = ev.clientX - r.left;
  const tip = $('sp-tip');
  if (px < PAD.l || px > PAD.l + pw) { st.hoverX = null; tip.hidden = true; draw(); return; }
  st.hoverX = px;
  const E = ((px - PAD.l) / pw) * E_MAX;
  const ch = Math.min(NB - 1, Math.floor(E / KEV_PER_CH));
  const span = Math.max(1, Math.round(2 / KEV_PER_CH));
  let n = 0;
  for (let i = Math.max(0, ch - span); i <= Math.min(NB - 1, ch + span); i++) n += st.hist.counts[i];
  const near = st.markers.filter((m) => Math.abs(m.E - E) < 12).map(markerText);
  tip.innerHTML = `<b>${E.toFixed(1)} keV</b><br>${fmtInt(n)} counts within ±2 keV${near.length ? `<br>${near.join('<br>')}` : ''}`;
  tip.hidden = false;
  tip.style.left = `${Math.min(ev.clientX + 14, window.innerWidth - 270)}px`;
  tip.style.top = `${Math.max(4, ev.clientY - 20)}px`;
  draw();
}
function markerText(m: Marker): string {
  const E = round(m.E, 2);
  switch (m.kind) {
    case 'photo': return `photopeak ${E} keV`;
    case 'edge': return `Compton edge ${E} keV = E·2α/(1+2α)`;
    case 'back': return `backscatter ${E} keV = E/(1+2α)`;
    case 'sum': return `sum peak ${E} keV = E₁ + E₂`;
  }
}

// ---- wiring -------------------------------------------------------------------------
function syncOutputs() {
  $('sp-d-out').textContent = `${st.d} cm`;
  $('sp-speed-out').textContent = `${fmtInt(SPEEDS[st.speed - 1])} decays/s`;
  $('sp-run').textContent = st.running ? 'Pause' : 'Run';
  const em = st.em!;
  $('sp-title').textContent = `Gamma spectrometer · ${srcName(em)} → ${daughterName(em)}`;
  $<HTMLInputElement>('sp-corr').disabled = st.key !== '60co';
  const det = DETECTORS[st.det];
  $('sp-note').textContent =
    `${det.name}: cylinder R ${det.cyl.R} cm × H ${det.cyl.H} cm, point source on the axis ${st.d} cm from the face; FWHM ${round(det.fwhm(661.657), 1)} keV at 662 keV. ` +
    `Simplifications: photoelectric absorption, coherent scattering and pair production all count as full local absorption, so there are no single or double escape peaks and no X-ray escape, and the photopeak above ${round(2 * MEC2, 0)} keV is slightly overstated. ` +
    'Nothing surrounds the source, so the backscatter peak is only marked: in a lab it comes from γ rays that bounce off the shield or bench into the crystal. ' +
    (st.key === '60co' ? `γγ angular correlation W(θ) = 1 + ${frac(A2_420)} cos²θ + ${frac(A4_420)} cos⁴θ is ${st.corr ? 'on' : 'off'}.` : 'The γγ angular correlation applies to the Co-60 cascade only.');
}

function wire() {
  if (st.wired) return;
  st.wired = true;
  const sel = $<HTMLSelectElement>('sp-source');
  sel.innerHTML = '';
  for (const k of SPECTRO_SOURCES) {
    const em = emitter(k);
    const o = document.createElement('option');
    o.value = k;
    o.textContent = `${srcName(em)} (${fmtHl(em.scheme.hlText)})`;
    sel.append(o);
  }
  sel.addEventListener('change', () => { st.key = sel.value as SourceKey; setupSource(); syncOutputs(); reset(); });
  const det = $<HTMLSelectElement>('sp-det');
  det.addEventListener('change', () => { st.det = det.value as DetKey; setupSource(); syncOutputs(); reset(); });
  const d = $<HTMLInputElement>('sp-d');
  d.addEventListener('input', () => { st.d = Number(d.value); syncOutputs(); reset(); });
  const sp = $<HTMLInputElement>('sp-speed');
  sp.addEventListener('input', () => { st.speed = Number(sp.value); syncOutputs(); });
  const corr = $<HTMLInputElement>('sp-corr');
  corr.addEventListener('change', () => { st.corr = corr.checked; syncOutputs(); reset(); });
  const lg = $<HTMLInputElement>('sp-log');
  lg.addEventListener('change', () => { st.log = lg.checked; draw(); });
  $('sp-run').addEventListener('click', () => { st.running = !st.running; st.lastT = 0; st.rateShown = 0; syncOutputs(); draw(); renderStats(); schedule(); });
  $('sp-reset').addEventListener('click', () => reset());
  $('sp-close').addEventListener('click', close);
  const cv = $<HTMLCanvasElement>('sp-canvas');
  cv.addEventListener('pointermove', hover);
  cv.addEventListener('pointerleave', () => { st.hoverX = null; $('sp-tip').hidden = true; draw(); });
  new ResizeObserver(() => draw()).observe(cv);
  addEventListener(TEACHER_EVENT, () => draw());
  addEventListener(THEME_EVENT, () => draw());
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('spectro').hidden && !(e.target instanceof HTMLInputElement)) close();
  });
}

function close() {
  $('spectro').hidden = true;
  if (st.raf) cancelAnimationFrame(st.raf);
  st.raf = 0;
}

export function openSpectrometer(key: string): void {
  wire();
  if ((SPECTRO_SOURCES as readonly string[]).includes(key)) st.key = key as SourceKey;
  $<HTMLSelectElement>('sp-source').value = st.key;
  setupSource();
  const sec = $('spectro');
  sec.hidden = false;
  // reduced motion: open paused (the plot says to press Run) rather than animating straight away
  st.running = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  st.rateShown = 0;
  syncOutputs();
  reset();
  schedule();
  sec.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}

// ---- small helpers -------------------------------------------------------------------
function round(x: number, d: number) { const f = 10 ** d; return Math.round(x * f) / f; }
function fmtInt(x: number) { return Math.round(x).toLocaleString('en-US'); }
function niceCeil(x: number) {
  const p = 10 ** Math.floor(Math.log10(x));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= x) return m * p;
  return 10 * p;
}
