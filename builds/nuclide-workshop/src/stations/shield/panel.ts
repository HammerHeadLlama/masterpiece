// Shield station: a Pb slab between a point source and the 3″×3″ NaI crystal, and an optional Pb wall behind the
// source. The spectrum fills live from the transport in physics.ts. Every number on screen comes from that
// simulation (net areas, buildup, bump peak) or the baked NIST Pb table (μ, HVL, K edge).
import './shield.css';
import { Hist } from '../../physics/detector';
import type { Nuclide } from '../../physics/nuclides';
import { netArea } from '../../physics/peakarea';
import { Rng } from '../../physics/rng';
import { emitter, type SourceKey } from '../../physics/source';
import { svgTextFloor } from '../../ui/teacher';
import type { MountStation } from '../types';
import {
  bumpPeak, cosSlab, CRYSTAL, EMAX, GEOM, K_MEAN, KEV_PER_CH, NB, PB, runStratum, scatterAt, weightedArea,
  type Line, type Setup,
} from './physics';

const SVGNS = 'http://www.w3.org/2000/svg';
const N_FWD = 400_000;   // photons into the cone that holds the slab, per run (lead, and again for the no-lead prediction)
const N_BACK = 300_000;  // photons into the cone that holds the wall, when the wall is on
const CHUNK = 5_000;     // photons per runStratum call; frames take chunks until ~14 ms are used
const FRAME_MS = 14;
const SOURCES: { key: SourceKey; name: string; card: string }[] = [
  { key: '137cs', name: 'Cs-137', card: '55,82' },
  { key: '60co', name: 'Co-60', card: '27,33' },
];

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
const fx = (v: number, d: number) => (Number.isFinite(v) ? v.toFixed(d) : '–');
const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const pow10 = (L: number) => (L === 0 ? '1' : L === 1 ? '10' : `10${L < 0 ? '⁻' : ''}${[...String(Math.abs(L))].map((c) => SUP[+c]).join('')}`);
/** 2 significant figures; below 10⁻³ as m × 10⁻ⁿ (no raw e-notation on screen). */
const sci = (v: number) => {
  if (!(v > 0) || v >= 0.001) return v.toPrecision(2);
  let L = Math.floor(Math.log10(v));
  let m = +(v / 10 ** L).toFixed(1);
  if (m >= 10) { m = 1; L += 1; }
  return `${m.toFixed(1)} × ${pow10(L)}`;
};
const kev = (e: number) => (e < 100 ? e.toFixed(1) : e.toFixed(0));

interface Acc { h: Hist; n: number; decays: number }
interface Run {
  setup: Setup; lines: Line[]; cos: number; rng: Rng;
  fwd: Acc; back: Acc; pred: { h: Hist; h2: Hist; x: number } | null; predN: number;
  done: boolean;
}

