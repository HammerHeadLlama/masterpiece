import { NUCLIDES, get, label, type Nuclide } from './physics/nuclides';
import { chain, countModes, daughterOf, type ChainStep } from './physics/chains';
import {
  AXES, CAT_COLOURS, CAT_LABELS, COLOUR_RANGE, PRESETS, axisTitle, colours, ramp,
  type AxisKey, type ColourMode, type Preset,
} from './ui/axes';
import { Chart2D } from './ui/chart2d';
import { TEACHER_EVENT, THEME_EVENT } from './ui/teacher';
import { renderCard } from './ui/card';
import { ELEMENTS, isotopes } from './ui/periodic';
import type { View3D } from './ui/view3d-types';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// ---- state ----------------------------------------------------------------
const state = {
  x: 'n' as AxisKey,
  y: 'z' as AxisKey,
  h: 'mpn' as AxisKey,
  colour: 'cat' as ColourMode,
  dim: 2 as 2 | 3,
  preset: 'segre' as string | null,
  selected: null as Nuclide | null,
  chain: null as { steps: ChainStep[]; end: Nuclide; complete: boolean; shown: number } | null,
};

// ---- hooks filled by later modules (3D view, spectrometer) ---------------
let view3d: View3D | null = null;
let view3dLoading: Promise<View3D> | null = null;
let openSpectro: ((key: string) => void) | null = null;

// ---- theme ----------------------------------------------------------------
function isDark(): boolean {
  const t = document.documentElement.dataset.theme;
  if (t) return t === 'dark';
  return matchMedia('(prefers-color-scheme: dark)').matches;
}
$('theme').addEventListener('click', () => {
  const root = document.documentElement;
  root.classList.add('theme-switching');
  root.dataset.theme = isDark() ? 'light' : 'dark';
  refreshColours();
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('theme-switching')));
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', refreshColours);

// ---- chart ----------------------------------------------------------------
const tip = $('tip');
const chart = new Chart2D($<HTMLCanvasElement>('c2d'), {
  hover: (i, cx, cy) => showTip(i, cx, cy),
  pick: (i) => select(NUCLIDES[i]),
});

function fmtAxis(key: AxisKey, i: number): string {
  const ax = AXES[key];
  const v = ax.values[i];
  if (Number.isNaN(v)) return '—';
  if (ax.integer) return String(v);
  const d = key === 'mpn' ? 6 : key === 'noz' ? 3 : key === 'loghl' ? 2 : 3;
  return v.toFixed(d) + (ax.unit && ax.unit !== 'log s' ? ' ' + ax.unit : '');
}

function showTip(i: number | null, cx: number, cy: number, host: HTMLElement = tip) {
  if (i === null) { host.hidden = true; return; }
  const nu = NUCLIDES[i];
  const rows = [`<b>${label(nu)}</b> · ${CAT_LABELS[nu.cat]}`, `t½ ${nu.hlText || '?'}`];
  const keys = new Set<AxisKey>([state.x, state.y]);
  if (state.dim === 3) keys.add(state.h);
  for (const k of keys) if (k !== 'n' && k !== 'z') rows.push(`${AXES[k].label}: ${fmtAxis(k, i)}`);
  host.innerHTML = rows.join('<br>');
  host.hidden = false;
  const r = host.getBoundingClientRect();
  const x = Math.min(window.innerWidth - r.width - 8, cx + 14);
  const y = cy + 14 + r.height > window.innerHeight ? cy - r.height - 10 : cy + 14;
  host.style.left = `${x}px`;
  host.style.top = `${y}px`;
}

function stableColour(): string { return isDark() ? '#ececee' : '#111111'; }

function refreshColours() {
  const c = colours(state.colour, stableColour());
  chart.setColours(c);
  view3d?.setColours(c);
  renderLegend();
  if (state.selected) renderSelected();
  dispatchEvent(new Event(THEME_EVENT));
}

function renderLegend() {
  const host = $('legend');
  host.innerHTML = '';
  if (state.colour === 'cat') {
    const counts = new Map<string, number>();
    for (const nu of NUCLIDES) counts.set(nu.cat, (counts.get(nu.cat) ?? 0) + 1);
    for (const [cat, lab] of Object.entries(CAT_LABELS)) {
      const n = counts.get(cat);
      if (!n) continue;
      const row = document.createElement('div');
      row.className = 'row';
      const sw = document.createElement('i');
      sw.style.setProperty('--c', cat === 'stable' ? stableColour() : CAT_COLOURS[cat as keyof typeof CAT_COLOURS]);
      row.append(sw, `${lab} (${n})`);
      host.appendChild(row);
    }
    const sys = NUCLIDES.filter((nu) => nu.sys).length;
    if (sys) {
      const row = document.createElement('div');
      row.className = 'row';
      const sw = document.createElement('i');
      sw.className = 'hollow';
      row.append(sw, `mass from systematics (${sys})`);
      host.appendChild(row);
    }
  } else {
    const [lo, hi, text] = COLOUR_RANGE[state.colour];
    const stops = Array.from({ length: 9 }, (_, k) => `rgb(${ramp(k / 8).map(Math.round).join(',')})`);
    host.innerHTML = `<div>${text}</div><div class="bar" style="background:linear-gradient(90deg,${stops.join(',')})"></div><div class="ends"><span>${lo}</span><span>${hi}</span></div>`;
  }
}

