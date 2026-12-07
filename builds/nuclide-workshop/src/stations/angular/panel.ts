// γγ angular correlation station: two detectors around a Co-60 source, coincidences counted live.
// Every number on screen comes from physics.ts (Monte Carlo counts, fits, Q_k) or correlation.ts.
import './angular.css';
import { A2_420, A4_420, W } from '../../physics/correlation';
import type { Nuclide } from '../../physics/nuclides';
import { Rng } from '../../physics/rng';
import type { MountStation } from '../types';
import {
  ANISO_IDEAL, anisotropyData, anisotropyPred, Coincidence, DEG, effCoeffs, fitW, flatChi2, qk, wEff,
  type Point, type WFit,
} from './physics';

const SVGNS = 'http://www.w3.org/2000/svg';
const SPEEDS = [1e6, 1e7, 1e8, 1e9, 1e10]; // decays per second of wall time
const SCAN_SECONDS = 1.5; // wall-clock dwell per angle during a scan
const TRIAL_BUDGET = 20000; // candidate pairs per frame (keeps the frame cheap)
const ANGLES = Array.from({ length: 19 }, (_, i) => 90 + 5 * i);

const fmt = (x: number, d = 4) => (Number.isFinite(x) ? x.toFixed(d) : '–');
const sci = (x: number) => {
  if (x < 1e4) return x.toFixed(0);
  const e = Math.floor(Math.log10(x));
  return `${(x / 10 ** e).toFixed(2)}×10${sup(e)}`;
};
const sup = (n: number) => String(n).split('').map((c) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[+c] ?? c).join('');

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, parent?: Element) {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  parent?.appendChild(e);
  return e;
}

function html<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '', parent?: Element) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  parent?.appendChild(e);
  return e;
}

