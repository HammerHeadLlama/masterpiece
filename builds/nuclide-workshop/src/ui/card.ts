import { get, label, massPerNucleon, qAlpha, qBetaMinus, type Nuclide } from '../physics/nuclides';
import { daughterOf } from '../physics/chains';
import { measuredB, semfB } from '../physics/semf';
import { CAT_COLOURS, CAT_LABELS, EXTREMES, SEMF } from './axes';
export { EXTREMES };
import { ELEMENTS, NAMES, renderPeriodic, renderStrip, isotopes } from './periodic';
import { renderLevels, schemeKeyFor } from './levels';
import { SPECTRO_SOURCES } from './spectro-sources';
import { openStation, stationsFor } from '../stations/registry';

export interface CardActions {
  pick(nu: Nuclide): void;
  chain(nu: Nuclide): void;
  spectrometer(key: string): void;
}


const MODE_NAMES: Record<string, string> = {
  A: 'α', 'B-': 'β−', 'B+': 'β+', EC: 'EC', 'EC+B+': 'EC + β+', IT: 'IT', SF: 'SF', P: 'p', N: 'n', '2P': '2p', '2N': '2n',
  'B-N': 'β−n', '2B-': '2β−', '2EC': '2EC', '2B+': '2β+', 'B+P': 'β+p', ECP: 'ECp', ECSF: 'EC SF', 'B-2N': 'β−2n', '14C': '¹⁴C',
};
const modeName = (m: string) => MODE_NAMES[m] ?? m;

function f(v: number | null, digits: number, unit = ''): string {
  return v === null || !Number.isFinite(v) ? '—' : `${v.toFixed(digits)}${unit ? ' ' + unit : ''}`;
}