// ---- controls -------------------------------------------------------------
const axKeys = Object.keys(AXES) as AxisKey[];
for (const id of ['ax-x', 'ax-y', 'ax-h']) {
  const sel = $<HTMLSelectElement>(id);
  for (const k of axKeys) sel.add(new Option(axisTitle(AXES[k]), k));
}
function syncControls() {
  $<HTMLSelectElement>('ax-x').value = state.x;
  $<HTMLSelectElement>('ax-y').value = state.y;
  $<HTMLSelectElement>('ax-h').value = state.h;
  $<HTMLSelectElement>('colour').value = state.colour;
  $('v2d').classList.toggle('on', state.dim === 2);
  $('v3d').classList.toggle('on', state.dim === 3);
  $('v2d').setAttribute('aria-pressed', String(state.dim === 2));
  $('v3d').setAttribute('aria-pressed', String(state.dim === 3));
  document.body.classList.toggle('is3d', state.dim === 3);
  for (const b of $('presets').querySelectorAll<HTMLButtonElement>('button')) { b.classList.toggle('on', b.dataset.key === state.preset); b.setAttribute('aria-pressed', String(b.dataset.key === state.preset)); }
  const p = PRESETS.find((q) => q.key === state.preset);
  const cap = $('caption');
  cap.hidden = !document.body.classList.contains('teacher');
  cap.textContent = p ? p.caption : customCaption();
  describeChart();
}
/** Screen-reader description of the 2D canvas: axes, colouring, how many nuclei are plotted, and the selection. */
function describeChart() {
  const ax = AXES[state.x], ay = AXES[state.y];
  let plotted = 0;
  for (let i = 0; i < NUCLIDES.length; i++) if (!Number.isNaN(ax.values[i]) && !Number.isNaN(ay.values[i])) plotted++;
  const colourText = $<HTMLSelectElement>('colour').selectedOptions[0]?.text ?? state.colour;
  const nu = state.selected;
  const sel = nu ? ` Selected: ${label(nu)}, ${CAT_LABELS[nu.cat]}, half-life ${nu.hlText || 'unknown'}.` : ' No nucleus selected.';
  $('c2d-desc').textContent = `${axisTitle(ay)} against ${axisTitle(ax)} for ${plotted} nuclei, coloured by ${colourText}.${sel}`;
}
/** Teacher caption for a hand-picked view, built from the axis titles: "Y against X, coloured by …". */
function customCaption(): string {
  const colourSel = $<HTMLSelectElement>('colour');
  const colourText = colourSel.selectedOptions[0]?.text ?? state.colour;
  let s = `Custom view: ${axisTitle(AXES[state.y])} against ${axisTitle(AXES[state.x])}`;
  if (state.dim === 3) s += `, bar height ${axisTitle(AXES[state.h])}`;
  return `${s}, coloured by ${colourText}.`;
}
function applyAxes() {
  chart.setAxes(state.x, state.y);
  view3d?.setAxes(state.x, state.y, state.h);
}
$('ax-x').addEventListener('change', (e) => { state.x = (e.target as HTMLSelectElement).value as AxisKey; state.preset = null; applyAxes(); syncControls(); });
$('ax-y').addEventListener('change', (e) => { state.y = (e.target as HTMLSelectElement).value as AxisKey; state.preset = null; applyAxes(); syncControls(); });
$('ax-h').addEventListener('change', (e) => { state.h = (e.target as HTMLSelectElement).value as AxisKey; state.preset = null; applyAxes(); syncControls(); });
$('colour').addEventListener('change', (e) => { state.colour = (e.target as HTMLSelectElement).value as ColourMode; state.preset = null; refreshColours(); syncControls(); });
$('reset-view').addEventListener('click', () => { chart.resetView(); view3d?.resetView(); });
$('v2d').addEventListener('click', () => setDim(2));
$('v3d').addEventListener('click', () => setDim(3));
$('teacher').addEventListener('change', (e) => {
  document.body.classList.toggle('teacher', (e.target as HTMLInputElement).checked);
  syncControls();
  dispatchEvent(new Event(TEACHER_EVENT));
});

