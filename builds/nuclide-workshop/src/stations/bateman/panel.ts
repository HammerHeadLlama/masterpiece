import './bateman.css';
import type { MountStation } from '../types';
import { cfont, TEACHER_EVENT, THEME_EVENT } from '../../ui/teacher';
import { label, type Nuclide } from '../../physics/nuclides';
import { batemanFractions, chainMembers, chainModel, expectedDecays, relActivity, type ChainModel } from './bateman';
import { atomsAt, decaysIn, rollDice, type DiceRun } from './dice';

const BINS_PER_DECADE = 6;
const Y_FLOOR = 1e-6;
const T_MIN = 1e-7, T_MAX = 10 ** 18.5;
const YEAR = 3.15576e7;

function fmtTime(s: number): string {
  const f = (x: number) => (x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toPrecision(2));
  if (s < 1e-3) return `${f(s * 1e6)} µs`;
  if (s < 1) return `${f(s * 1e3)} ms`;
  if (s < 120) return `${f(s)} s`;
  if (s < 7200) return `${f(s / 60)} min`;
  if (s < 2 * 86400) return `${f(s / 3600)} h`;
  if (s < YEAR) return `${f(s / 86400)} d`;
  if (s < 1e3 * YEAR) return `${f(s / YEAR)} y`;
  if (s < 1e6 * YEAR) return `${f(s / YEAR / 1e3)} ky`;
  if (s < 1e9 * YEAR) return `${f(s / YEAR / 1e6)} My`;
  return `${f(s / YEAR / 1e9)} Gy`;
}
const fmtNum = (x: number) => (x === 0 ? '0' : x >= 1e5 || x < 0.01 ? x.toExponential(2).replace('e+', 'e') : x >= 100 ? Math.round(x).toLocaleString('en') : x.toPrecision(3));

interface State {
  n0: number;
  k: number;
  view: 'activity' | 'atoms';
  seed: number;
  pos: number; // playhead, 0..1 along log t
}

