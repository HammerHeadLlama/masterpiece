import { NUCLIDES, label, type Nuclide } from '../physics/nuclides';
import { CAT_COLOURS } from './axes';

export const ELEMENTS =
  'n H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og'.split(' ');
export const NAMES =
  'neutron,Hydrogen,Helium,Lithium,Beryllium,Boron,Carbon,Nitrogen,Oxygen,Fluorine,Neon,Sodium,Magnesium,Aluminium,Silicon,Phosphorus,Sulfur,Chlorine,Argon,Potassium,Calcium,Scandium,Titanium,Vanadium,Chromium,Manganese,Iron,Cobalt,Nickel,Copper,Zinc,Gallium,Germanium,Arsenic,Selenium,Bromine,Krypton,Rubidium,Strontium,Yttrium,Zirconium,Niobium,Molybdenum,Technetium,Ruthenium,Rhodium,Palladium,Silver,Cadmium,Indium,Tin,Antimony,Tellurium,Iodine,Xenon,Caesium,Barium,Lanthanum,Cerium,Praseodymium,Neodymium,Promethium,Samarium,Europium,Gadolinium,Terbium,Dysprosium,Holmium,Erbium,Thulium,Ytterbium,Lutetium,Hafnium,Tantalum,Tungsten,Rhenium,Osmium,Iridium,Platinum,Gold,Mercury,Thallium,Lead,Bismuth,Polonium,Astatine,Radon,Francium,Radium,Actinium,Thorium,Protactinium,Uranium,Neptunium,Plutonium,Americium,Curium,Berkelium,Californium,Einsteinium,Fermium,Mendelevium,Nobelium,Lawrencium,Rutherfordium,Dubnium,Seaborgium,Bohrium,Hassium,Meitnerium,Darmstadtium,Roentgenium,Copernicium,Nihonium,Flerovium,Moscovium,Livermorium,Tennessine,Oganesson'.split(',');

/** [row, col] (1-based) in an 18-column table; lanthanides/actinides on rows 9/10. */
export function position(z: number): [number, number] {
  if (z === 1) return [1, 1];
  if (z === 2) return [1, 18];
  const periods = [[3, 10], [11, 18], [19, 36], [37, 54], [55, 86], [87, 118]];
  for (let p = 0; p < periods.length; p++) {
    const [a, b] = periods[p];
    if (z < a || z > b) continue;
    const row = p + 2;
    const k = z - a;
    if (b - a === 7) return [row, k < 2 ? k + 1 : k + 11];
    if (b - a === 17) return [row, k + 1];
    // periods 6 and 7 with f-block
    if (k < 2) return [row, k + 1];
    if (k < 17) return [row + 3, k + 1]; // La..Lu / Ac..Lr on rows 9 / 10, cols 3..17
    return [row, k - 13];
  }
  return [1, 1];
}

const byZ = new Map<number, Nuclide[]>();
for (const nu of NUCLIDES) { if (!byZ.has(nu.z)) byZ.set(nu.z, []); byZ.get(nu.z)!.push(nu); }
for (const l of byZ.values()) l.sort((a, b) => a.n - b.n);
export function isotopes(z: number): Nuclide[] { return byZ.get(z) ?? []; }

export function renderPeriodic(host: HTMLElement, z: number, onPick: (z: number) => void): void {
  host.innerHTML = '';
  host.className = 'ptable';
  for (let e = 1; e <= 118; e++) {
    const [r, c] = position(e);
    const cell = document.createElement('button');
    cell.type = 'button';
    cell.textContent = ELEMENTS[e];
    cell.title = `${e} ${NAMES[e]}`;
    cell.setAttribute('aria-label', `${NAMES[e]}, Z = ${e}`);
    cell.style.gridRow = String(r >= 9 ? r + 1 : r);
    cell.style.gridColumn = String(c);
    if (!byZ.has(e)) cell.disabled = true;
    if (e === z) { cell.classList.add('on'); cell.setAttribute('aria-current', 'true'); }
    cell.addEventListener('click', () => onPick(e));
    host.appendChild(cell);
  }
}

export function renderStrip(host: HTMLElement, sel: Nuclide, onPick: (nu: Nuclide) => void): void {
  host.innerHTML = '';
  host.className = 'strip';
  for (const nu of isotopes(sel.z)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = String(nu.a);
    b.title = `${label(nu)}  ${nu.hlText || '?'}`;
    b.style.setProperty('--c', nu.cat === 'stable' ? 'var(--fg)' : CAT_COLOURS[nu.cat]);
    b.setAttribute('aria-label', b.title);
    if (nu === sel) { b.classList.add('on'); b.setAttribute('aria-current', 'true'); }
    if (nu.cat === 'stable') b.classList.add('stable');
    b.addEventListener('click', () => onPick(nu));
    host.appendChild(b);
  }
  // scroll only the strip, never the page
  requestAnimationFrame(() => {
    const on = host.querySelector<HTMLElement>('.on');
    if (on) host.scrollLeft = on.offsetLeft - (host.clientWidth - on.offsetWidth) / 2;
  });
}