async function ensure3D(): Promise<View3D> {
  if (view3d) return view3d;
  view3dLoading ??= import('./ui/chart3d').then((m) => {
    const v = m.createView3D($('c3d-host'), $('labels3d'), {
      hover: (i: number | null, cx: number, cy: number) => showTip(i, cx, cy),
      pick: (i: number) => select(NUCLIDES[i]),
    });
    view3d = v;
    v.setColours(colours(state.colour, stableColour()));
    v.setAxes(state.x, state.y, state.h);
    if (state.selected) v.setSelected(state.selected.i);
    if (state.chain) v.setChain(state.chain.steps, state.chain.shown);
    v.setPreview(previewSteps());
    return v;
  });
  return view3dLoading;
}

async function setDim(d: 2 | 3) {
  state.dim = d;
  syncControls();
  const c2 = $('c2d');
  if (d === 3) {
    let v: View3D;
    try { v = await ensure3D(); } catch (err) {
      view3dLoading = null;
      state.dim = 2;
      syncControls();
      const cap = $('caption');
      cap.hidden = false;
      cap.textContent = `3D view could not start (${err instanceof Error ? err.message : 'WebGL unavailable'}); showing 2D.`;
      return;
    }
    if (state.dim !== 3) return;
    c2.hidden = true;
    $('c3d-host').hidden = false;
    v.show(true);
  } else {
    // settle the bars back onto the flat map before swapping canvases
    if (view3d && !$('c3d-host').hidden) await view3d.flatten();
    if (state.dim !== 2) return;
    view3d?.show(false);
    $('c3d-host').hidden = true;
    c2.hidden = false;
    chart.draw();
  }
}

function applyPreset(p: Preset) {
  state.preset = p.key;
  state.x = p.x; state.y = p.y; state.h = p.h; state.colour = p.colour;
  applyAxes();
  refreshColours();
  syncControls();
  void setDim(p.dim);
}
for (const p of PRESETS) {
  const b = document.createElement('button');
  b.type = 'button';
  b.dataset.key = p.key;
  b.innerHTML = p.fig ? `${p.name}<small>${p.fig}</small>` : p.name;
  b.addEventListener('click', () => applyPreset(p));
  $('presets').appendChild(b);
}

// ---- find -----------------------------------------------------------------
const list = $('nuclist');
{
  const frag = document.createDocumentFragment();
  for (const nu of NUCLIDES) frag.appendChild(new Option(label(nu)));
  list.appendChild(frag);
}
/** Parse "Co-60", "co60", "60Co", "U 238" or a bare element ("Fe"). */
export function parseNuclide(q: string): Nuclide | null {
  const s = q.trim().replace(/\s+/g, '');
  if (!s) return null;
  let m = /^([A-Za-z]{1,3})-?(\d{1,3})$/.exec(s) ?? null;
  let sym: string | null = null, a: number | null = null;
  if (m) { sym = m[1]; a = +m[2]; }
  else if ((m = /^(\d{1,3})([A-Za-z]{1,3})$/.exec(s))) { sym = m[2]; a = +m[1]; }
  else if (/^[A-Za-z]{1,3}$/.test(s)) sym = s;
  if (!sym) return null;
  const z = ELEMENTS.findIndex((e) => e.toLowerCase() === sym!.toLowerCase());
  if (z < 0) return null;
  if (a !== null) return get(z, a - z) ?? null;
  return defaultIsotope(z);
}
export function defaultIsotope(z: number): Nuclide | null {
  const iso = isotopes(z);
  if (!iso.length) return null;
  const stable = iso.filter((nu) => nu.cat === 'stable');
  if (stable.length) return stable.reduce((b, nu) => ((nu.abund ?? 0) > (b.abund ?? 0) ? nu : b));
  return iso.reduce((b, nu) => ((nu.hl ?? 0) > (b.hl ?? 0) ? nu : b));
}
const find = $<HTMLInputElement>('find');
function tryFind() {
  const nu = parseNuclide(find.value);
  find.setCustomValidity(nu || !find.value ? '' : 'Not in the data');
  if (nu) select(nu);
}
find.addEventListener('change', tryFind);
find.addEventListener('keydown', (e) => { if (e.key === 'Enter') tryFind(); });

// ---- selection ------------------------------------------------------------
function select(nu: Nuclide, opts: { keepChain?: boolean } = {}) {
  state.selected = nu;
  if (!opts.keepChain) closeChain();
  updatePreview();
  chart.setSelected(nu.i);
  view3d?.setSelected(nu.i);
  renderSelected();
  describeChart();
  const h = `#${label(nu)}`;
  if (location.hash !== h) history.replaceState(null, '', h);
}
function renderSelected() {
  const nu = state.selected;
  if (!nu) return;
  renderCard($('card'), nu, {
    pick: (n) => select(n),
    chain: (n) => startChain(n),
    spectrometer: (key) => openSpectro?.(key),
  });
}