export function renderCard(host: HTMLElement, nu: Nuclide, act: CardActions): void {
  host.innerHTML = '';
  const h = (tag: string, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };

  const head = h('div', 'card-head');
  const big = h('div', 'nuc');
  big.innerHTML = `<sup>${nu.a}</sup>${nu.sym}`;
  big.style.setProperty('--c', nu.cat === 'stable' ? 'var(--fg)' : CAT_COLOURS[nu.cat]);
  const sub = h('div', 'nuc-sub');
  sub.innerHTML = `<b>${NAMES[nu.z] ?? nu.sym}-${nu.a}</b><br>Z = ${nu.z} · N = ${nu.n} · A = ${nu.a}<br>` +
    `<span class="pill" style="--c:${nu.cat === 'stable' ? 'var(--fg)' : CAT_COLOURS[nu.cat]}">${CAT_LABELS[nu.cat]}</span>` +
    (nu.sys ? ' <span class="pill hollow">mass from systematics</span>' : '');
  head.append(big, sub);
  host.append(head);

  // key numbers
  const dl = h('dl', 'nums');
  const mpn = massPerNucleon(nu);
  const Bm = measuredB(nu);
  const Bs = nu.a >= 2 ? semfB(SEMF, nu.z, nu.n) : null;
  const rows: [string, string][] = [
    ['Half-life', nu.hl === -1 ? 'stable' : nu.hlText || 'unknown'],
    ['Spin, parity Jπ', nu.jp || '—'],
    ['Decay', nu.modes.length ? nu.modes.map(([m, p]) => `${modeName(m)}${p === null ? '' : ` ${p}%`}`).join(', ') : nu.hl === -1 ? '—' : 'unknown'],
    ...(nu.abund !== null ? [['Natural abundance', `${nu.abund}%`] as [string, string]] : []),
    ['B/A', f(nu.ba === null ? null : nu.ba / 1000, 4, 'MeV')],
    ['Mass excess Δ', f(nu.me === null ? null : nu.me / 1000, 4, 'MeV')],
    ['Mass per nucleon', f(mpn === null ? null : mpn / 1e6, 7, 'u')],
    ['Sₙ / Sₚ', `${f(nu.sn === null ? null : nu.sn / 1000, 3)} / ${f(nu.sp === null ? null : nu.sp / 1000, 3)} MeV`],
    ['Qα (from Δ)', f(qAlpha(nu.z, nu.n) === null ? null : qAlpha(nu.z, nu.n)! / 1000, 3, 'MeV')],
    ['Qβ− (from Δ)', f(qBetaMinus(nu.z, nu.n) === null ? null : qBetaMinus(nu.z, nu.n)! / 1000, 3, 'MeV')],
    ['B: data / SEMF', `${f(Bm, 1)} / ${f(Bs, 1)} MeV`],
  ];
  for (const [k, v] of rows) { dl.append(h('dt', '', k), h('dd', '', v)); }
  host.append(dl);

  if (nu === EXTREMES.minMpn || nu === EXTREMES.maxBA) {
    const o = EXTREMES.minMpn, b = EXTREMES.maxBA;
    const p = h('p', 'callout');
    p.textContent = `${label(b)} has the largest B/A (${(b.ba! / 1000).toFixed(4)} MeV), but ${label(o)} has the lowest mass per nucleon ` +
      `(${(massPerNucleon(o)! / 1e6).toFixed(6)} u). Mass per nucleon also counts the n/p mix: a neutron outweighs a proton plus electron, ` +
      `so ${label(o)}, with ${o.n - o.z} extra neutrons against ${b.n - b.z} for ${label(b)}, sits lower. That is the iron lake.`;
    host.append(p);
  }

  // decay neighbourhood
  host.append(h('h2', 'sec', 'Decay arrows'));
  host.append(neighbourhood(nu, act));

  // actions
  const bar = h('div', 'actions');
  const chainBtn = h('button', 'btn', 'Follow chain') as HTMLButtonElement;
  chainBtn.disabled = nu.cat === 'stable' || !nu.modes.length;
  chainBtn.addEventListener('click', () => act.chain(nu));
  bar.append(chainBtn);
  const key = schemeKeyFor(nu.z, nu.n);
  if (key && (SPECTRO_SOURCES as readonly string[]).includes(key)) {
    const sb = h('button', 'btn primary', 'Open spectrometer') as HTMLButtonElement;
    sb.addEventListener('click', () => act.spectrometer(key));
    bar.append(sb);
  }
  for (const st of stationsFor(nu)) {
    const b = h('button', 'btn', st.button) as HTMLButtonElement;
    b.dataset.station = st.id;
    b.addEventListener('click', () => void openStation(st.id, nu));
    bar.append(b);
  }
  host.append(bar);

  if (key) {
    host.append(h('h2', 'sec', 'Level scheme'));
    const lv = h('div', 'lvwrap');
    renderLevels(lv, key);
    host.append(lv);
  }

  // periodic table + isotope strip
  if (nu.z === 0) return; // the free neutron has no place on the periodic table
  host.append(h('h2', 'sec', `${NAMES[nu.z]} in the periodic table`));
  const pt = h('div');
  renderPeriodic(pt, nu.z, (z) => {
    const iso = isotopes(z);
    const st = iso.filter((x) => x.cat === 'stable').sort((a, b) => (b.abund ?? 0) - (a.abund ?? 0))[0];
    const best = st ?? [...iso].sort((a, b) => (b.hl ?? 0) - (a.hl ?? 0))[0];
    if (best) act.pick(best);
  });
  host.append(pt);
  host.append(h('h2', 'sec', `Isotopes of ${ELEMENTS[nu.z]} (${isotopes(nu.z).length})`));
  const strip = h('div');
  host.append(strip);
  renderStrip(strip, nu, act.pick);
}

