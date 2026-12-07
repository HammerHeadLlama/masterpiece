import { buildLevels, SCHEMES, SOURCE_KEYS, type SourceKey } from '../physics/source';
import { ELEMENTS } from './periodic';

export function schemeKeyFor(z: number, n: number): SourceKey | null {
  for (const k of SOURCE_KEYS) if (SCHEMES[k].z === z && SCHEMES[k].n === n) return k;
  return null;
}

const SVGNS = 'http://www.w3.org/2000/svg';
function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, text?: string): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  if (text !== undefined) e.textContent = text;
  return e;
}

/**
 * Level scheme (textbook Fig 6 style): parent at the top, daughter levels with Jπ,
 * β/α feeding in %, gamma transitions with energy and intensity per 100 decays.
 */
export function renderLevels(host: HTMLElement, key: SourceKey): void {
  host.innerHTML = '';
  const s = SCHEMES[key];
  const { levels, ground } = buildLevels(s);
  const gam = s.gammas.filter((g) => g.I >= 1).sort((a, b) => b.I - a.I).slice(0, 6);
  const near = (a: number, b: number) => Math.abs(a - b) < 1.5;
  const shown = levels.filter((L) => L.e < 1.5 || L.feed >= 0.5 || gam.some((g) => near(g.from, L.e) || near(g.to, L.e)));
  shown.sort((a, b) => a.e - b.e);

  const mode = s.alphas.length ? 'α' : s.betaMinus.length ? 'β−' : 'β+ / EC';
  const parentLeft = mode !== 'β+ / EC';
  const W = 420, top = 34, bottom = 18;
  const ys = new Map<number, number>();
  const H = Math.max(200, 60 + shown.length * 26);
  const eMax = Math.max(...shown.map((L) => L.e), 1);
  // energy-proportional, with a minimum gap
  let prev = Infinity;
  for (const L of shown) {
    let y = H - bottom - ((H - bottom - top - 40) * L.e) / eMax;
    if (y > prev - 18) y = prev - 18;
    ys.set(L.e, y);
    prev = y;
  }
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', class: 'levels', role: 'img' });
  svg.setAttribute('aria-label', `Level scheme: ${s.sym}-${s.z + s.n} decays by ${mode} to ${ELEMENTS[s.daughter.z]}-${s.daughter.z + s.daughter.n}; ` +
    shown.map((L) => `${L.e < 1.5 ? 0 : L.e.toFixed(1)} keV${jpAt(s.levels, L.e) ? ' ' + jpAt(s.levels, L.e) : ''}`).join(', ') +
    (gam.length ? `; strongest gammas ${gam.map((g) => `${g.e.toFixed(1)} keV (${fmtPct(g.I)})`).join(', ')}` : ''));
  const dau = s.daughter;
  const dauName = `${ELEMENTS[dau.z]}-${dau.z + dau.n}`;
  const parName = `${s.sym}-${s.z + s.n}`;

  // parent level
  const px0 = parentLeft ? 8 : W - 120, px1 = px0 + 112, py = 16;
  svg.append(el('line', { x1: px0, y1: py, x2: px1, y2: py, class: 'lv parent' }));
  svg.append(el('text', { x: px0, y: py - 4, class: 'lt b' }, `${parName}  ${s.jp}`));
  svg.append(el('text', { x: px1, y: py - 4, class: 'lt r' }, s.hlText));

  const lx0 = 70, lx1 = W - 60;
  const yOf = (e: number) => { for (const [k, v] of ys) if (near(k, e)) return v; return null; };
  for (const L of shown) {
    const y = ys.get(L.e)!;
    svg.append(el('line', { x1: lx0, y1: y, x2: lx1, y2: y, class: 'lv' }));
    const jp = jpAt(s.levels, L.e);
    svg.append(el('text', { x: lx1 + 4, y: y + 4, class: 'lt' }, `${L.e < 1.5 ? 0 : L.e.toFixed(1)}`));
    if (jp) svg.append(el('text', { x: lx0 - 4, y: y + 4, class: 'lt r' }, jp));
    // feeding arrow from parent
    const feed = L.e < 1.5 ? ground : L.feed;
    if (feed >= 0.05) {
      const xs = parentLeft ? px1 - 30 : px0 + 30;
      const xe = parentLeft ? lx0 + 30 : lx1 - 30;
      svg.append(el('line', { x1: xs, y1: py, x2: xe, y2: y, class: 'feed', 'marker-end': 'url(#ah)' }));
      svg.append(el('text', { x: (parentLeft ? xe + 6 : xe - 6), y: y - 4, class: `lt feedt ${parentLeft ? '' : 'r'}` }, `${mode} ${fmtPct(feed)}`));
    }
  }
  // gamma arrows
  const gx0 = lx0 + 125, gx1 = lx1 - 30;
  gam.sort((a, b) => b.from - a.from || b.I - a.I);
  gam.forEach((g, k) => {
    const y0 = yOf(g.from), y1 = yOf(g.to);
    if (y0 === null || y1 === null) return;
    const x = gam.length === 1 ? (gx0 + gx1) / 2 : gx0 + ((gx1 - gx0) * k) / (gam.length - 1);
    const strong = g.I >= 10;
    svg.append(el('line', { x1: x, y1: y0, x2: x, y2: y1 - 3, class: strong ? 'gam strong' : 'gam', 'marker-end': 'url(#ah)' }));
    const ym = (y0 + y1) / 2;
    if (gam.length <= 3) {
      // room for horizontal labels beside the arrow
      svg.append(el('text', { x: x + 6, y: ym - 2, class: 'lt gt l' }, `γ ${g.e.toFixed(1)}`));
      svg.append(el('text', { x: x + 6, y: ym + 10, class: 'lt gt l' }, fmtPct(g.I)));
    } else {
      svg.append(el('text', { x: x - 4, y: ym, class: 'lt gt', transform: `rotate(-90 ${x - 4} ${ym})` }, `${g.e.toFixed(0)}`));
    }
  });
  svg.append(el('text', { x: (lx0 + lx1) / 2, y: H - 2, class: 'lt c b' }, dauName));
  const defs = el('defs', {});
  const m = el('marker', { id: 'ah', viewBox: '0 0 10 10', refX: 8, refY: 5, markerWidth: 8, markerHeight: 8, markerUnits: 'userSpaceOnUse', orient: 'auto-start-reverse' });
  m.append(el('path', { d: 'M0,0 L10,5 L0,10 z', class: 'ahp' }));
  defs.append(m);
  svg.prepend(defs);
  host.append(svg);
  const note = document.createElement('p');
  note.className = 'note';
  note.textContent = `Q = ${s.q.toFixed(1)} keV. Level energies in keV; percentages per 100 decays (ENSDF via IAEA LiveChart).${gam.length > 3 ? ' Gamma labels give energy in keV.' : ''}` +
    (gam.length < s.gammas.length ? ` ${s.gammas.length - gam.length} weaker lines not drawn.` : '');
  host.append(note);
}

/** Spin-parity of the adopted daughter level closest to e (within 1.5 keV), or ''. */
function jpAt(levels: { e: number; jp: string }[], e: number): string {
  let best: { e: number; jp: string } | null = null;
  for (const L of levels) if (Math.abs(L.e - e) < 1.5 && (!best || Math.abs(L.e - e) < Math.abs(best.e - e))) best = L;
  return best?.jp ?? '';
}

function fmtPct(p: number): string {
  if (p >= 10) return `${p.toFixed(1)}%`;
  if (p >= 0.1) return `${p.toFixed(2)}%`;
  return `${p.toPrecision(2)}%`;
}