export const mount: MountStation = (host: HTMLElement, nu: Nuclide) => {
  const st = {
    src: SOURCES.find((s) => s.card === `${nu.z},${nu.n}`) ?? SOURCES[0],
    x: 1,
    wall: false,
    seed: 1,
    run: null as Run | null,
    raf: 0,
  };
  const em = () => emitter(st.src.key);
  /** Photon lines of the source as the station tracks them (all γ and x-ray lines, singles). */
  const lines = (): Line[] => em().lines.map((l) => ({ E: l.E, perDecay: l.perDecay }));
  /** γ lines worth a marker: above 100 keV and at least 1 per 100 decays. */
  const gammas = () => em().lines.filter((l) => l.tag.startsWith('γ') && l.E > 100 && l.perDecay >= 0.01);
  const main = () => gammas().reduce((a, b) => (b.perDecay > a.perDecay ? b : a));

  // ---------- layout ----------
  const cap = html('p', 'sh-lede', '', host);
  const ctl = html('div', 'sh-controls', '', host);
  const srcGroup = html('div', 'sh-src', '', ctl);
  srcGroup.setAttribute('role', 'group');
  srcGroup.setAttribute('aria-label', 'Source');
  const srcBtns = SOURCES.map((s) => {
    const b = html('button', 'btn', s.name, srcGroup) as HTMLButtonElement;
    b.type = 'button';
    b.addEventListener('click', () => { st.src = s; restart(); });
    return b;
  });
  const xLab = html('label', '', 'Pb thickness ', ctl);
  const xIn = html('input', '', '', xLab) as HTMLInputElement;
  Object.assign(xIn, { type: 'range', min: '0', max: String(GEOM.XMAX), step: '0.1', value: String(st.x) });
  const xOut = html('output', '', '', xLab);
  xLab.append(' cm');
  const wLab = html('label', 'sh-chk', '', ctl);
  const wIn = html('input', '', '', wLab) as HTMLInputElement;
  wIn.type = 'checkbox';
  wLab.append(' Pb wall behind the source');
  const runB = html('button', 'btn primary', 'Run again', ctl) as HTMLButtonElement;
  runB.type = 'button';

  const grid = html('div', 'sh-layout', '', host);
  const geoFig = html('figure', '', '', grid);
  const geo = svg('svg', { viewBox: '0 0 330 330', class: 'sh-geo', role: 'img' }, html('div', 'sh-scroll', '', geoFig));
  const geoTitle = svg('title', {}, geo);
  const geoCap = html('figcaption', '', '', geoFig);
  const specFig = html('figure', '', '', grid);
  const spec = svg('svg', { viewBox: '0 0 520 330', class: 'sh-spec', role: 'img' }, html('div', 'sh-scroll', '', specFig));
  const specTitle = svg('title', {}, spec);
  const specCap = html('figcaption', '', '', specFig);
  const read = html('dl', 'sh-read', '', host);
  const live = html('p', 'visually-hidden', '', host);
  live.setAttribute('aria-live', 'polite');
  // label sizes and marker-label spacing follow the rendered size (>= 11px on a phone)
  let ready = false;
  const specFs = svgTextFloor(spec, 11.5, () => { if (ready && st.run) drawSpec(); });
  const floors = [specFs, svgTextFloor(geo)];

  // ---------- geometry (side view, to scale) ----------
  const G = { s: 9.4, z0: -18, x0: 12, y0: 165 }; // px per cm, leftmost z, its x, axis y
  const gx = (z: number) => G.x0 + (z - G.z0) * G.s;
  const gy = (r: number) => G.y0 - r * G.s;
  function drawGeo() {
    geo.replaceChildren(geoTitle);
    const { D, GAP, RS, WG, WT, RW } = GEOM;
    const zs = -D, zSlab1 = -GAP, zSlab0 = -GAP - st.x;
    svg('line', { x1: gx(G.z0), x2: gx(CRYSTAL.cyl.H + 1), y1: G.y0, y2: G.y0, class: 'sh-axis' }, geo);
    // wall
    svg('rect', { x: gx(zs - WG - WT), y: gy(RW), width: WT * G.s, height: 2 * RW * G.s, class: st.wall ? 'sh-pb' : 'sh-pb off' }, geo);
    svg('text', { x: gx(zs - WG - WT / 2), y: gy(RW) - 5, 'text-anchor': 'middle', class: 'sh-lab' }, geo).textContent = st.wall ? 'Pb wall' : 'wall off';
    // cones the photons are sampled into
    const cf = st.run?.cos ?? cosSlab(st.x);
    const tf = Math.sqrt(1 - cf * cf) / cf;
    const reachF = D - GAP - st.x; // forward cone edge passes the slab's upstream corner
    for (const sgn of [1, -1]) {
      svg('line', { x1: gx(zs), y1: gy(0), x2: gx(zs + reachF + 1.5), y2: gy(sgn * tf * (reachF + 1.5)), class: 'sh-cone' }, geo);
      if (st.wall) svg('line', { x1: gx(zs), y1: gy(0), x2: gx(zs - WG - 0.4), y2: gy(sgn * (RW / WG) * (WG + 0.4)), class: 'sh-cone' }, geo);
    }
    // slab
    if (st.x > 0) {
      svg('rect', { x: gx(zSlab0), y: gy(RS), width: st.x * G.s, height: 2 * RS * G.s, class: 'sh-pb' }, geo);
      svg('text', { x: gx((zSlab0 + zSlab1) / 2), y: gy(RS) - 5, 'text-anchor': 'middle', class: 'sh-lab' }, geo).textContent = `Pb ${st.x.toFixed(1)} cm`;
    } else {
      svg('line', { x1: gx(zSlab1), x2: gx(zSlab1), y1: gy(RS), y2: gy(-RS), class: 'sh-ghost' }, geo);
      svg('text', { x: gx(zSlab1), y: gy(RS) - 5, 'text-anchor': 'middle', class: 'sh-lab' }, geo).textContent = 'no lead';
    }
    // crystal
    const { R, H } = CRYSTAL.cyl;
    svg('rect', { x: gx(0), y: gy(R), width: H * G.s, height: 2 * R * G.s, class: 'sh-nai' }, geo);
    svg('text', { x: gx(H / 2), y: gy(-R) + 15, 'text-anchor': 'middle', class: 'sh-lab' }, geo).textContent = 'NaI';
    // source
    svg('circle', { cx: gx(zs), cy: gy(0), r: 4, class: 'sh-srcdot' }, geo);
    svg('text', { x: gx(zs), y: gy(0) + 18, 'text-anchor': 'middle', class: 'sh-lab' }, geo).textContent = st.src.name;
    // scale bar: 5 cm
    svg('line', { x1: gx(-4), x2: gx(1), y1: 318, y2: 318, class: 'sh-axis' }, geo);
    svg('text', { x: gx(-1.5), y: 312, 'text-anchor': 'middle', class: 'sh-lab' }, geo).textContent = '5 cm';
    geoTitle.textContent = `Side view to scale: ${st.src.name} point source ${D} cm from the NaI crystal face; ` +
      (st.x > 0 ? `Pb slab ${st.x.toFixed(1)} cm thick, radius ${RS} cm, ${GAP} cm in front of the crystal; ` : 'no slab; ') +
      (st.wall ? `Pb wall ${WT} cm thick, radius ${RW} cm, ${WG} cm behind the source.` : 'no wall.');
    geoCap.textContent = `To scale. Dashed lines: the cones photons are sampled into. Any other direction reaches no lead and no crystal, so each cone is weighted by its share of 4π.`;
  }

  // ---------- run ----------
  function restart() {
    const setup: Setup = { x: st.x, wall: st.wall };
    const cos = cosSlab(st.x);
    st.run = {
      setup, lines: lines(), cos, rng: new Rng(9000 + st.seed++),
      fwd: { h: new Hist(NB, EMAX), n: 0, decays: 0 },
      back: { h: new Hist(NB, EMAX), n: 0, decays: 0 },
      pred: st.x > 0 ? { h: new Hist(NB, EMAX), h2: new Hist(NB, EMAX), x: st.x } : null, predN: 0,
      done: false,
    };
    render();
    if (!st.raf) st.raf = requestAnimationFrame(frame);
  }
  function addInto(acc: Acc, s: { h: Hist; n: number; decays: number }) {
    const a = acc.h.counts, b = s.h.counts;
    for (let i = 0; i < a.length; i++) a[i] += b[i];
    acc.n += s.n;
    acc.decays += s.decays;
  }
  function step(r: Run) {
    const t0 = performance.now();
    while (performance.now() - t0 < FRAME_MS) {
      if (r.fwd.n < N_FWD) addInto(r.fwd, runStratum(r.lines, r.setup, true, CHUNK, r.rng, undefined, r.cos));
      else if (r.pred && r.predN < N_FWD) {
        runStratum(r.lines, { x: 0, wall: false }, true, CHUNK, r.rng, r.pred, r.cos);
        r.predN += CHUNK;
      } else if (r.setup.wall && r.back.n < N_BACK) addInto(r.back, runStratum(r.lines, r.setup, false, CHUNK, r.rng));
      else { r.done = true; break; }
    }
  }
  function frame() {
    const r = st.run;
    if (!r || r.done) { st.raf = 0; return; }
    step(r);
    render();
    st.raf = r.done ? 0 : requestAnimationFrame(frame);
  }

  // ---------- results from the run ----------
  function results() {
    const r = st.run!;
    const m = main();
    const mu = PB.muTotal(m.E);
    const out = {
      E: m.E, mu, hvl: Math.LN2 / mu, T: Math.exp(-mu * st.x),
      peak: r.fwd.n ? netArea(r.fwd.h.counts, KEV_PER_CH, m.E, CRYSTAL.fwhm) : null,
      pred: r.pred && r.predN >= N_FWD ? weightedArea(r.pred.h, r.pred.h2, m.E) : null,
      B: NaN, sB: NaN,
      k: r.fwd.n >= N_FWD ? netArea(r.fwd.h.counts, KEV_PER_CH, K_MEAN, CRYSTAL.fwhm) : null,
      bump: NaN,
    };
    if (out.pred && r.pred) {
      const c100 = Math.floor(100 / KEV_PER_CH);
      let tot = 0, totp = 0, varp = 0;
      for (let i = c100; i < NB; i++) { tot += r.fwd.h.counts[i]; totp += r.pred.h.counts[i]; varp += r.pred.h2.counts[i]; }
      out.B = tot / totp;
      out.sB = out.B * Math.sqrt(1 / tot + varp / (totp * totp));
    }
    if (r.setup.wall && r.back.n >= N_BACK) out.bump = bumpPeak(r.back.h, 120, 350);
    return out;
  }

  // ---------- spectrum ----------
  const P = { l: 56, r: 508, t: 26, b: 286 };
  const sx = (e: number) => P.l + (e / EMAX) * (P.r - P.l);
  function drawSpec() {
    spec.replaceChildren(specTitle);
    const r = st.run!;
    // counts per channel per 10⁶ decays: each cone's histogram divided by the decays it stands for
    const per = 1e6;
    const comb = new Float64Array(NB);
    for (let i = 0; i < NB; i++) {
      comb[i] = (r.fwd.decays ? (r.fwd.h.counts[i] / r.fwd.decays) * per : 0) + (r.back.decays ? (r.back.h.counts[i] / r.back.decays) * per : 0);
    }
    const pred = r.pred && r.predN > 0
      ? Float64Array.from(r.pred.h.counts, (c) => (c / ((r.predN / r.fwd.n) * r.fwd.decays || 1)) * per)
      : null;
    let mx = 0, mn = Infinity;
    for (const v of comb) { if (v > mx) mx = v; if (v > 0 && v < mn) mn = v; }
    const top = Math.max(1, 10 ** Math.ceil(Math.log10(mx || 1)));
    const bot = Math.min(top / 10, 10 ** Math.floor(Math.log10(Number.isFinite(mn) ? mn : top / 1e3)), top / 1e3);
    const L0 = Math.log10(Math.max(bot, top / 1e5)), L1 = Math.log10(top);
    const sy = (v: number) => (v <= 0 ? P.b : P.b - ((Math.max(L0, Math.log10(v)) - L0) / (L1 - L0)) * (P.b - P.t));

    // grid and axes; margins grow with the label size (svgTextFloor) so ticks and titles keep clear
    const fs = specFs.fs();
    P.l = Math.max(56, 5 * fs + 12); // two-line y title + 10⁻ⁿ ticks
    P.b = Math.min(286, 330 - 2.75 * fs - 2);
    P.t = Math.max(26, 1.3 * fs + 6); // room for the backscatter label above the plot
    for (let L = Math.ceil(L0); L <= L1; L++) {
      svg('line', { x1: P.l, x2: P.r, y1: sy(10 ** L), y2: sy(10 ** L), class: 'sh-grid' }, spec);
      svg('text', { x: P.l - 5, y: sy(10 ** L) + 0.35 * fs, 'text-anchor': 'end', class: 'sh-tick' }, spec).textContent = pow10(L);
    }
    for (let e = 0; e <= EMAX; e += 250) {
      svg('line', { x1: sx(e), x2: sx(e), y1: P.t, y2: P.b, class: 'sh-grid' }, spec);
      if (e % 500 && sx(250) - sx(0) < 3.4 * fs) continue; // tight: label every 500 keV only
      svg('text', { x: sx(e), y: P.b + 1.1 * fs + 2, 'text-anchor': e === 0 ? 'start' : e === EMAX ? 'end' : 'middle', class: 'sh-tick' }, spec).textContent = String(e);
    }
    svg('line', { x1: P.l, x2: P.r, y1: P.b, y2: P.b, class: 'sh-axis' }, spec);
    svg('line', { x1: P.l, x2: P.l, y1: P.t, y2: P.b, class: 'sh-axis' }, spec);
    svg('text', { x: (P.l + P.r) / 2, y: P.b + 2.45 * fs + 2, 'text-anchor': 'middle', class: 'sh-tick' }, spec).textContent = 'deposited energy (keV)';
    const yx = 1.05 * fs + 1, ym = (P.t + P.b) / 2;
    const yt = svg('text', { x: yx, y: ym, 'text-anchor': 'middle', class: 'sh-tick', transform: `rotate(-90 ${yx} ${ym})` }, spec);
    svg('tspan', { x: yx, dy: 0 }, yt).textContent = `counts per ${KEV_PER_CH} keV`;
    svg('tspan', { x: yx, dy: 1.15 * fs }, yt).textContent = 'per 10⁶ decays';

    // markers, all computed
    const marks: { e: number; lab: string; cls: string }[] = [];
    for (const g of gammas()) {
      marks.push({ e: g.E, lab: `${kev(g.E)}`, cls: 'peak' });
      marks.push({ e: g.E - scatterAt(g.E, 180), lab: 'edge', cls: 'edge' });
    }
    marks.push({ e: K_MEAN, lab: 'Pb K', cls: 'k' });
    const bandLo = Math.min(...gammas().map((g) => scatterAt(g.E, 180)));
    const bandHi = Math.max(...gammas().map((g) => scatterAt(g.E, 120)));
    svg('rect', { x: sx(bandLo), y: P.t, width: sx(bandHi) - sx(bandLo), height: P.b - P.t, class: 'sh-band' }, spec);
    svg('text', { x: (sx(bandLo) + sx(bandHi)) / 2, y: P.t - 6, 'text-anchor': 'middle', class: 'sh-mlab band' }, spec).textContent = 'backscatter';
    // each label takes the highest row where it clears every label already in that row
    const rowEnds: number[] = [];
    marks.sort((a, b) => a.e - b.e);
    for (const m of marks) {
      const x = sx(m.e);
      svg('line', { x1: x, x2: x, y1: P.t, y2: P.b, class: `sh-mark ${m.cls}` }, spec);
      const t = svg('text', { x: x + 3, y: 0, class: `sh-mlab ${m.cls}` }, spec);
      t.textContent = m.lab;
      const w = t.getBBox().width;
      let row = rowEnds.findIndex((end) => x + 3 > end + 0.4 * fs);
      if (row < 0) row = rowEnds.push(0) - 1;
      rowEnds[row] = x + 3 + w;
      t.setAttribute('y', (P.t + fs + row * 1.4 * fs).toFixed(1));
    }

    // spectra
    const path = (arr: Float64Array) => {
      let d = '';
      for (let i = 0; i < NB; i++) {
        const v = arr[i];
        d += `${d ? 'L' : 'M'}${sx(i * KEV_PER_CH).toFixed(1)},${sy(v).toFixed(1)}H${sx((i + 1) * KEV_PER_CH).toFixed(1)}`;
      }
      return d;
    };
    if (pred) svg('path', { d: path(pred), class: 'sh-pred' }, spec);
    svg('path', { d: path(comb), class: 'sh-sim' }, spec);

    const res = results();
    specTitle.textContent = `Simulated NaI pulse-height spectrum, log scale, ${st.src.name}, ${st.x.toFixed(1)} cm Pb, wall ${st.wall ? 'on' : 'off'}. ` +
      (res.peak ? `Photopeak net area ${res.peak.net.toFixed(0)} counts. ` : '') +
      (res.pred ? `Narrow-beam prediction ${res.pred.net.toFixed(0)}. ` : '') +
      (Number.isFinite(res.bump) && res.bump >= 120 + 3 * KEV_PER_CH ? `Backscatter bump at ${res.bump.toFixed(0)} keV.` : '');
    specCap.innerHTML =
      `<span class="k sim">━</span> simulated, this setup` +
      (pred ? ` &nbsp; <span class="k pred">┅</span> narrow-beam prediction: the same photons with no lead, each weighted by exp(−μx/cosθ) for crossing the slab untouched` : '') +
      `. Markers: photopeaks, Compton edges E − E′(180°), the backscatter band E′(180°)–E′(120°), Pb K x-rays (intensity-weighted mean ${K_MEAN.toFixed(1)} keV).`;
  }

  // ---------- readout ----------
  function drawRead() {
    const r = st.run!;
    const res = results();
    const rows: [string, string, boolean?][] = [];
    const E = kev(res.E);
    rows.push([`Pb μ at ${E} keV (NIST)`, `${res.mu.toFixed(3)} /cm`]);
    rows.push(['half-value layer ln2/μ', `${res.hvl.toFixed(3)} cm`]);
    rows.push([`narrow-beam transmission e^(−μx)`, st.x > 0 ? res.T.toPrecision(3) : '1']);
    rows.push([`${E} keV photopeak, ${st.x > 0 ? 'with lead' : 'no slab'}`, res.peak ? `${res.peak.net.toFixed(0)} ± ${res.peak.sig.toFixed(0)}` : '…']);
    if (st.x > 0) {
      const z = res.peak && res.pred ? (res.peak.net - res.pred.net) / Math.hypot(res.peak.sig, res.pred.sig) : NaN;
      rows.push([`narrow-beam prediction`, res.pred ? `${res.pred.net.toFixed(0)} ± ${res.pred.sig.toFixed(0)} (${z >= 0 ? '+' : ''}${fx(z, 1)}σ)` : '…']);
      rows.push(['buildup B (all counts > 100 keV)', res.pred ? `${res.B.toFixed(3)} ± ${res.sB.toFixed(3)}` : '…']);
    }
    const kz = res.k ? res.k.net / res.k.sig : NaN;
    rows.push([`slab Pb K x-ray at ${K_MEAN.toFixed(1)} keV`, res.k ? `${res.k.net.toFixed(0)} ± ${res.k.sig.toFixed(0)} (${fx(kz, 1)}σ)` : '…']);
    if (st.wall) {
      const g = main();
      const lo = scatterAt(g.E, 180), hi = scatterAt(g.E, 120);
      // bumpPeak searches 120–350 keV; a maximum on the window's lower edge means a falling continuum, no bump
      const edge = Number.isFinite(res.bump) && res.bump < 120 + 3 * KEV_PER_CH;
      const tBack = Math.exp(-PB.muTotal(lo) * st.x);
      rows.push([`backscatter bump (wall)`, !Number.isFinite(res.bump) ? '…'
        : edge ? `none: the slab passes ${sci(tBack)} of ${lo.toFixed(0)} keV photons on the way back`
        : `${res.bump.toFixed(0)} keV; E′ ${lo.toFixed(0)}–${hi.toFixed(0)} keV for 180°–120°`, true]);
    }
    rows.push(['photons tracked', `${(r.fwd.n + r.predN + r.back.n).toLocaleString('en')}${r.done ? '' : ' …'}`]);
    read.replaceChildren();
    for (const [dt, dd, wide] of rows) {
      const d = html('div', wide ? 'wide' : '', '', read);
      html('dt', '', dt, d);
      html('dd', '', dd, d);
    }
    if (r.done) {
      live.textContent = `${st.src.name}, ${st.x.toFixed(1)} cm Pb: photopeak ${res.peak ? res.peak.net.toFixed(0) : '–'}` +
        (res.pred ? `, narrow-beam prediction ${res.pred.net.toFixed(0)}, buildup ${res.B.toFixed(2)}` : '') +
        (res.k ? `, Pb K x-ray ${res.k.net.toFixed(0)} counts` : '') + '.';
    }
  }

  function drawCaption() {
    const g = main();
    const mu = PB.muTotal(g.E);
    cap.textContent =
      `Put lead between ${st.src.name} and a 3″×3″ NaI crystal. At ${kev(g.E)} keV, half the photons that meet Pb head-on ` +
      `get through ${(Math.LN2 / mu).toFixed(2)} cm untouched. The photopeak follows that. The rest of the spectrum does not: photons scattered ` +
      `in the lead still arrive, the lead glows with its own K x-rays, and a wall behind the source sends photons back at 120°–180°.`;
    srcBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(SOURCES[i] === st.src)));
    xOut.textContent = st.x.toFixed(1);
    wIn.checked = st.wall;
    runB.disabled = !!st.run && !st.run.done;
    runB.textContent = st.run && !st.run.done ? 'Simulating…' : 'Run again';
  }

  function render() {
    drawCaption();
    drawGeo();
    drawSpec();
    drawRead();
  }

  xIn.addEventListener('input', () => { st.x = Number(xIn.value); restart(); });
  wIn.addEventListener('change', () => { st.wall = wIn.checked; restart(); });
  runB.addEventListener('click', restart);

  restart();
  ready = true;
  return () => { floors.forEach((f) => f.stop()); if (st.raf) cancelAnimationFrame(st.raf); st.raf = 0; st.run = null; };
};
