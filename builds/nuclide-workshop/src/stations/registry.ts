/// <reference types="vite/client" />
import type { Nuclide } from '../physics/nuclides';
import type { MountStation, StationMeta } from './types';

// Every folder src/stations/<id>/ with meta.ts + panel.ts is a station. No central list to edit.
const metas = import.meta.glob<StationMeta>('./*/meta.ts', { eager: true, import: 'meta' });
const panels = import.meta.glob<MountStation>('./*/panel.ts', { import: 'mount' });

const folder = (path: string) => path.split('/')[1];

export const STATIONS: StationMeta[] = Object.entries(metas)
  .filter(([p]) => `./${folder(p)}/panel.ts` in panels)
  .map(([, m]) => m)
  .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));

export function stationsFor(nu: Nuclide): StationMeta[] {
  return STATIONS.filter((s) => {
    try { return s.applies(nu); } catch { return false; }
  });
}

let cleanup: (() => void) | null = null;
let wired = false;

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

export function closeStation(): void {
  cleanup?.();
  cleanup = null;
  const sec = el('station');
  if (sec) sec.hidden = true;
}

export async function openStation(id: string, nu: Nuclide): Promise<void> {
  const meta = STATIONS.find((s) => s.id === id);
  const load = panels[`./${id}/panel.ts`];
  if (!meta || !load) return;
  if (!wired) {
    wired = true;
    el('st-close').addEventListener('click', closeStation);
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !el('station').hidden && !(e.target instanceof HTMLInputElement)) closeStation();
    });
  }
  const mount = await load();
  cleanup?.();
  cleanup = null;
  const sec = el('station');
  const body = el('st-body');
  el('st-title').textContent = meta.title;
  body.innerHTML = '';
  body.className = `st-body st-${id}`;
  sec.hidden = false;
  cleanup = mount(body, nu);
  sec.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}
