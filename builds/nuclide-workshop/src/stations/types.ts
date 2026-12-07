import type { Nuclide } from '../physics/nuclides';

/**
 * Light, eagerly loaded description of a station (src/stations/<id>/meta.ts exports `meta`).
 * Keep meta.ts tiny: it ships in the main bundle. Heavy code goes in panel.ts, loaded on open.
 */
export interface StationMeta {
  id: string;            // folder name, e.g. 'bateman'
  title: string;         // panel heading
  button: string;        // card button text, e.g. 'Decay dice'
  order: number;         // card button order (low first)
  applies(nu: Nuclide): boolean; // show the button on this nuclide's card?
}

/**
 * src/stations/<id>/panel.ts exports `mount`. It renders into `host` (already emptied)
 * for the clicked nuclide and returns a cleanup function (stop animation loops, observers,
 * listeners). The shell calls cleanup on close or before mounting another station.
 */
export type MountStation = (host: HTMLElement, nu: Nuclide) => () => void;