/** 5×5 N–Z patch around the nuclide with arrows for each listed decay mode. */
function neighbourhood(nu: Nuclide, act: CardActions): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const cell = 46, R = 2, size = (2 * R + 1) * cell;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${size + 30} ${size + 24}`);
  svg.setAttribute('class', 'hood');
  svg.setAttribute('role', 'group');
  svg.setAttribute('aria-label', `Neighbours of ${label(nu)} on the chart, two cells each way in Z and N`);
  const svgTitle = document.createElementNS(NS, 'title');
  svgTitle.textContent = `Neighbours of ${label(nu)}`;
  svg.append(svgTitle);
  const X = (n: number) => 26 + (n - nu.n + R) * cell;
  const Y = (z: number) => (R - (z - nu.z)) * cell;
  for (let dz = -R; dz <= R; dz++) {
    for (let dn = -R; dn <= R; dn++) {
      const o = get(nu.z + dz, nu.n + dn);
      const g = document.createElementNS(NS, 'g');
      const r = document.createElementNS(NS, 'rect');
      r.setAttribute('x', String(X(nu.n + dn) + 2)); r.setAttribute('y', String(Y(nu.z + dz) + 2));
      r.setAttribute('width', String(cell - 4)); r.setAttribute('height', String(cell - 4)); r.setAttribute('rx', '4');
      r.setAttribute('class', o ? (o === nu ? 'cell on' : 'cell') : 'cell empty');
      if (o) r.style.setProperty('--c', o.cat === 'stable' ? 'var(--fg)' : CAT_COLOURS[o.cat]);
      g.append(r);
      if (o) {
        const t = document.createElementNS(NS, 'text');
        t.setAttribute('x', String(X(o.n) + cell / 2)); t.setAttribute('y', String(Y(o.z) + cell / 2 + 4));
        t.setAttribute('class', 'ct');
        t.textContent = `${o.sym}${o.a}`;
        g.append(t);
        g.style.cursor = 'pointer';
        g.addEventListener('click', () => act.pick(o));
        g.setAttribute('tabindex', '0');
        g.setAttribute('role', 'button');
        g.setAttribute('aria-label', o === nu ? `${label(o)} (selected)` : `Select ${label(o)}`);
        g.addEventListener('keydown', (e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          act.pick(o);
          // the card re-renders on pick: keep keyboard focus on the newly selected centre cell
          document.querySelector<SVGGElement>('.hood g[aria-label$="(selected)"]')?.focus();
        });
        const tt = document.createElementNS(NS, 'title'); tt.textContent = `${label(o)}  ${o.hlText}`; g.append(tt);
      }
      svg.append(g);
    }
  }
  const mk = document.createElementNS(NS, 'defs');
  mk.innerHTML = '<marker id="hah" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0,0 L10,5 L0,10 z" class="ahp"/></marker>';
  svg.append(mk);
  for (const [m] of nu.modes) {
    const d = daughterOf(nu.z, nu.n, m);
    if (!d || (d[0] === nu.z && d[1] === nu.n)) continue;
    if (Math.abs(d[0] - nu.z) > R || Math.abs(d[1] - nu.n) > R) continue;
    const x0 = X(nu.n) + cell / 2, y0 = Y(nu.z) + cell / 2, x1 = X(d[1]) + cell / 2, y1 = Y(d[0]) + cell / 2;
    const L = Math.hypot(x1 - x0, y1 - y0), ux = (x1 - x0) / L, uy = (y1 - y0) / L;
    const line = document.createElementNS(NS, 'line');
    line.setAttribute('x1', String(x0 + ux * 14)); line.setAttribute('y1', String(y0 + uy * 14));
    line.setAttribute('x2', String(x1 - ux * 16)); line.setAttribute('y2', String(y1 - uy * 16));
    line.setAttribute('class', 'harrow'); line.setAttribute('marker-end', 'url(#hah)');
    svg.append(line);
    const t = document.createElementNS(NS, 'text');
    t.setAttribute('x', String((x0 + x1) / 2 + uy * 9)); t.setAttribute('y', String((y0 + y1) / 2 - ux * 9 + 4));
    t.setAttribute('class', 'hlabel'); t.textContent = modeName(m);
    svg.append(t);
  }
  const ax = document.createElementNS(NS, 'text');
  ax.setAttribute('x', String(26 + size / 2)); ax.setAttribute('y', String(size + 18)); ax.setAttribute('class', 'ct muted');
  ax.textContent = 'N →'; svg.append(ax);
  const az = document.createElementNS(NS, 'text');
  az.setAttribute('x', '10'); az.setAttribute('y', String(size / 2)); az.setAttribute('class', 'ct muted');
  az.textContent = 'Z ↑'; svg.append(az);
  return svg;
}
