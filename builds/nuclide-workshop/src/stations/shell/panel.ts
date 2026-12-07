import type { MountStation } from '../types';
import type { Nuclide } from '../../physics/nuclides';
import { label } from '../../physics/nuclides';
import { fitSemf, residualPeaks } from '../../physics/semf';
import {
  bohrMottelson, cleanJp, fill, gaps, predictJpi, spectrum,
  type Filling, type Level, type WellParams,
} from './solver';
import './shell.css';

const NS = 'http://www.w3.org/2000/svg';
const N_GAPS = 6;

interface Side { w: WellParams; levels: Level[]; f: Filling; count: number; big: Map<number, number>; bigBelow: number[] }

function side(nu: Nuclide, kind: 'n' | 'p', so: boolean, coulomb: boolean): Side {
  const w = bohrMottelson(nu.z, nu.n, kind, so, coulomb);
  const levels = spectrum(w, 'numerov');
  const count = kind === 'n' ? nu.n : nu.z;
  const g = [...gaps(levels)].sort((a, b) => b.size - a.size).slice(0, N_GAPS);
  return {
    w, levels, f: fill(levels, count), count,
    big: new Map(g.map((x) => [x.index, x.below])),
    bigBelow: g.map((x) => x.below).sort((a, b) => a - b),
  };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const fmt = (x: number, d = 2) => x.toFixed(d).replace('-', '−');
const pretty = (lab: string) => lab.replace(/(\d+)\/2$/, '<tspan class="j">$1/2</tspan>');

function ladderSvg(sides: { title: string; s: Side; cls: string }[]): string {
  const W = 920;
  const H = 600;
  const top = 34;
  const bot = H - 26;
  const all = sides.flatMap((x) => x.s.levels.map((l) => l.E));
  const eMin = Math.floor(Math.min(...all, -1) / 5) * 5 - 2;
  const y = (E: number) => top + ((0 - E) / (0 - eMin)) * (bot - top);
  const parts: string[] = [];
  // energy axis
  parts.push(`<line class="ax" x1="52" y1="${top}" x2="52" y2="${bot}"/>`);
  for (let E = 0; E >= eMin; E -= 10) {
    parts.push(`<line class="tick" x1="48" x2="${W - 10}" y1="${y(E)}" y2="${y(E)}"/>`);
    parts.push(`<text class="tl" x="44" y="${y(E) + 4}" text-anchor="end">${fmt(E, 0)}</text>`);
  }
  parts.push(`<text class="tl" x="14" y="${(top + bot) / 2}" transform="rotate(-90 14 ${(top + bot) / 2})" text-anchor="middle">E (MeV)</text>`);
  sides.forEach(({ title, s, cls }, k) => {
    const x0 = 80 + k * 430;
    const bw = 110;
    const lx = x0 + bw + 26; // label column
    parts.push(`<text class="st" x="${x0}" y="20">${esc(title)}</text>`);
    // shaded gaps
    s.levels.forEach((lv, i) => {
      if (!s.big.has(i) || i + 1 >= s.levels.length) return;
      const y1 = y(s.levels[i + 1].E);
      const y0 = y(lv.E);
      const below = s.big.get(i);
      parts.push(`<rect class="gap" x="${x0}" y="${y1}" width="${bw}" height="${Math.max(1, y0 - y1)}"/>`);
      parts.push(`<text class="gapn" x="${x0 - 6}" y="${(y0 + y1) / 2 + 4}" text-anchor="end">${below}</text>`);
    });
    // label positions without collisions (min 12 px apart, top-down)
    const order = s.levels.map((lv, i) => ({ i, want: y(lv.E) })).sort((a, b) => a.want - b.want);
    const pos = new Array<number>(s.levels.length);
    let prev = -Infinity;
    for (const o of order) { pos[o.i] = Math.max(o.want, prev + 12); prev = pos[o.i]; }
    const over = prev - (bot + 8);
    if (over > 0) {
      let next = Infinity;
      for (let q = order.length - 1; q >= 0; q--) {
        const i = order[q].i;
        pos[i] = Math.min(pos[i] - over, next - 12);
        next = pos[i];
      }
    }
    s.levels.forEach((lv, i) => {
      const yy = y(lv.E);
      const occ = s.f.occ[i];
      const isLast = i === s.f.last;
      const state = occ === lv.deg ? 'full' : occ > 0 ? 'part' : 'empty';
      parts.push(`<g class="lv ${cls} ${state}${isLast ? ' last' : ''}" data-i="${i}">`);
      parts.push(`<title>${esc(lv.label)}: E = ${fmt(lv.E, 3)} MeV, 2j+1 = ${lv.deg}, occupied ${occ}</title>`);
      parts.push(`<line class="bar" x1="${x0}" x2="${x0 + bw}" y1="${yy}" y2="${yy}"/>`);
      parts.push(`<polyline class="lead" points="${x0 + bw},${yy} ${x0 + bw + 8},${yy} ${lx - 4},${pos[i]}"/>`);
      parts.push(`<text class="ll" x="${lx}" y="${pos[i] + 4}">${pretty(esc(lv.label))}</text>`);
      const dx0 = lx + 52;
      for (let d = 0; d < lv.deg; d++) {
        parts.push(`<circle class="${d < occ ? 'on' : 'off'}" cx="${dx0 + d * 8}" cy="${pos[i]}" r="3"/>`);
      }
      parts.push(`<text class="dg" x="${dx0 + lv.deg * 8 + 4}" y="${pos[i] + 4}">${occ}/${lv.deg}</text>`);
      parts.push('</g>');
    });
    if (s.f.last >= 0) {
      const yl = y(s.levels[s.f.last].E);
      parts.push(`<line class="fermi" x1="${x0 - 22}" x2="${x0 + bw}" y1="${yl}" y2="${yl}"/>`);
    }
  });
  const desc = sides.map(({ title, s }) => `${title}: ${s.levels.length} bound levels, largest gaps after ${s.bigBelow.join(', ')}`).join('. ');
  return `<svg xmlns="${NS}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(desc)}">${parts.join('')}</svg>`;
}

let ridges: { n: number[]; z: number[] } | null = null;
function hubRidges() {
  if (!ridges) {
    const fit = fitSemf();
    ridges = { n: residualPeaks(fit, 'n'), z: residualPeaks(fit, 'z') };
  }
  return ridges;
}

export const mount: MountStation = (host, nu) => {
  host.innerHTML = `
    <p class="sh-lead">Each nucleon moves in the average pull of all the others, a Woods–Saxon well. The station solves the radial Schrödinger equation for every (n, l, j), then fills <b>${esc(label(nu))}</b>'s ${nu.n} neutrons and ${nu.z} protons level by level, at most 2j+1 per level.</p>
    <div class="sh-controls">
      <label><input type="checkbox" class="sh-so" checked> Spin–orbit</label>
      <label><input type="checkbox" class="sh-coul" checked> Coulomb (protons)</label>
      <span class="sh-time" aria-live="polite"></span>
    </div>
    <div class="sh-wrap"><div class="sh-svg"></div></div>
    <div class="sh-read" aria-live="polite"></div>
    <p class="sh-cap"></p>`;
  const so = host.querySelector<HTMLInputElement>('.sh-so')!;
  const coul = host.querySelector<HTMLInputElement>('.sh-coul')!;
  const svgBox = host.querySelector<HTMLDivElement>('.sh-svg')!;
  const read = host.querySelector<HTMLDivElement>('.sh-read')!;
  const cap = host.querySelector<HTMLParagraphElement>('.sh-cap')!;
  const time = host.querySelector<HTMLSpanElement>('.sh-time')!;

  const render = () => {
    const t0 = performance.now();
    const sn = side(nu, 'n', so.checked, coul.checked);
    const sp = side(nu, 'p', so.checked, coul.checked);
    const ms = performance.now() - t0;
    time.textContent = `solved ${sn.levels.length + sp.levels.length} levels in ${ms.toFixed(0)} ms`;
    svgBox.innerHTML = ladderSvg([
      { title: `Neutrons (N = ${nu.n})`, s: sn, cls: 'nn' },
      { title: `Protons (Z = ${nu.z})`, s: sp, cls: 'pp' },
    ]);
    const row = (name: string, s: Side) => {
      const last = s.f.last >= 0 ? s.levels[s.f.last] : null;
      const wtxt = `V₀ = ${fmt(s.w.V0, 1)} MeV, R = ${fmt(s.w.R)} fm, a = ${fmt(s.w.a)} fm${s.w.so ? `, V_ls = ${fmt(s.w.Vls, 1)} MeV` : ''}${s.w.Zc ? `, Coulomb charge ${s.w.Zc}e` : ''}`;
      const lastTxt = last ? `${last.label} (${fmt(last.E)} MeV, ${s.f.occ[s.f.last]}/${last.deg}${s.f.occ[s.f.last] === last.deg ? ', full' : ''})` : '—';
      return `<tr><th>${name}</th><td>${wtxt}</td><td>${s.levels.length}</td><td>${lastTxt}${s.f.unbound ? ` <span class="warn">${s.f.unbound} unbound</span>` : ''}</td><td>${s.bigBelow.join(', ')}</td></tr>`;
    };
    const pred = predictJpi(nu.z, nu.n, sn.levels, sp.levels);
    const data = nu.jp ? cleanJp(nu.jp) : '';
    const verdict = pred.jp && data ? (pred.jp === data ? '<span class="ok">match</span>' : '<span class="warn">differs</span>') : '';
    read.innerHTML = `
      <table><thead><tr><th></th><th>Well</th><th>Bound levels</th><th>Last filled</th><th>${N_GAPS} largest gaps after</th></tr></thead>
      <tbody>${row('n', sn)}${row('p', sp)}</tbody></table>
      <p class="sh-jp">Predicted ground state: <b>${pred.jp ?? '—'}</b> (${esc(pred.why)}${pred.jp && !so.checked && pred.jp.startsWith('?') ? '; turn spin–orbit on to get j' : ''}). Dataset: <b>${esc(nu.jp || '—')}</b> ${verdict}</p>`;
    const r = hubRidges();
    cap.innerHTML = so.checked
      ? `With spin–orbit the big gaps sit after ${sn.bigBelow.join(', ')} neutrons. The hub's “Shell residual” view (data − SEMF) has ridges at N = ${r.n.join(', ')} and Z = ${r.z.join(', ')}: closed shells are extra bound.`
      : `Without spin–orbit the well only groups levels into n l shells, and the big gaps fall after ${sn.bigBelow.join(', ')} neutrons, not where the hub's residual ridges are (N = ${r.n.join(', ')}). Turn spin–orbit on.`;
  };
  render();
  so.addEventListener('change', render);
  coul.addEventListener('change', render);
  return () => {
    so.removeEventListener('change', render);
    coul.removeEventListener('change', render);
  };
};
