// Isomer station: where the measured isomers sit against the Weisskopf single-particle estimate,
// and an exact-event Monte Carlo of a sample decaying. Every number on screen comes from physics.ts
// (Weisskopf formula, hindrance, Monte Carlo) or the baked isomer records in schemes.json.
import './isomer.css';
import type { Nuclide } from '../../physics/nuclides';
import { Rng } from '../../physics/rng';
import { svgTextFloor } from '../../ui/teacher';
import type { MountStation } from '../types';
import type { Transition } from './physics';
import {
  alphaFromIntensities, expectedPhotons, fitHalfLife, HBARC, hindrance, ISOMERS, R0, IsomerMC, parseMult,
  photonsPerDecay, weisskopfHalfLife, type DecayEvent, type Hindrance, type Isomer, type Kind,
} from './physics';

const SVGNS = 'http://www.w3.org/2000/svg';
const SAMPLE = 10000;      // nuclei in "Decay a sample"
const RUN_SECONDS = 5;     // wall time of the animation
const RUN_HALF_LIVES = 6;  // simulated time shown by the animation
const MULTS: { kind: Kind; L: number }[] = [1, 2, 3, 4].flatMap((L) => [{ kind: 'E' as Kind, L }, { kind: 'M' as Kind, L }]);
const CARD_ISOMER: Record<string, string> = { '27,33': '60co', '55,82': '137cs', '56,77': '133ba', '43,56': '99tc' };

const sup = (n: number) => String(n).split('').map((c) => '⁰¹²³⁴⁵⁶⁷⁸⁹⁻'['0123456789-'.indexOf(c)] ?? c).join('');
const sci = (x: number, d = 2) => {
  if (!Number.isFinite(x)) return '–';
  if (x === 0) return '0';
  const e = Math.floor(Math.log10(Math.abs(x)));
  if (e >= -2 && e < 4) return String(Number(x.toPrecision(d + 1)));
  return `${(x / 10 ** e).toFixed(d)}×10${sup(e)}`;
};
/** Human time from seconds, picking a unit that keeps the mantissa readable. */
function dur(s: number, d = 3): string {
  if (!Number.isFinite(s)) return '–';
  const units: [number, string][] = [[3.15576e7, 'y'], [86400, 'd'], [3600, 'h'], [60, 'min'], [1, 's']];
  if (s >= 1e3 * 3.15576e7) return `${sci(s / 3.15576e7)} y`;
  if (s < 1e-3) return `${sci(s)} s`;
  if (s < 1) return `${(s * 1e3).toPrecision(d)} ms`;
  for (const [u, n] of units) if (s >= u * (n === 's' ? 0 : 1.5)) return `${(s / u).toPrecision(d)} ${n}`;
  return `${s.toPrecision(d)} s`;
}

interface JP { j: number; p: 1 | -1 }
function parseJP(s: string): JP | null {
  const m = /^\(?(\d+)(?:\/(\d+))?\)?\s*([+-])/.exec(s.replace('−', '-'));
  if (!m) return null;
  return { j: m[2] ? Number(m[1]) / Number(m[2]) : Number(m[1]), p: m[3] === '-' ? -1 : 1 };
}
/** Lowest multipole the selection rules allow for Ji → Jf: L = max(|ΔJ|, 1), E if the parity change matches (−1)^L. */
function lowestMultipole(a: JP, b: JP): { kind: Kind; L: number; dJ: number; flip: boolean } {
  const dJ = Math.abs(a.j - b.j), L = Math.max(1, Math.round(dJ)), flip = a.p !== b.p;
  return { kind: flip === (L % 2 === 1) ? 'E' : 'M', L, dJ, flip };
}
const jpText = (s: string) => s.replace('-', '⁻').replace('+', '⁺');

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

interface Run { events: DecayEvent[]; times: Float64Array; sorted: Float64Array; t0: number; shown: number; done: boolean }