// ---- one-step decay preview ---------------------------------------------------
/** Arrows from the selected nuclide to each listed daughter in the data; none while a chain is active. */
function previewSteps(): ChainStep[] {
  const nu = state.selected;
  if (!nu || state.chain) return [];
  const out: ChainStep[] = [];
  for (const [mode] of nu.modes) {
    const d = daughterOf(nu.z, nu.n, mode);
    if (!d || (d[0] === nu.z && d[1] === nu.n)) continue;
    const to = get(d[0], d[1]);
    if (to && !out.some((s) => s.to === to)) out.push({ from: nu, mode, to });
  }
  return out;
}
function updatePreview() {
  const steps = previewSteps();
  chart.setPreview(steps);
  view3d?.setPreview(steps);
}

// ---- decay chain stepper ---------------------------------------------------
const MODE_SYM: Record<string, string> = { A: 'α', 'B-': 'β−', 'B+': 'β+', EC: 'EC', 'EC+B+': 'EC/β+', IT: 'IT', SF: 'SF', P: 'p', N: 'n' };
let playTimer = 0;
function startChain(nu: Nuclide) {
  const c = chain(nu);
  state.chain = { ...c, shown: 0 };
  updatePreview();
  $('chainbar').hidden = false;
  showChainStep(0);
  play(true);
}
function showChainStep(k: number) {
  const c = state.chain;
  if (!c) return;
  c.shown = Math.max(0, Math.min(c.steps.length, k));
  chart.setChain(c.steps, c.shown);
  view3d?.setChain(c.steps, c.shown);
  const cur = c.shown === 0 ? c.steps[0]?.from ?? c.end : c.steps[c.shown - 1].to;
  select(cur, { keepChain: true });
  const text = $('ch-text');
  if (c.steps.length === 0) {
    text.textContent = `${label(c.end)} is ${c.end.cat === 'stable' ? 'already stable' : 'not followable (no listed daughter)'}`;
  } else if (c.shown === 0) {
    text.textContent = `${label(c.steps[0].from)}: ${c.steps.length} steps to ${label(c.end)}`;
  } else {
    const s = c.steps[c.shown - 1];
    let t = `${c.shown}/${c.steps.length}  ${label(s.from)} —${MODE_SYM[s.mode] ?? s.mode}→ ${label(s.to)}`;
    if (c.shown === c.steps.length) {
      const m = countModes(c.steps);
      t += `  ·  ${m.alpha} α, ${m.betaMinus} β−${m.other ? `, ${m.other} other` : ''}${c.complete ? '' : ' (chain stops: next daughter not in data)'}`;
    }
    text.textContent = t;
  }
  $<HTMLButtonElement>('ch-prev').disabled = c.shown === 0;
  $<HTMLButtonElement>('ch-next').disabled = c.shown === c.steps.length;
}
function play(on: boolean) {
  clearInterval(playTimer);
  playTimer = 0;
  $('ch-play').textContent = on ? 'Pause' : 'Play';
  if (!on || !state.chain) return;
  if (state.chain.shown >= state.chain.steps.length) showChainStep(0);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  playTimer = window.setInterval(() => {
    const c = state.chain;
    if (!c || c.shown >= c.steps.length) { play(false); return; }
    showChainStep(c.shown + 1);
  }, reduce ? 1400 : 900);
}
function closeChain() {
  if (!state.chain) return;
  play(false);
  state.chain = null;
  chart.setChain([], 0);
  view3d?.setChain([], 0);
  $('chainbar').hidden = true;
  updatePreview();
}
$('ch-prev').addEventListener('click', () => { play(false); showChainStep((state.chain?.shown ?? 1) - 1); });
$('ch-next').addEventListener('click', () => { play(false); showChainStep((state.chain?.shown ?? 0) + 1); });
$('ch-play').addEventListener('click', () => play(!playTimer));
$('ch-close').addEventListener('click', closeChain);

// ---- spectrometer (lazy) -----------------------------------------------------
openSpectro = (key: string) => {
  void import('./ui/spectrometer').then((m) => m.openSpectrometer(key));
};

// ---- boot -----------------------------------------------------------------
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
  if (e.key === 'Escape') closeChain();
});
const initial = parseNuclide(decodeURIComponent(location.hash.slice(1))) ?? get(27, 33)!;
applyPreset(PRESETS[0]);
select(initial);
window.addEventListener('hashchange', () => {
  const nu = parseNuclide(decodeURIComponent(location.hash.slice(1)));
  if (nu && nu !== state.selected) select(nu);
});