export const mount: MountStation = (host, nu) => {
  const all = chainMembers(nu);
  const st: State = { n0: 1000, k: Math.min(all.length, 24), view: 'activity', seed: 1, pos: 0.5 };

  host.innerHTML = `
    <p class="bt-lead">Every nucleus rolls its own dice: it waits a random, exponentially distributed time in each member, then moves on. Dots are one run of the dice (√n error bars); lines are the Bateman solution.</p>
    <div class="bt-controls">
      <label>N₀ <select data-k="n0">${[100, 1000, 10000, 100000].map((v) => `<option value="${v}"${v === 1000 ? ' selected' : ''}>${v.toLocaleString('en')}</option>`).join('')}</select></label>
      <label>Chain <select data-k="k">${all.slice(1).map((m, i) => `<option value="${i + 2}"${i + 2 === st.k ? ' selected' : ''}>to ${label(m)} (${i + 2})</option>`).join('')}</select></label>
      <label>Show <select data-k="view"><option value="activity">activity</option><option value="atoms">atoms</option></select></label>
      <button type="button" class="btn bt-roll">Roll again</button>
      <span class="bt-seed" aria-live="polite"></span>
    </div>
    <div class="bt-plotwrap"><canvas class="bt-plot" role="img"></canvas></div>
    <label class="bt-time">Time <input type="range" min="0" max="1000" value="500" aria-label="Playhead time (log scale)"> <output></output></label>
    <div class="bt-legend"></div>
    <div class="bt-tablewrap"><table class="bt-table"><thead><tr><th>Member</th><th>t½</th><th>Bateman N</th><th>Dice N</th><th>A/A₁ Bateman</th><th>A/A₁ dice (bin)</th></tr></thead><tbody></tbody></table></div>
    <p class="bt-badge" hidden></p>
    <p class="bt-caption" aria-live="polite"></p>`;

  const $ = <T extends Element>(s: string) => host.querySelector(s) as T;
  const canvas = $<HTMLCanvasElement>('.bt-plot');
  const slider = $<HTMLInputElement>('.bt-time input');
  const out = $<HTMLOutputElement>('.bt-time output');

  let model: ChainModel, run: DiceRun, edges: number[], lo = 0, hi = 1, simMs = 0;
  let curves: { t: number[]; y: Float64Array[] } = { t: [], y: [] };
  let dots: { t: number; v: number; e: number }[][] = [];

  function rebuild(reroll: boolean): void {
    model = chainModel(nu, st.k);
    const live = model.lam.slice(0, -1).map((l) => Math.LN2 / l);
    lo = Math.log10(Math.max(T_MIN, 0.01 * Math.min(...live)));
    hi = Math.log10(Math.min(T_MAX, 20 * Math.max(...live)));
    if (hi - lo < 1) hi = lo + 1;
    // Default playhead: 20 half-lives of the longest-lived daughter, where the chain has settled (if it is on the axis).
    const settle = live.length > 1 ? 20 * Math.max(...live.slice(1)) : 10 ** ((lo + hi) / 2);
    st.pos = Math.min(1, Math.max(0, (Math.log10(settle) - lo) / (hi - lo)));
    slider.value = String(Math.round(st.pos * 1000));
    const t0 = performance.now();
    if (reroll || !run || run.n0 !== st.n0 || run.dep.length !== model.lam.length - 1) run = rollDice(model.lam, st.n0, st.seed);
    simMs = performance.now() - t0;
    const nb = Math.ceil((hi - lo) * BINS_PER_DECADE);
    edges = Array.from({ length: nb + 1 }, (_, i) => 10 ** (lo + ((hi - lo) * i) / nb));
    compute();
  }

  function compute(): void {
    const { lam } = model, M = lam.length;
    const np = 400;
    const ts = Array.from({ length: np }, (_, i) => 10 ** (lo + ((hi - lo) * i) / (np - 1)));
    curves = { t: ts, y: ts.map((t) => (st.view === 'activity' ? relActivity(lam, batemanFractions(lam, t)) : batemanFractions(lam, t))) };
    dots = Array.from({ length: M }, () => []);
    const A0 = lam[0] * st.n0;
    for (let b = 0; b + 1 < edges.length; b++) {
      const ta = edges[b], tb = edges[b + 1], tc = Math.sqrt(ta * tb);
      if (st.view === 'activity') {
        const c = decaysIn(run, ta, tb);
        for (let n = 0; n < M - 1; n++) if (c[n] > 0) dots[n].push({ t: tc, v: c[n] / (tb - ta) / A0, e: Math.sqrt(c[n]) / (tb - ta) / A0 });
      } else {
        const a = atomsAt(run, tc);
        for (let n = 0; n < M; n++) if (a[n] > 0) dots[n].push({ t: tc, v: a[n] / st.n0, e: Math.sqrt(a[n]) / st.n0 });
      }
    }
    draw();
    table();
  }

  const colour = (n: number, M: number) => `hsl(${Math.round((n * 330) / Math.max(1, M - 1))} 70% var(--bt-l))`;
  // Hue alone cannot separate 14 series (or any 8+ for red-green colour blindness), so every member
  // also gets its own marker shape and line dash; the legend and table keys draw the same pair.
  const SHAPES = ['circle', 'square', 'triangle', 'diamond'] as const;
  const DASHES = [[], [7, 3], [2, 3]];
  const shapeOf = (n: number) => SHAPES[n % SHAPES.length];
  const dashOf = (n: number) => DASHES[n % DASHES.length];
  const markerPath = (shape: (typeof SHAPES)[number], x: number, y: number, r: number): string => {
    switch (shape) {
      case 'square': return `M${x - r} ${y - r}h${2 * r}v${2 * r}h${-2 * r}Z`;
      case 'triangle': return `M${x} ${y - r * 1.2}L${x + r * 1.1} ${y + r * 0.8}L${x - r * 1.1} ${y + r * 0.8}Z`;
      case 'diamond': return `M${x} ${y - r * 1.3}L${x + r * 1.3} ${y}L${x} ${y + r * 1.3}L${x - r * 1.3} ${y}Z`;
      default: return `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
    }
  };
  const key = (n: number, M: number) =>
    `<svg class="bt-key" width="24" height="10" viewBox="0 0 24 10" aria-hidden="true" style="color:${colour(n, M)}">`
    + `<line x1="1" y1="5" x2="23" y2="5" stroke="currentColor" stroke-width="1.6" stroke-dasharray="${dashOf(n).join(' ')}"/>`
    + `<path d="${markerPath(shapeOf(n), 12, 5, 3)}" fill="currentColor"/></svg>`;
  const tAt = (pos: number) => 10 ** (lo + (hi - lo) * pos);

  function draw(): void {
    const css = getComputedStyle(host);
    const dpr = window.devicePixelRatio || 1;
    const W = canvas.clientWidth, H = canvas.clientHeight;
    if (!W || !H) return;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    const g = canvas.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const L = 56, R = 12, T = 10, B = 34;
    const M = model.lam.length;
    let ymax = 1;
    for (const y of curves.y) for (let n = 0; n < M; n++) if (st.view === 'atoms' || n < M - 1) ymax = Math.max(ymax, y[n]);
    const yhi = Math.ceil(Math.log10(ymax * 1.5)), ylo = Math.log10(Y_FLOOR);
    const X = (t: number) => L + ((Math.log10(t) - lo) / (hi - lo)) * (W - L - R);
    const Y = (v: number) => T + ((yhi - Math.log10(Math.max(v, 1e-30))) / (yhi - ylo)) * (H - T - B);
    const fg = css.getPropertyValue('--fg').trim() || '#222', muted = css.getPropertyValue('--muted').trim() || '#777', grid = css.getPropertyValue('--grid').trim() || '#ddd';
    g.font = cfont(11, 'system-ui, sans-serif');
    g.strokeStyle = grid; g.fillStyle = muted; g.lineWidth = 1;
    for (let e = Math.ceil(ylo); e <= yhi; e++) {
      g.beginPath(); g.moveTo(L, Y(10 ** e)); g.lineTo(W - R, Y(10 ** e)); g.stroke();
      g.textAlign = 'right'; g.fillText(e === 0 ? '1' : `1e${e}`, L - 4, Y(10 ** e) + 4);
    }
    const step = hi - lo > 12 ? 3 : hi - lo > 6 ? 2 : 1;
    g.textAlign = 'center';
    for (let e = Math.ceil(lo); e <= hi; e++) {
      g.beginPath(); g.moveTo(X(10 ** e), T); g.lineTo(X(10 ** e), H - B); g.stroke();
      if (e % step === 0) g.fillText(fmtTime(10 ** e), X(10 ** e), H - B + 14);
    }
    g.fillStyle = fg;
    g.fillText('time since t = 0 (log scale)', (L + W - R) / 2, H - 4);
    g.save(); g.translate(12, (T + H - B) / 2); g.rotate(-Math.PI / 2);
    g.fillText(st.view === 'activity' ? 'activity / A₁(0)' : 'atoms / N₀', 0, 0); g.restore();
    g.save(); g.beginPath(); g.rect(L, T, W - L - R, H - T - B); g.clip();
    for (let n = 0; n < M; n++) {
      if (st.view === 'activity' && n === M - 1) continue;
      g.strokeStyle = g.fillStyle = colour(n, M).replace('var(--bt-l)', css.getPropertyValue('--bt-l').trim() || '45%');
      g.lineWidth = 1.6; g.setLineDash(dashOf(n)); g.beginPath();
      let pen = false;
      curves.t.forEach((t, i) => {
        const v = curves.y[i][n];
        if (v < Y_FLOOR / 10) { pen = false; return; }
        if (pen) g.lineTo(X(t), Y(v)); else { g.moveTo(X(t), Y(v)); pen = true; }
      });
      g.stroke();
      g.lineWidth = 1; g.setLineDash([]);
      for (const d of dots[n]) {
        const x = X(d.t);
        g.beginPath(); g.moveTo(x, Y(d.v + d.e)); g.lineTo(x, Y(Math.max(d.v - d.e, 1e-30))); g.stroke();
        g.fill(new Path2D(markerPath(shapeOf(n), x, Y(d.v), 2.6)));
      }
    }
    g.restore();
    const px = X(tAt(st.pos));
    g.strokeStyle = fg; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(px, T); g.lineTo(px, H - B); g.stroke(); g.setLineDash([]);
  }

  function table(): void {
    const { lam, members } = model, M = lam.length;
    const t = tAt(st.pos);
    out.textContent = `${fmtTime(t)} (${t.toExponential(2)} s)`;
    const f = batemanFractions(lam, t);
    const a = relActivity(lam, f);
    const nAt = atomsAt(run, t);
    const b = Math.min(edges.length - 2, Math.max(0, edges.findIndex((e) => e > t) - 1));
    const ta = edges[b], tb = edges[b + 1];
    const c = decaysIn(run, ta, tb);
    const tbody = $<HTMLTableSectionElement>('.bt-table tbody');
    tbody.innerHTML = members.map((m: Nuclide, n) => {
      const end = n === M - 1;
      const rB = end ? '—' : fmtNum(a[n] / a[0]);
      const rM = end ? '—' : c[0] > 0 ? `${fmtNum(c[n] / c[0])} (${c[n]}/${c[0]})` : `— (${c[n]}/0)`;
      return `<tr><th scope="row">${key(n, M)}${label(m)}</th><td>${end ? (m.cat === 'stable' ? 'stable' : 'end of model') : m.hlText || fmtTime(Math.LN2 / lam[n])}</td><td>${fmtNum(st.n0 * f[n])}</td><td>${nAt[n]}</td><td>${rB}</td><td>${rM}</td></tr>`;
    }).join('');
    let worst = 0;
    for (let n = 1; n < M - 1; n++) worst = Math.max(worst, Math.abs(a[n] / a[0] - 1));
    const badge = $<HTMLParagraphElement>('.bt-badge');
    badge.hidden = !(M > 2 && worst < 0.01);
    badge.textContent = `Secular equilibrium: every A/A₁ within ${(worst * 100).toPrecision(2)}% of 1 (Bateman)`;
    $<HTMLElement>('.bt-seed').textContent = `seed ${st.seed}`;
    const last = members[M - 1];
    let maxDecays = 0;
    for (const d of run.dep) maxDecays = Math.max(maxDecays, d.length);
    const caption = `${st.n0.toLocaleString('en')} nuclei of ${label(members[0])} rolled through ${M - 1} decay${M > 2 ? 's' : ''} to ${label(last)}${last.cat === 'stable' ? '' : ' (chain cut here, treated as the end)'}: ${((M - 1) * st.n0).toLocaleString('en')} exponential lifetimes in ${simMs.toFixed(0)} ms (seed ${st.seed}). `
      + `At ${fmtTime(t)}: ${nAt[0].toLocaleString('en')} ${label(members[0])} left vs Bateman ${fmtNum(st.n0 * f[0])}; ${nAt[M - 1].toLocaleString('en')} ${label(last)} vs ${fmtNum(st.n0 * f[M - 1])}. `
      + `In the bin ${fmtTime(ta)}–${fmtTime(tb)} the dice gave ${c[0]} ${label(members[0])} decays (expected ${fmtNum(st.n0 * expectedDecays(lam, ta, tb)[0])} ± ${fmtNum(Math.sqrt(st.n0 * expectedDecays(lam, ta, tb)[0]))}).`;
    $<HTMLElement>('.bt-caption').textContent = caption;
    canvas.setAttribute('aria-label', `${st.view === 'activity' ? 'Activity' : 'Atoms'} of each member of the ${label(members[0])} chain against log time. ${caption}`);
    const legend = $<HTMLElement>('.bt-legend');
    legend.innerHTML = members.map((m, n) => (st.view === 'activity' && n === M - 1 ? '' : `<span>${key(n, M)}${label(m)}</span>`)).join('');
  }

  const onChange = (e: Event) => {
    const s = e.target as HTMLSelectElement;
    const k = s.dataset.k;
    if (k === 'n0') { st.n0 = +s.value; rebuild(true); }
    else if (k === 'k') { st.k = +s.value; rebuild(true); }
    else if (k === 'view') { st.view = s.value as State['view']; compute(); }
  };
  const onRoll = () => { st.seed += 1; rebuild(true); };
  const onSlide = () => { st.pos = +slider.value / 1000; draw(); table(); };
  host.addEventListener('change', onChange);
  $<HTMLButtonElement>('.bt-roll').addEventListener('click', onRoll);
  slider.addEventListener('input', onSlide);
  const ro = new ResizeObserver(() => draw());
  ro.observe(canvas);
  const onScheme = () => draw();
  addEventListener(THEME_EVENT, onScheme);
  addEventListener(TEACHER_EVENT, onScheme);
  rebuild(true);

  return () => {
    ro.disconnect();
    removeEventListener(THEME_EVENT, onScheme);
    removeEventListener(TEACHER_EVENT, onScheme);
    host.removeEventListener('change', onChange);
  };
};