export const mount: MountStation = (host: HTMLElement, nu: Nuclide) => {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const st = {
    iso: ISOMERS.find((i) => i.key === CARD_ISOMER[`${nu.z},${nu.n}`]) ?? ISOMERS[0],
    run: null as Run | null,
    seed: 1,
    raf: 0,
  };
  const A = (i: Isomer) => i.z + i.n;
  const hinds = (i: Isomer) => i.out.filter((t) => t.I > 0).map((t) => hindrance(i, t)).filter((h): h is Hindrance => !!h);
  const isoName = (i: Isomer) => i.name;

  // ---------- layout ----------
  const cap = html('p', 'caption', '', host);
  const picker = html('div', 'iso-pick', '', host);
  picker.setAttribute('role', 'group');
  picker.setAttribute('aria-label', 'Isomer');
  const pickBtns = ISOMERS.map((i) => {
    const b = html('button', 'btn', isoName(i), picker) as HTMLButtonElement;
    b.type = 'button';
    b.addEventListener('click', () => { st.iso = i; st.run = null; render(); });
    return b;
  });
  const grid = html('div', 'iso-layout', '', host);
  const left = html('div', 'iso-col', '', grid);
  const right = html('div', 'iso-col', '', grid);

  const plot = svg('svg', { viewBox: '0 0 440 330', class: 'iso-plot', role: 'img' }, html('div', 'iso-scroll', '', left));
  const plotTitle = svg('title', {}, plot);
  const legend = html('p', 'iso-legend', '', left);
  const transTable = html('table', 'iso-table', '', html('div', 'iso-tablewrap', '', left));

  const levels = svg('svg', { viewBox: '0 0 400 210', class: 'iso-levels', role: 'img' }, html('div', 'iso-scroll', '', right));
  const levelsTitle = svg('title', {}, levels);
  const rules = html('p', 'iso-rules', '', right);

  const mcBox = html('div', 'iso-mc', '', right);
  const mcBtns = html('div', 'iso-btns', '', mcBox);
  const runB = html('button', 'btn primary', '', mcBtns) as HTMLButtonElement;
  runB.type = 'button';
  const pop = svg('svg', { viewBox: '0 0 360 185', class: 'iso-pop', role: 'img' }, html('div', 'iso-scroll', '', mcBox));
  const popTitle = svg('title', {}, pop);
  const mcTable = html('table', 'iso-table', '', mcBox);
  const live = html('p', 'visually-hidden', '', mcBox);
  live.setAttribute('aria-live', 'polite');
  // label sizes and the gaps between them follow the rendered size (>= 11px on a phone)
  let ready = false;
  const plotFs = svgTextFloor(plot, 11.5, () => { if (ready) drawPlot(); });
  const floors = [plotFs, svgTextFloor(levels), svgTextFloor(pop)];

  // ---------- T½ vs E plot ----------
  // margins grow with the label size (svgTextFloor): room for 10⁻¹⁸ ticks and the axis titles
  const P = { l: 60, r: 380, t: 12, b: 290 };
  const EMIN = 1, EMAX = 3000;       // keV
  const LY0 = -18, LY1 = 20;          // log10 seconds
  const X = (e: number) => P.l + (Math.log10(e / EMIN) / Math.log10(EMAX / EMIN)) * (P.r - P.l);
  const Y = (ly: number) => P.b - ((ly - LY0) / (LY1 - LY0)) * (P.b - P.t);
  const clampY = (ly: number) => Math.min(LY1, Math.max(LY0, ly));

  function drawPlot() {
    plot.replaceChildren(plotTitle);
    const a = A(st.iso);
    const fs = plotFs.fs();
    P.l = Math.max(60, 3.8 * fs + 12);
    P.b = Math.min(290, 330 - 2.75 * fs - 2);
    const avoid: SVGGraphicsElement[] = []; // labels a transition label must not cover
    for (let ly = LY0; ly <= LY1; ly += 6) {
      svg('line', { x1: P.l, x2: P.r, y1: Y(ly), y2: Y(ly), class: 'iso-grid' }, plot);
      const t = svg('text', { x: P.l - 6, y: Y(ly) + 0.35 * fs, 'text-anchor': 'end', class: 'iso-tick' }, plot);
      t.textContent = `10${sup(ly)}`;
      avoid.push(t);
    }
    for (const e of [1, 10, 100, 1000]) {
      svg('line', { x1: X(e), x2: X(e), y1: P.t, y2: P.b, class: 'iso-grid' }, plot);
      svg('text', { x: X(e), y: P.b + 1.1 * fs + 2, 'text-anchor': e === EMIN ? 'start' : 'middle', class: 'iso-tick' }, plot).textContent = e >= 1000 ? `${e / 1000} MeV` : `${e} keV`;
    }
    // reference marks: 1 ps, 1 s, 1 day
    for (const [s, lab] of [[1e-12, '1 ps'], [1, '1 s'], [86400, '1 day']] as [number, string][]) {
      svg('line', { x1: P.l, x2: P.r, y1: Y(Math.log10(s)), y2: Y(Math.log10(s)), class: 'iso-ref' }, plot);
      const t = svg('text', { x: P.l + 4, y: Y(Math.log10(s)) - 3, class: 'iso-reflab' }, plot);
      t.textContent = lab;
      avoid.push(t);
    }
    svg('line', { x1: P.l, x2: P.r, y1: P.b, y2: P.b, class: 'iso-axis' }, plot);
    svg('line', { x1: P.l, x2: P.l, y1: P.t, y2: P.b, class: 'iso-axis' }, plot);
    svg('text', { x: (P.l + P.r) / 2, y: P.b + 2.45 * fs + 2, 'text-anchor': 'middle', class: 'iso-tick' }, plot).textContent = 'γ energy';
    const yx = 1.05 * fs + 1;
    svg('text', { x: yx, y: (P.t + P.b) / 2, 'text-anchor': 'middle', class: 'iso-tick', transform: `rotate(-90 ${yx} ${(P.t + P.b) / 2})` }, plot)
      .textContent = 'partial γ half-life (s)';

    // Weisskopf lines for this A: straight lines on log-log (T ∝ E^−(2L+1))
    const wlabs: { x: number; y: number; el: SVGTextElement }[] = [];
    for (const m of MULTS) {
      const ly = (e: number) => Math.log10(weisskopfHalfLife(m.kind, m.L, e / 1000, a));
      let d = '';
      let lastIn: number | null = null;
      for (let k = 0; k <= 120; k++) {
        const e = EMIN * (EMAX / EMIN) ** (k / 120);
        const v = ly(e);
        if (v < LY0 || v > LY1) continue;
        d += `${d ? 'L' : 'M'}${X(e).toFixed(1)},${Y(v).toFixed(1)}`;
        lastIn = e;
      }
      if (!d) continue;
      svg('path', { d, class: `iso-w iso-w-${m.kind}` }, plot);
      const lx = lastIn!;
      const lab = svg('text', { x: Math.min(P.r + 4, X(lx) + 4), y: Y(clampY(ly(lx))) + 0.35 * fs, class: `iso-wlab iso-w-${m.kind}` }, plot);
      lab.textContent = `${m.kind}${m.L}`;
      wlabs.push({ x: +lab.getAttribute('x')!, y: +lab.getAttribute('y')!, el: lab });
    }
    // EL and ML lines of the same L leave the plot close together: push their labels apart vertically
    const gap = 1.15 * fs; // live SVG font size in viewBox units (svgTextFloor), so labels never touch
    wlabs.sort((p, q) => p.y - q.y);
    for (let i = 1; i < wlabs.length; i++) {
      for (let j = 0; j < i; j++) {
        if (Math.abs(wlabs[i].x - wlabs[j].x) < 2.2 * fs && wlabs[i].y - wlabs[j].y < gap) wlabs[i].y = wlabs[j].y + gap;
      }
    }
    // then pull any pushed past the x axis back up, keeping the gaps
    for (let i = wlabs.length - 1, cap = P.b - 2; i >= 0; i--) {
      if (wlabs[i].y > cap) wlabs[i].y = cap;
      if (i > 0 && Math.abs(wlabs[i].x - wlabs[i - 1].x) < 2.2 * fs) cap = wlabs[i].y - gap;
      else cap = P.b - 2;
      wlabs[i].el.setAttribute('y', wlabs[i].y.toFixed(1));
      avoid.push(wlabs[i].el);
    }

    // measured transitions: every isomer, the chosen one highlighted
    for (const iso of ISOMERS) {
      for (const h of hinds(iso)) {
        const on = iso === st.iso;
        const g = svg('g', { class: on ? 'iso-pt on' : 'iso-pt' }, plot);
        const ly = Math.log10(h.tGamma);
        svg('circle', { cx: X(h.t.e), cy: Y(clampY(ly)), r: on ? 5 : 3.5 }, g);
        svg('title', {}, g).textContent =
          `${iso.name} ${h.t.e.toFixed(1)} keV ${h.kind}${h.L}: T½,γ = ${dur(h.tGamma)}, Weisskopf (A = ${A(iso)}) ${dur(h.tW)}, log₁₀F = ${h.logF.toFixed(2)}`;
        if (on) {
          const flip = X(h.t.e) > (P.l + P.r) / 2; // right half: label to the left of the point so it stays inside
          const px = X(h.t.e), py = Y(clampY(ly));
          const lab = svg('text', { x: px + (flip ? -8 : 8), y: py - 6, 'text-anchor': flip ? 'end' : 'start', class: 'iso-ptlab' }, g);
          lab.textContent = `${h.t.e < 10 ? h.t.e.toFixed(2) : h.t.e.toFixed(0)} keV, log F = ${h.logF.toFixed(2)}`;
          // above the point, else below it, on either side; first spot that covers no tick, reference or earlier label and stays in the plot
          const spots = [py - 6, py + fs + 4, py - 6 - fs, py + 2 * fs + 4, py - 6 - 2 * fs, py + 3 * fs + 4]
            .flatMap((y) => [[flip, y], [!flip, y]] as [boolean, number][]);
          const place = ([fl, y]: [boolean, number]) => {
            lab.setAttribute('x', (px + (fl ? -8 : 8)).toFixed(1));
            lab.setAttribute('text-anchor', fl ? 'end' : 'start');
            lab.setAttribute('y', y.toFixed(1));
          };
          // Penalty: area outside the plot (weighted, since clipped text is unreadable) plus area over other labels.
          const cost = () => {
            const b = lab.getBBox();
            const inW = Math.max(0, Math.min(440, b.x + b.width) - Math.max(P.l, b.x));
            const inH = Math.max(0, Math.min(P.b, b.y + b.height) - Math.max(0, b.y));
            let c = 4 * (b.width * b.height - inW * inH);
            for (const o of avoid) {
              const q = o.getBBox();
              c += Math.max(0, Math.min(b.x + b.width, q.x + q.width) - Math.max(b.x, q.x)) * Math.max(0, Math.min(b.y + b.height, q.y + q.height) - Math.max(b.y, q.y));
            }
            return c;
          };
          let best = spots[0], bestC = Infinity;
          for (const sp of spots) {
            place(sp);
            const c = cost();
            if (c < bestC) { best = sp; bestC = c; }
            if (c === 0) break;
          }
          place(best);
          avoid.push(lab);
        }
      }
    }
    plotTitle.textContent = `Partial γ half-life against γ energy, log-log, with Weisskopf estimates E1 to E4 and M1 to M4 for A = ${a}. ` +
      hinds(st.iso).map((h) => `${st.iso.name} ${h.t.e.toFixed(1)} keV ${h.kind}${h.L}: log10 F = ${h.logF.toFixed(2)}.`).join(' ');
    legend.innerHTML =
      `<span class="k e">━</span> electric EL &nbsp; <span class="k m">┅</span> magnetic ML: Weisskopf single-particle estimate, A = ${a}, R = 1.2 A<sup>1/3</sup> fm. ` +
      `<span class="k pt">●</span> ${st.iso.name} (other isomers faded; each one's F uses its own A). Hover a point for its numbers.`;
  }

  function drawTransTable() {
    const rows: string[][] = [['transition', 'multipole', 'α', 'γ per decay', 'T½,γ', 'Weisskopf T½,W', 'log₁₀F']];
    for (const h of hinds(st.iso)) {
      rows.push([
        `${h.t.e < 10 ? h.t.e.toFixed(4) : h.t.e.toFixed(3)} keV`, h.t.mult, sci(h.t.alpha, 3), sci(photonsPerDecay(st.iso, h.t), 3),
        dur(h.tGamma), dur(h.tW), h.logF.toFixed(2),
      ]);
    }
    fillTable(transTable, rows, 'Transitions leaving the isomer');
    if (st.iso.feed) {
      const t = st.iso.out[0], f = st.iso.feed, a = alphaFromIntensities(st.iso);
      const z = (a.alpha - t.alpha) / a.sigma;
      const tr = html('tr', 'iso-check', '', transTable);
      html('td', '', '', tr).textContent = 'α from intensities';
      const td = html('td', 'num', '', tr);
      td.colSpan = 6;
      td.textContent = `I_γ / I_feed = ${t.I} / ${f.I} = 1/(1+α) → α = ${a.alpha.toFixed(4)} ± ${a.sigma.toFixed(4)}, vs quoted ${t.alpha} (${z >= 0 ? '+' : ''}${z.toFixed(1)}σ)`;
    }
  }

  function fillTable(t: HTMLTableElement, rows: string[][], caption: string) {
    t.replaceChildren();
    html('caption', '', caption, t);
    rows.forEach((r, i) => {
      const tr = html('tr', '', '', t);
      r.forEach((c, j) => html(i === 0 ? 'th' : 'td', j > 0 && i > 0 ? 'num' : '', c, tr));
    });
  }

  // ---------- level sketch ----------
  function drawLevels() {
    levels.replaceChildren(levelsTitle);
    const iso = st.iso;
    const es = [...new Set([0, iso.level, ...iso.out.map((t) => t.to), ...iso.below.flatMap((b) => [b.from, b.to])].map((e) => +e.toFixed(3)))].sort((a, b) => a - b);
    const top = 40, bot = 180, x0 = 92, x1 = 262;
    const yOf = (e: number) => bot - (es.indexOf(+e.toFixed(3)) / Math.max(1, es.length - 1)) * (bot - top);
    for (const e of es) {
      const y = yOf(e);
      const isIso = Math.abs(e - iso.level) < 0.01;
      svg('line', { x1: x0, x2: x1, y1: y, y2: y, class: isIso ? 'iso-lvl iso' : 'iso-lvl' }, levels);
      svg('text', { x: x0 - 6, y: y + 4, 'text-anchor': 'end', class: 'iso-tick' }, levels).textContent = `${e < 10 && e > 0 ? e.toFixed(2) : e.toFixed(1)} keV`;
      const jp = isIso ? iso.jp : e === 0 ? iso.groundJp : '';
      if (jp) {
        const lab = svg('text', { x: x1 + 6, y: y + 4, class: isIso ? 'iso-lvlab iso' : 'iso-lvlab' }, levels);
        lab.textContent = jpText(jp);
        if (isIso) svg('tspan', { x: x1 + 6, dy: '1.25em' }, lab).textContent = `T½ = ${dur(iso.hlSec)}`;
      }
    }
    const arrows = [...iso.out.filter((t) => t.I > 0), ...iso.below];
    arrows.forEach((t, k) => {
      const x = x0 + 30 + (k * (x1 - x0 - 60)) / Math.max(1, arrows.length - 1);
      const ya = yOf(t.from), yb = yOf(t.to);
      svg('line', { x1: x, x2: x, y1: ya + 2, y2: yb - 7, class: 'iso-arrow' }, levels);
      svg('path', { d: `M${x - 4},${yb - 8} L${x + 4},${yb - 8} L${x},${yb - 1} Z`, class: 'iso-head' }, levels);
      // Label in the first gap below the start level, so it never sits on a level the arrow passes.
      const next = yOf(es[es.indexOf(+t.to.toFixed(3)) > -1 ? Math.max(es.indexOf(+t.to.toFixed(3)), es.indexOf(+t.from.toFixed(3)) - 1) : 0]);
      const lab = svg('text', { x: x + 5, y: (ya + next) / 2 - 2, class: 'iso-alab' }, levels);
      lab.textContent = t.e < 10 ? t.e.toFixed(2) : t.e.toFixed(1);
      svg('tspan', { x: x + 5, dy: '1.15em' }, lab).textContent = t.mult;
    });
    svg('text', { x: 6, y: 16, class: 'iso-lvlab' }, levels).textContent = `${iso.name}${iso.itFrac < 1 ? `  (IT ${(iso.itFrac * 100).toPrecision(5)}%)` : ''}`;
    levelsTitle.textContent = `Levels of ${iso.name}: isomer at ${iso.level} keV, ${iso.jp}, half-life ${dur(iso.hlSec)}; ground ${iso.groundJp}. Levels drawn evenly spaced, not to scale.`;

    const a = parseJP(iso.jp), b = parseJP(iso.groundJp);
    const direct = iso.out.find((t) => t.to === 0);
    if (a && b && direct) {
      const lm = lowestMultipole(a, b);
      const pm = parseMult(direct.mult);
      rules.innerHTML =
        `Straight to the ground state: ${jpText(iso.jp)} → ${jpText(iso.groundJp)}, ΔJ = ${lm.dJ}, parity ${lm.flip ? 'changes' : 'unchanged'}. ` +
        `The lowest multipole allowed is <b>${lm.kind}${lm.L}</b>` +
        (pm ? ` (the dataset says ${direct.mult}${pm.kind === lm.kind && pm.L === lm.L ? ', the same' : ''}).` : '.') +
        ` Each step up in L costs a factor of roughly (kR)² ≈ ${sci(((direct.e / 1000 / HBARC) * R0 * Math.cbrt(A(iso))) ** 2, 1)} in rate at ${direct.e.toFixed(0)} keV, which is why the state waits.`;
      // The branch that carries most decays (γ + conversion electrons) can be a different route, as in Tc-99m.
      const share = (t: Transition) => photonsPerDecay(iso, t) * (1 + t.alpha);
      const main = iso.out.reduce((m, t) => (share(t) > share(m) ? t : m));
      if (main !== direct) {
        rules.innerHTML += ` Most decays (${(100 * share(main) / iso.itFrac).toFixed(1)}% of IT) take a different route: the ${main.e < 10 ? main.e.toFixed(2) : main.e.toFixed(1)} keV ${main.mult} ` +
          `to the ${main.to} keV level` +
          (main.alpha > 1
            ? main.alpha > 1e3
              ? `, and only 1 in ${sci(1 + main.alpha, 1)} of those gives a γ: the rest hand the energy to an atomic electron (α = ${sci(main.alpha, 2)}).`
              : `, ${(100 * main.alpha / (1 + main.alpha)).toFixed(0)}% of them by a conversion electron rather than a γ (α = ${sci(main.alpha, 2)}).`
            : '.');
      }
    } else rules.textContent = '';
  }

  // ---------- Monte Carlo sample ----------
  function startRun() {
    const mc = new IsomerMC(st.iso, new Rng(1000 + st.seed++));
    const events = Array.from({ length: SAMPLE }, () => mc.decay());
    const times = Float64Array.from(events, (e) => e.t);
    const sorted = Float64Array.from(times).sort();
    st.run = { events, times, sorted, t0: performance.now(), shown: 0, done: reduced };
    if (reduced) st.run.shown = SAMPLE;
  }
  const tView = () => st.iso.hlSec * RUN_HALF_LIVES;
  const decayedBy = (r: Run, t: number) => {
    let lo = 0, hi = r.sorted.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (r.sorted[m] <= t) lo = m + 1; else hi = m; }
    return lo;
  };

  function drawPop() {
    pop.replaceChildren(popTitle);
    const Q = { l: 56, r: 348, t: 12, b: 140 };
    const T = tView();
    const x = (t: number) => Q.l + (t / T) * (Q.r - Q.l);
    const y = (n: number) => Q.b - (n / SAMPLE) * (Q.b - Q.t);
    for (let k = 0; k <= RUN_HALF_LIVES; k++) {
      svg('line', { x1: x(k * st.iso.hlSec), x2: x(k * st.iso.hlSec), y1: Q.t, y2: Q.b, class: 'iso-grid' }, pop);
      svg('text', { x: x(k * st.iso.hlSec), y: Q.b + 18, 'text-anchor': 'middle', class: 'iso-tick' }, pop).textContent = k ? `${k}` : '';
    }
    for (const f of [0, 0.25, 0.5, 0.75, 1]) {
      svg('text', { x: Q.l - 5, y: y(f * SAMPLE) + 4, 'text-anchor': 'end', class: 'iso-tick' }, pop).textContent = String(f * SAMPLE);
    }
    svg('line', { x1: Q.l, x2: Q.r, y1: Q.b, y2: Q.b, class: 'iso-axis' }, pop);
    svg('line', { x1: Q.l, x2: Q.l, y1: Q.t, y2: Q.b, class: 'iso-axis' }, pop);
    svg('text', { x: (Q.l + Q.r) / 2, y: 178, 'text-anchor': 'middle', class: 'iso-tick' }, pop).textContent =
      `time in half-lives (1 = ${dur(st.iso.hlSec)})`;
    // expectation N0 e^(−λt)
    let d = '';
    for (let k = 0; k <= 100; k++) { const t = (k / 100) * T; d += `${d ? 'L' : 'M'}${x(t).toFixed(1)},${y(SAMPLE * 2 ** (-t / st.iso.hlSec)).toFixed(1)}`; }
    svg('path', { d, class: 'iso-expect' }, pop);
    const r = st.run;
    if (r) {
      const tNow = r.done ? T : Math.min(T, ((performance.now() - r.t0) / 1000 / RUN_SECONDS) * T);
      let p = `M${x(0)},${y(SAMPLE)}`;
      const steps = 160;
      for (let k = 1; k <= steps; k++) {
        const t = (k / steps) * tNow;
        p += `L${x(t).toFixed(1)},${y(SAMPLE - decayedBy(r, t)).toFixed(1)}`;
      }
      svg('path', { d: p, class: 'iso-sim' }, pop);
      r.shown = r.done ? SAMPLE : decayedBy(r, tNow);
    }
    popTitle.textContent = r
      ? `Undecayed nuclei against time: ${SAMPLE - r.shown} of ${SAMPLE} left; dashed line is ${SAMPLE} × 2^(−t/T½).`
      : `Undecayed nuclei against time; press Decay a sample.`;
  }

  function drawMC() {
    const r = st.run;
    runB.textContent = r && !r.done ? 'Decaying…' : r ? 'Decay a new sample' : `Decay a sample (${SAMPLE.toLocaleString('en')} nuclei)`;
    runB.disabled = !!r && !r.done;
    const rows: string[][] = [['', 'Monte Carlo', 'expected']];
    if (!r) {
      rows.push(['nuclei', '–', SAMPLE.toLocaleString('en')]);
      fillTable(mcTable, rows, 'Sample');
      live.textContent = '';
      return;
    }
    // count emissions from the decays shown so far (events are in draw order, not time order)
    const cut = r.done ? Infinity : r.shown ? r.sorted[r.shown - 1] : -1;
    const lines = new Map<number, { g: number; e: number; alpha: number }>();
    for (const t of [...st.iso.out, ...st.iso.below]) lines.set(t.e, { g: 0, e: 0, alpha: t.alpha });
    let other = 0;
    for (const ev of r.events) {
      if (ev.t > cut) continue;
      if (ev.branch === 'other') { other++; continue; }
      for (const l of ev.lines) { const c = lines.get(l.e)!; if (l.gamma) c.g++; else c.e++; }
    }
    rows.push(['decayed', `${r.shown.toLocaleString('en')} of ${SAMPLE.toLocaleString('en')}`, '']);
    if (r.done) {
      const fit = fitHalfLife(r.times);
      rows.push(['half-life (ML fit, all decay times)', `${dur(fit.t, 4)} ± ${dur(fit.sigma, 2)}`, dur(st.iso.hlSec, 5)]);
    } else rows.push(['half-life (ML fit, all decay times)', 'when every nucleus has decayed', dur(st.iso.hlSec, 5)]);
    if (!st.iso.feed) rows.push(['other branch (β / EC, not IT)', other.toLocaleString('en'), `${sci((1 - st.iso.itFrac) * r.shown, 2)}`]);
    for (const [e, c] of lines) {
      const lab = `${e < 10 ? e.toFixed(2) : e.toFixed(1)} keV: γ / e⁻`;
      const ratio = c.g > 0 ? `e⁻/γ = ${sci(c.e / c.g, 3)} ± ${sci((c.e / c.g) * Math.sqrt(1 / Math.max(c.e, 1) + 1 / c.g), 1)}` : 'no γ yet';
      rows.push([lab, `${c.g.toLocaleString('en')} / ${c.e.toLocaleString('en')}; ${ratio}`, `α = ${sci(c.alpha, 3)}; ${sci(expectedPhotons(st.iso, e) * r.shown, 3)} γ`]);
    }
    fillTable(mcTable, rows, `Sample of ${SAMPLE.toLocaleString('en')} ${st.iso.name} nuclei`);
    if (r.done) {
      const fit = fitHalfLife(r.times);
      live.textContent = `Fitted half-life ${dur(fit.t, 4)}, expected ${dur(st.iso.hlSec, 5)}.`;
    }
  }

  function frame() {
    const r = st.run;
    if (!r || r.done) { st.raf = 0; return; }
    if ((performance.now() - r.t0) / 1000 >= RUN_SECONDS) r.done = true;
    drawPop();
    drawMC();
    st.raf = r.done ? 0 : requestAnimationFrame(frame);
  }

  function drawCaption() {
    const iso = st.iso;
    const ws = hinds(iso);
    const main = ws.reduce((a, b) => (b.t.I * (1 + b.t.alpha) > a.t.I * (1 + a.t.alpha) ? b : a), ws[0]);
    const tw = main ? dur(main.tW) : '–';
    cap.textContent =
      `${iso.name} sits ${iso.level < 100 ? iso.level.toFixed(2) : iso.level.toFixed(1)} keV above the ground state of ${iso.name.split('-')[0]}-${A(iso)} and lives ${dur(iso.hlSec)}. ` +
      `A typical excited state lives picoseconds; the single-particle (Weisskopf) estimate for its main transition is ${tw}. The plot shows why.`;
    pickBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(ISOMERS[i] === iso)));
  }

  function render() {
    drawCaption();
    drawPlot();
    drawTransTable();
    drawLevels();
    drawPop();
    drawMC();
  }

  runB.addEventListener('click', () => {
    startRun();
    render();
    if (!st.raf && !st.run!.done) st.raf = requestAnimationFrame(frame);
  });

  render();
  ready = true;
  return () => { floors.forEach((f) => f.stop()); if (st.raf) cancelAnimationFrame(st.raf); st.raf = 0; st.run = null; };
};