export const mount: MountStation = (host: HTMLElement, nu: Nuclide) => {
  const st = {
    theta: 180,
    alpha: 10,
    iso: false,
    speed: 2,
    running: true,
    seed: 1,
    sim: null as Coincidence | null,
    data: new Map<number, { counts: number; decays: number }>(),
    scan: null as null | { i: number; start: number },
    raf: 0,
    last: 0,
  };
  const newSim = () => { st.sim = new Coincidence(st.alpha * DEG, st.iso, new Rng(st.seed++)); };
  const reset = () => { st.data.clear(); st.scan = null; newSim(); render(); };
  newSim();

  // ---------- layout ----------
  html('p', 'caption', '', host).innerHTML =
    `${nu.sym}-${nu.a} β⁻ decays to the 4⁺ level of Ni-60, which emits 1173 keV then 1332 keV (4⁺→2⁺→0⁺). ` +
    'The second photon prefers to leave along the line of the first: count coincidences between two detectors and the rate at 180° beats 90°.';
  const grid = html('div', 'ang-layout', '', host);
  const left = html('div', 'ang-col', '', grid);
  const right = html('div', 'ang-col', '', grid);

  const top = svg('svg', { viewBox: '0 0 360 200', class: 'ang-top', role: 'img' }, left);
  const topTitle = svg('title', {}, top);
  const controls = html('div', 'ang-controls', '', left);

  const row = (label: string) => {
    const l = html('label', 'ang-row', '', controls);
    html('span', '', label, l);
    return l;
  };
  const thetaIn = html('input', '', '', row('Arm angle θ')) as HTMLInputElement;
  Object.assign(thetaIn, { type: 'range', min: '90', max: '180', step: '5' });
  const thetaOut = html('output', 'num', '', thetaIn.parentElement!);
  const alphaIn = html('input', '', '', row('Detector half-angle α')) as HTMLInputElement;
  Object.assign(alphaIn, { type: 'range', min: '1', max: '45', step: '1' });
  const alphaOut = html('output', 'num', '', alphaIn.parentElement!);
  const speedIn = html('input', '', '', row('Decays per second')) as HTMLInputElement;
  Object.assign(speedIn, { type: 'range', min: '0', max: String(SPEEDS.length - 1), step: '1' });
  const speedOut = html('output', 'num', '', speedIn.parentElement!);
  const isoL = html('label', 'ang-row ang-check', '', controls);
  const isoIn = html('input', '', '', isoL) as HTMLInputElement;
  isoIn.type = 'checkbox';
  html('span', '', 'Isotropic (no correlation): the second γ ignores the first', isoL);

  const btns = html('div', 'ang-btns', '', controls);
  const runB = html('button', 'btn', '', btns) as HTMLButtonElement;
  const scanB = html('button', 'btn primary', 'Scan 90°→180°', btns) as HTMLButtonElement;
  const resetB = html('button', 'btn ghost', 'Reset counts', btns) as HTMLButtonElement;
  for (const b of [runB, scanB, resetB]) b.type = 'button';
  html('p', 'note', 'Detectors are black cones (every photon inside is counted); no accidentals, no scattering. Changing α or the toggle starts a new run.', controls);

  const plot = svg('svg', { viewBox: '0 0 420 260', class: 'ang-plot', role: 'img' }, right);
  const plotTitle = svg('title', {}, plot);
  const legend = html('p', 'ang-legend', '', right);
  legend.innerHTML =
    '<span class="k data">●</span> data ± √N &nbsp; <span class="k fit">━</span> fit &nbsp; ' +
    '<span class="k theo">━</span> expected for these detectors &nbsp; <span class="k ideal">┅</span> point detectors: 1 + cos²θ/8 + cos⁴θ/24';
  const table = html('table', 'ang-table', '', right);
  const live = html('p', 'visually-hidden', '', right);
  live.setAttribute('aria-live', 'polite');

  // ---------- top view ----------
  const C = { x: 180, y: 160 }, R = 120;
  const toScreen = (phi: number, r: number) => [C.x + r * Math.cos(phi), C.y - r * Math.sin(phi)];
  const coneG = svg('g', {}, top);
  const arcP = svg('path', { class: 'ang-arc' }, top);
  const arcT = svg('text', { class: 'ang-arclabel', 'text-anchor': 'middle' }, top);
  svg('circle', { cx: C.x, cy: C.y, r: 5, class: 'ang-src' }, top);
  svg('text', { x: C.x, y: C.y + 20, class: 'ang-lab', 'text-anchor': 'middle' }, top).textContent = `${nu.sym}-${nu.a}`;
  const det1 = svg('g', { class: 'ang-det' }, top);
  const det2 = svg('g', { class: 'ang-det ang-arm', tabindex: 0, role: 'slider', 'aria-label': 'Movable detector angle' }, top);
  const flash = [svg('circle', { r: 0, class: 'ang-flash' }, top), svg('circle', { r: 0, class: 'ang-flash' }, top)];

  function drawDet(g: SVGGElement, phi: number, label: string) {
    g.replaceChildren();
    const [x, y] = toScreen(phi, R);
    svg('line', { x1: C.x, y1: C.y, x2: x, y2: y, class: 'ang-armline' }, g);
    svg('rect', { x: -10, y: -16, width: 26, height: 32, rx: 3, transform: `translate(${x},${y}) rotate(${-phi / DEG})`, class: 'ang-crystal' }, g);
    svg('text', { x, y: y + 32, 'text-anchor': 'middle', class: 'ang-lab' }, g).textContent = label;
  }
  function drawCone(phi: number) {
    const a = st.alpha * DEG;
    const [x1, y1] = toScreen(phi - a, R - 10);
    const [x2, y2] = toScreen(phi + a, R - 10);
    svg('path', { d: `M${C.x},${C.y} L${x1},${y1} A${R - 10},${R - 10} 0 0 0 ${x2},${y2} Z`, class: 'ang-cone' }, coneG);
  }
  const phiFixed = Math.PI;
  const phiArm = () => Math.PI - st.theta * DEG;

  function drawTop() {
    coneG.replaceChildren();
    drawCone(phiFixed);
    drawCone(phiArm());
    drawDet(det1, phiFixed, 'fixed');
    drawDet(det2, phiArm(), `θ = ${st.theta}°`);
    det2.setAttribute('aria-valuenow', String(st.theta));
    det2.setAttribute('aria-valuemin', '90');
    det2.setAttribute('aria-valuemax', '180');
    const r = 38;
    const [ax, ay] = toScreen(phiFixed, r), [bx, by] = toScreen(phiArm(), r);
    arcP.setAttribute('d', `M${ax},${ay} A${r},${r} 0 ${st.theta > 180 ? 1 : 0} 1 ${bx},${by}`);
    const [tx, ty] = toScreen((phiFixed + phiArm()) / 2, r + 14);
    arcT.setAttribute('x', String(tx));
    arcT.setAttribute('y', String(ty + 4));
    arcT.textContent = 'θ';
    topTitle.textContent = `Top view: source with a fixed detector and a movable detector at θ = ${st.theta}°, half-angle ${st.alpha}°.`;
  }

  // ---------- plot ----------
  const P = { l: 52, r: 400, t: 14, b: 222 };
  function points(): Point[] {
    return [...st.data.entries()].sort((a, b) => a[0] - b[0]).map(([t, d]) => ({ theta: t * DEG, counts: d.counts, decays: d.decays }));
  }
  function drawPlot(pts: Point[], fit: WFit | null) {
    plot.replaceChildren(plotTitle);
    const a = st.alpha * DEG;
    const theo = (c: number) => wEff(c, a, a, st.iso) / wEff(0, a, a, st.iso);
    // scale: rate at 90° from the fit, else matched to the expected shape
    let R0 = fit?.p0 ?? 0;
    const used = pts.filter((q) => q.counts > 0);
    if (!(R0 > 0) && used.length) {
      R0 = used.reduce((s, q) => s + q.counts / q.decays, 0) / used.reduce((s, q) => s + theo(Math.cos(q.theta)), 0);
    }
    const ys = used.map((q) => {
      const y = q.counts / q.decays / R0, e = Math.sqrt(q.counts) / q.decays / R0;
      return { t: q.theta / DEG, y, e };
    });
    let y0 = 0.94, y1 = 1.22;
    for (const p of ys) { y0 = Math.min(y0, p.y - p.e - 0.01); y1 = Math.max(y1, p.y + p.e + 0.01); }
    y0 = Math.max(0, y0); y1 = Math.min(3, y1);
    const X = (t: number) => P.l + ((t - 90) / 90) * (P.r - P.l);
    const Y = (v: number) => P.b - ((v - y0) / (y1 - y0)) * (P.b - P.t);
    // axes and grid
    const step = y1 - y0 > 0.5 ? 0.1 : 0.05;
    for (let v = Math.ceil(y0 / step) * step; v <= y1 + 1e-9; v += step) {
      svg('line', { x1: P.l, x2: P.r, y1: Y(v), y2: Y(v), class: 'ang-grid' }, plot);
      svg('text', { x: P.l - 6, y: Y(v) + 4, 'text-anchor': 'end', class: 'ang-tick' }, plot).textContent = v.toFixed(2);
    }
    for (let t = 90; t <= 180; t += 15) {
      svg('line', { x1: X(t), x2: X(t), y1: P.b, y2: P.b + 4, class: 'ang-axis' }, plot);
      svg('text', { x: X(t), y: P.b + 17, 'text-anchor': 'middle', class: 'ang-tick' }, plot).textContent = `${t}°`;
    }
    svg('line', { x1: P.l, x2: P.r, y1: P.b, y2: P.b, class: 'ang-axis' }, plot);
    svg('line', { x1: P.l, x2: P.l, y1: P.t, y2: P.b, class: 'ang-axis' }, plot);
    svg('text', { x: (P.l + P.r) / 2, y: 254, 'text-anchor': 'middle', class: 'ang-tick' }, plot).textContent = 'angle between detectors θ';
    svg('text', { x: 12, y: (P.t + P.b) / 2, 'text-anchor': 'middle', class: 'ang-tick', transform: `rotate(-90 12 ${(P.t + P.b) / 2})` }, plot).textContent = 'W(θ) / W(90°)';
    const curve = (f: (c: number) => number, cls: string) => {
      let d = '';
      for (let t = 90; t <= 180.001; t += 1) d += `${d ? 'L' : 'M'}${X(t).toFixed(1)},${Y(f(Math.cos(t * DEG))).toFixed(1)}`;
      svg('path', { d, class: cls }, plot);
    };
    curve((c) => W(c) / W(0), 'ang-ideal');
    curve(theo, 'ang-theo');
    if (fit) curve((c) => 1 + fit.a2 * c * c + fit.a4 * c ** 4, 'ang-fitc');
    for (const p of ys) {
      svg('line', { x1: X(p.t), x2: X(p.t), y1: Y(p.y - p.e), y2: Y(p.y + p.e), class: 'ang-err' }, plot);
      svg('circle', { cx: X(p.t), cy: Y(p.y), r: 3.2, class: 'ang-pt' }, plot);
    }
    svg('line', { x1: X(st.theta), x2: X(st.theta), y1: P.t, y2: P.b, class: 'ang-now' }, plot);
    plotTitle.textContent = `W(θ) plot with ${ys.length} measured angles` + (fit ? `; fit a2 = ${fmt(fit.a2, 3)}, a4 = ${fmt(fit.a4, 3)}.` : '.');
  }

  // ---------- readout ----------
  function drawTable(pts: Point[], fit: WFit | null) {
    const a = st.alpha * DEG;
    const eff = effCoeffs(a, st.iso);
    const cur = st.data.get(st.theta);
    const d90 = st.data.get(90), d180 = st.data.get(180);
    const an = d90 && d180 ? anisotropyData({ theta: 90 * DEG, ...d90 }, { theta: Math.PI, ...d180 }) : null;
    const pred = anisotropyPred(a, st.iso);
    const flat = pts.length >= 2 ? flatChi2(pts) : null;
    const rows: [string, string, string][] = [
      ['', 'from the counts', 'expected'],
      [`coincidences at ${st.theta}°`, cur ? `${cur.counts.toLocaleString('en')} in ${sci(cur.decays)} decays` : '–',
        cur ? `${Math.round(2 * ((1 - Math.cos(a)) / 2) ** 2 * wEff(Math.cos(st.theta * DEG), a, a, st.iso) * cur.decays).toLocaleString('en')} ± ${Math.round(Math.sqrt(2 * ((1 - Math.cos(a)) / 2) ** 2 * wEff(Math.cos(st.theta * DEG), a, a, st.iso) * cur.decays)).toLocaleString('en')}` : ''],
      ['a₂', fit ? `${fmt(fit.a2)} ± ${fmt(fit.sa2)}` : 'needs 3 angles', `${fmt(eff.a2)} (ideal ${st.iso ? '0' : `1/8 = ${fmt(A2_420)}`})`],
      ['a₄', fit ? `${fmt(fit.a4)} ± ${fmt(fit.sa4)}` : 'needs 3 angles', `${fmt(eff.a4)} (ideal ${st.iso ? '0' : `1/24 = ${fmt(A4_420)}`})`],
      ['fit χ²/dof', fit && fit.dof > 0 ? `${fit.chi2.toFixed(1)} / ${fit.dof}` : '–', flat && flat.dof > 0 ? `flat line: ${flat.chi2.toFixed(1)} / ${flat.dof}` : ''],
      ['anisotropy W(180°)/W(90°) − 1', an ? `${fmt(an.value)} ± ${fmt(an.sigma)}` : 'measure 90° and 180°', `${fmt(pred)} (ideal ${st.iso ? '0' : fmt(ANISO_IDEAL)})`],
      ['cone attenuation', `Q₂ = ${fmt(qk(2, a), 5)}, Q₄ = ${fmt(qk(4, a), 5)}`, 'Q_k = [P_{k−1}(cosα) − P_{k+1}(cosα)] / [(2k+1)(1 − cosα)]'],
    ];
    table.replaceChildren();
    rows.forEach((r, i) => {
      const tr = html('tr', '', '', table);
      r.forEach((c, j) => html(i === 0 || j === 0 ? 'th' : 'td', j > 0 && i > 0 ? 'num' : '', c, tr));
    });
    live.textContent = an ? `Anisotropy from the data ${fmt(an.value, 3)} plus or minus ${fmt(an.sigma, 3)}; expected ${fmt(pred, 3)}.` : '';
  }

  function render() {
    thetaIn.value = String(st.theta); thetaOut.value = `${st.theta}°`;
    alphaIn.value = String(st.alpha); alphaOut.value = `${st.alpha}°`;
    speedIn.value = String(st.speed); speedOut.value = sci(SPEEDS[st.speed]);
    isoIn.checked = st.iso;
    runB.textContent = st.running ? 'Pause' : 'Run';
    scanB.textContent = st.scan ? `Scanning… ${ANGLES[st.scan.i]}°` : 'Scan 90°→180°';
    const pts = points();
    const fit = fitW(pts);
    drawTop();
    drawPlot(pts, fit);
    drawTable(pts, fit);
  }

  // ---------- simulation loop ----------
  function frame(now: number) {
    st.raf = requestAnimationFrame(frame);
    const dt = Math.min(0.1, st.last ? (now - st.last) / 1000 : 0);
    st.last = now;
    if (!st.running || !st.sim || dt <= 0) return;
    const decays = Math.min(SPEEDS[st.speed] * dt, TRIAL_BUDGET / st.sim.p);
    const k = st.sim.run(st.theta * DEG, decays);
    const d = st.data.get(st.theta) ?? { counts: 0, decays: 0 };
    d.counts += k; d.decays += decays;
    st.data.set(st.theta, d);
    if (k > 0) pulse();
    if (st.scan) {
      const target = SPEEDS[st.speed] * SCAN_SECONDS;
      st.scan.start += decays;
      if (st.scan.start >= target) {
        st.scan.i++;
        st.scan.start = 0;
        if (st.scan.i >= ANGLES.length) st.scan = null;
        else st.theta = ANGLES[st.scan.i];
      }
    }
    render();
  }
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let pulseT = 0;
  function pulse() {
    if (reduced || performance.now() - pulseT < 120) return;
    pulseT = performance.now();
    [phiFixed, phiArm()].forEach((phi, i) => {
      const [x, y] = toScreen(phi, R);
      const c = flash[i];
      c.setAttribute('cx', String(x)); c.setAttribute('cy', String(y));
      c.classList.remove('on'); void c.getBoundingClientRect(); c.classList.add('on');
    });
  }

  // ---------- input ----------
  const setTheta = (t: number) => { st.theta = Math.min(180, Math.max(90, Math.round(t / 5) * 5)); st.scan = null; render(); };
  thetaIn.addEventListener('input', () => setTheta(+thetaIn.value));
  alphaIn.addEventListener('input', () => { st.alpha = +alphaIn.value; reset(); });
  speedIn.addEventListener('input', () => { st.speed = +speedIn.value; render(); });
  isoIn.addEventListener('change', () => { st.iso = isoIn.checked; reset(); });
  runB.addEventListener('click', () => { st.running = !st.running; render(); });
  resetB.addEventListener('click', reset);
  scanB.addEventListener('click', () => {
    if (st.scan) { st.scan = null; render(); return; }
    st.scan = { i: 0, start: 0 }; st.theta = ANGLES[0]; st.running = true; render();
  });
  det2.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { setTheta(st.theta + 5); e.preventDefault(); }
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { setTheta(st.theta - 5); e.preventDefault(); }
  });
  let dragging = false;
  const angleAt = (e: PointerEvent) => {
    const r = top.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * 360, y = ((e.clientY - r.top) / r.height) * 200;
    const phi = Math.atan2(C.y - y, x - C.x);
    return 180 - phi / DEG;
  };
  const onDown = (e: PointerEvent) => { dragging = true; top.setPointerCapture(e.pointerId); setTheta(angleAt(e)); };
  const onMove = (e: PointerEvent) => { if (dragging) setTheta(angleAt(e)); };
  const onUp = () => { dragging = false; };
  det2.addEventListener('pointerdown', onDown);
  top.addEventListener('pointermove', onMove);
  top.addEventListener('pointerup', onUp);
  top.addEventListener('pointercancel', onUp);

  render();
  st.raf = requestAnimationFrame(frame);
  return () => { cancelAnimationFrame(st.raf); st.running = false; };
};
