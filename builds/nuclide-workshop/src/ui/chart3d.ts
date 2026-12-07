import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { NUCLIDES, label, type Nuclide } from '../physics/nuclides';
import type { ChainStep } from '../physics/chains';
import { AXES, axisTitle, range, type AxisKey } from './axes';
import { EXTREMES } from './axes';
import type { View3D, View3DEvents } from './view3d-types';

/** Footprint span of the data in world units. Integer axes keep one unit per step. */
const SPAN = 160;
/** Tallest bar, in world units. */
const H_MAX = 55;
const N = NUCLIDES.length;

interface Annotation { text: string; nu: Nuclide | undefined; el: HTMLSpanElement; dy: number }

function nearest(pred: (nu: Nuclide) => boolean, n: number, z: number): Nuclide | undefined {
  let best: Nuclide | undefined, bd = Infinity;
  for (const nu of NUCLIDES) {
    if (!pred(nu)) continue;
    const d = (nu.n - n) ** 2 + (nu.z - z) ** 2;
    if (d < bd) { bd = d; best = nu; }
  }
  return best;
}

/** Anchors for the Fig 13b labels, located from the data rather than typed in. */
function valleyAnchors(): { text: string; nu: Nuclide | undefined; dy: number }[] {
  // free proton plain: the bare proton
  const proton = NUCLIDES.find((nu) => nu.z === 1 && nu.n === 0);
  // iron lake: lowest atomic mass per nucleon in the table
  const lake = EXTREMES.minMpn;
  // fusion hill: the light stable nuclide (2 ≤ A ≤ 12) with the highest mass per nucleon
  let hill: Nuclide | undefined, hv = -Infinity;
  for (const nu of NUCLIDES) {
    if (nu.cat !== 'stable' || nu.a > 12 || nu.a < 2) continue;
    const v = AXES.mpn.values[nu.i];
    if (v > hv) { hv = v; hill = nu; }
  }
  // region of α emission: centroid of the heavy α emitters, snapped to the nearest one
  let sn = 0, sz = 0, k = 0;
  for (const nu of NUCLIDES) if (nu.cat === 'alpha' && nu.z > 82) { sn += nu.n; sz += nu.z; k++; }
  const alpha = k ? nearest((nu) => nu.cat === 'alpha', sn / k, sz / k) : undefined;
  return [
    { text: 'free proton plain', nu: proton, dy: -16 },
    { text: 'fusion hill', nu: hill, dy: 14 },
    { text: 'iron lake', nu: lake, dy: 0 },
    { text: 'region of α emission', nu: alpha, dy: 0 },
  ];
}

/**
 * Height range: the low end is the true minimum, the top is the 98th percentile when the
 * last 2 % stretch the scale more than threefold (light exotic nuclei on the mass-per-nucleon
 * axis would otherwise flatten the whole valley). Returns the capped share in percent.
 */
function heightRange(vals: Float64Array): [number, number, number] {
  const v = Array.from(vals).filter((x) => !Number.isNaN(x)).sort((a, b) => a - b);
  if (!v.length) return [0, 1, 0];
  const lo = v[0], hi = v[v.length - 1];
  const q = v[Math.floor(0.98 * (v.length - 1))];
  if (hi - lo > 3 * (q - lo) && q > lo) {
    const capped = v.filter((x) => x > q).length;
    return [lo, q, Math.round((1000 * capped) / v.length) / 10];
  }
  return [lo, hi, 0];
}
function fmt(x: number): string {
  const a = Math.abs(x);
  return a !== 0 && (a < 0.01 || a >= 1e5) ? x.toExponential(2) : String(Number(x.toPrecision(6)));
}

const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export function createView3D(host: HTMLElement, labels: HTMLElement, ev: View3DEvents): View3D {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setClearColor(0x000000, 0);
  host.append(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 1, 4000);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.12;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.screenSpacePanning = true;

  scene.add(new THREE.HemisphereLight(0xffffff, 0x50505a, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(-0.6, 1, 0.45);
  scene.add(sun);

  const geo = new THREE.BoxGeometry(1, 1, 1);
  geo.translate(0, 0.5, 0); // bars grow up from the floor
  const mat = new THREE.MeshLambertMaterial();
  const mesh = new THREE.InstancedMesh(geo, mat, N);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  scene.add(mesh);

  const floorMat = new THREE.MeshBasicMaterial({ color: 0x888888, transparent: true, opacity: 0.08, side: THREE.DoubleSide });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), floorMat);
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
  const grid = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ transparent: true, opacity: 0.25 }));
  scene.add(grid);

  const selBox = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: 0xc2410c }));
  selBox.visible = false;
  scene.add(selBox);
  const hovBox = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: 0x888888 }));
  hovBox.visible = false;
  scene.add(hovBox);
  const arrows = new THREE.Group();
  scene.add(arrows);

  // per-nuclide world layout (before the lift tween is applied)
  const px = new Float32Array(N), pz = new Float32Array(N), ph = new Float32Array(N);
  const ok = new Uint8Array(N);
  let foot = 0.9;
  let centre = new THREE.Vector3();
  let extent = SPAN;
  let lift = 1; // 0 = flat (matches 2D), 1 = full height
  let axes: [AxisKey, AxisKey, AxisKey] = ['n', 'z', 'mpn'];
  let selected = -1, hovered = -1;
  let chainSteps: ChainStep[] = [], chainShown = 0;
  let preview: ChainStep[] = [];
  let visible = false;
  let raf = 0;
  let tween: { t0: number; dur: number; from: THREE.Spherical; to: THREE.Spherical; lift0: number; lift1: number; done?: () => void } | null = null;

  // ---- html overlays: valley labels + axis titles --------------------------
  labels.innerHTML = '';
  const annotations: Annotation[] = valleyAnchors().map(({ text, nu, dy }) => {
    const el = document.createElement('span');
    el.textContent = text;
    el.title = nu ? `anchored at ${label(nu)}` : '';
    labels.append(el);
    return { text, nu, el, dy };
  });
  const axisEls = [0, 1, 2].map(() => {
    const el = document.createElement('span');
    el.className = 'ax';
    labels.append(el);
    return el;
  });
  labels.hidden = true;

  const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpS = new THREE.Vector3(), tmpP = new THREE.Vector3();
  const colour = new THREE.Color();

  function layout() {
    const [kx, ky, kh] = axes;
    const ax = AXES[kx], ay = AXES[ky], ah = AXES[kh];
    const [x0, x1] = range(ax), [y0, y1] = range(ay);
    const [h0, h1, hClip] = heightRange(ah.values);
    // integer×integer keeps square cells; otherwise each axis is stretched to SPAN
    const both = ax.integer && ay.integer;
    const s = both ? Math.min(SPAN / (x1 - x0 || 1), SPAN / (y1 - y0 || 1), 1) : 1;
    const sxs = both ? s : SPAN / (x1 - x0 || 1);
    const sys = both ? s : SPAN / (y1 - y0 || 1);
    foot = both ? 0.92 * s : SPAN / 140;
    for (let i = 0; i < N; i++) {
      const vx = ax.values[i], vy = ay.values[i], vh = ah.values[i];
      ok[i] = Number.isNaN(vx) || Number.isNaN(vy) || Number.isNaN(vh) ? 0 : 1;
      px[i] = (vx - x0) * sxs;
      pz[i] = -(vy - y0) * sys;
      ph[i] = 0.4 + Math.min(1, (vh - h0) / (h1 - h0 || 1)) * H_MAX;
    }
    const wx = (x1 - x0) * sxs, wy = (y1 - y0) * sys;
    centre = new THREE.Vector3(wx / 2, 0, -wy / 2);
    extent = Math.max(wx, wy, 20);
    floor.scale.set(wx + 4, wy + 4, 1);
    floor.position.set(wx / 2, -0.05, -wy / 2);
    buildGrid(wx, wy, both ? sxs : 0);
    axisEls[0].textContent = `${axisTitle(ax)} →`;
    axisEls[1].textContent = `${axisTitle(ay)} →`;
    axisEls[2].textContent = `↑ ${axisTitle(ah)}${hClip ? ` · top ${hClip}% of bars capped at ${fmt(h1)}` : ''}`;
    applyMatrices();
  }

  function buildGrid(wx: number, wy: number, unit: number) {
    // lines every 10 integer steps on integer axes, else every SPAN/8
    const step = unit > 0 ? 10 * unit : SPAN / 8;
    const pts: number[] = [];
    for (let x = 0; x <= wx + 1e-6; x += step) pts.push(x, 0, 0, x, 0, -wy);
    for (let y = 0; y <= wy + 1e-6; y += step) pts.push(0, 0, -y, wx, 0, -y);
    grid.geometry.dispose();
    grid.geometry = new THREE.BufferGeometry();
    grid.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  }

  function topOf(i: number, out = new THREE.Vector3()) {
    return out.set(px[i], ph[i] * lift + 0.01, pz[i]);
  }

  function applyMatrices() {
    for (let i = 0; i < N; i++) {
      if (!ok[i]) { tmpS.set(0, 0, 0); tmpP.set(0, -1000, 0); }
      else { tmpS.set(foot, Math.max(0.05, ph[i] * lift), foot); tmpP.set(px[i], 0, pz[i]); }
      tmpM.compose(tmpP, tmpQ, tmpS);
      mesh.setMatrixAt(i, tmpM);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    placeBox(selBox, selected, 1.5);
    placeBox(hovBox, hovered, 1.25);
    buildArrows();
  }

  function placeBox(box: THREE.LineSegments, i: number, grow: number) {
    box.visible = i >= 0 && !!ok[i];
    if (!box.visible) return;
    box.position.set(px[i], 0, pz[i]);
    box.scale.set(foot * grow, Math.max(0.05, ph[i] * lift) + foot * (grow - 1), foot * grow);
  }

  function buildArrows() {
    for (const c of arrows.children) {
      const a = c as THREE.ArrowHelper;
      a.line.geometry.dispose();
      a.cone.geometry.dispose();
    }
    arrows.clear();
    const accent = new THREE.Color(getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#c2410c');
    const steps = [...chainSteps.slice(0, chainShown).map((s) => ({ s, faint: false })), ...preview.map((s) => ({ s, faint: true }))];
    for (const { s, faint } of steps) {
      if (!ok[s.from.i] || !ok[s.to.i]) continue;
      const a = topOf(s.from.i).add(new THREE.Vector3(0, foot * 0.6, 0));
      const b = topOf(s.to.i).add(new THREE.Vector3(0, foot * 0.6, 0));
      const d = b.clone().sub(a);
      const len = d.length();
      if (len < 1e-6) continue; // IT: same cell
      const head = Math.min(len * 0.45, Math.max(1.2, foot * 1.4));
      const arr = new THREE.ArrowHelper(d.normalize(), a, len, accent, head, head * 0.6);
      if (faint) for (const m of [arr.line.material, arr.cone.material] as THREE.Material[]) { m.transparent = true; m.opacity = 0.45; }
      arrows.add(arr);
    }
  }

  function setSize() {
    const r = host.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    renderer.setSize(r.width, r.height, false);
    camera.aspect = r.width / r.height;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(() => { setSize(); kick(); }).observe(host);

  // ---- camera ---------------------------------------------------------------
  const dist = () => extent * 1.55;
  const TOP = () => new THREE.Spherical(dist() * 0.82, 0.0001, 0);
  const TILT = () => new THREE.Spherical(dist(), 1.0, -0.42);

  function placeCamera(sph: THREE.Spherical) {
    controls.target.copy(centre);
    camera.position.setFromSpherical(sph).add(centre);
    camera.lookAt(centre);
    controls.update();
  }

  function startTween(to: THREE.Spherical, lift1: number) {
    const from = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
    tween?.done?.();
    tween = { t0: performance.now(), dur: reduceMotion() ? 0 : 1100, from, to, lift0: lift, lift1 };
    controls.target.copy(centre);
    kick();
  }

  // ---- picking --------------------------------------------------------------
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  function pickAt(e: PointerEvent): number {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObject(mesh, false)[0];
    return hit?.instanceId ?? -1;
  }
  let down: { x: number; y: number } | null = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5) {
      const i = pickAt(e);
      if (i >= 0 && ok[i]) ev.pick(i);
    }
    down = null;
  });
  renderer.domElement.addEventListener('pointermove', (e) => {
    if (e.buttons) return;
    const i = pickAt(e);
    const h = i >= 0 && ok[i] ? i : -1;
    if (h !== hovered) { hovered = h; placeBox(hovBox, hovered, 1.25); kick(); }
    ev.hover(h >= 0 ? h : null, e.clientX, e.clientY);
  });
  renderer.domElement.addEventListener('pointerleave', () => {
    hovered = -1; hovBox.visible = false; ev.hover(null, 0, 0); kick();
  });
  renderer.domElement.addEventListener('dblclick', () => startTween(TILT(), 1));
  controls.addEventListener('change', kick);

  // ---- overlays -------------------------------------------------------------
  const v = new THREE.Vector3();
  function project(p: THREE.Vector3): [number, number] | null {
    v.copy(p).project(camera);
    if (v.z > 1) return null;
    const r = renderer.domElement.getBoundingClientRect();
    return [(v.x * 0.5 + 0.5) * r.width, (-v.y * 0.5 + 0.5) * r.height];
  }
  function placeOverlay(el: HTMLElement, p: THREE.Vector3 | null, opacity: number, dy = 0) {
    const s = p && project(p);
    if (!s || opacity <= 0) { el.style.opacity = '0'; return; }
    el.style.left = `${s[0]}px`;
    el.style.top = `${s[1] + dy}px`;
    el.style.opacity = String(opacity);
  }
  function overlays() {
    const valley = axes[0] === 'n' && axes[1] === 'z' && axes[2] === 'mpn';
    for (const a of annotations) {
      const p = a.nu && ok[a.nu.i] ? topOf(a.nu.i).add(new THREE.Vector3(0, 4 + foot * 2, 0)) : null;
      placeOverlay(a.el, valley ? p : null, valley ? Math.max(0, lift * 1.4 - 0.4) : 0, a.dy);
    }
    const wx = centre.x * 2, wy = -centre.z * 2;
    placeOverlay(axisEls[0], new THREE.Vector3(wx * 0.5, 0, 6), 1);
    placeOverlay(axisEls[1], new THREE.Vector3(-6, 0, -wy * 0.5), 1);
    placeOverlay(axisEls[2], new THREE.Vector3(wx + 4, H_MAX * lift + 4, -wy), lift);
  }

  // ---- loop -----------------------------------------------------------------
  function frame(now: number) {
    raf = 0;
    if (!visible) return;
    let again = false;
    if (tween) {
      const t = tween.dur ? Math.min(1, (now - tween.t0) / tween.dur) : 1;
      const k = ease(t);
      const s = new THREE.Spherical(
        tween.from.radius + (tween.to.radius - tween.from.radius) * k,
        tween.from.phi + (tween.to.phi - tween.from.phi) * k,
        tween.from.theta + (tween.to.theta - tween.from.theta) * k,
      );
      lift = tween.lift0 + (tween.lift1 - tween.lift0) * k;
      applyMatrices();
      placeCamera(s);
      if (t >= 1) { const done = tween.done; tween = null; done?.(); } else again = true;
    }
    if (controls.update()) again = true;
    renderer.render(scene, camera);
    overlays();
    if (again) kick();
  }
  function kick() { if (visible && !raf) raf = requestAnimationFrame(frame); }

  function setColours(c: Uint8ClampedArray) {
    for (let i = 0; i < N; i++) {
      colour.setRGB(c[i * 3] / 255, c[i * 3 + 1] / 255, c[i * 3 + 2] / 255, THREE.SRGBColorSpace);
      mesh.setColorAt(i, colour);
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    const dark = getComputedStyle(document.documentElement).colorScheme === 'dark';
    (grid.material as THREE.LineBasicMaterial).color.set(dark ? 0x9a9aa2 : 0x6b6b70);
    (hovBox.material as THREE.LineBasicMaterial).color.set(dark ? 0xececee : 0x1d1d1f);
    const acc = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
    if (acc) (selBox.material as THREE.LineBasicMaterial).color.set(acc);
    buildArrows();
    kick();
  }

  layout();
  setSize();
  placeCamera(TOP());

  return {
    show(on) {
      visible = on;
      labels.hidden = !on;
      if (on) {
        setSize();
        // lift out of the flat 2D map into the tilted valley
        lift = 0;
        applyMatrices();
        placeCamera(TOP());
        startTween(TILT(), 1);
      } else {
        if (raf) { cancelAnimationFrame(raf); raf = 0; }
        const done = tween?.done; tween = null; done?.();
      }
    },
    flatten() {
      if (!visible) return Promise.resolve();
      return new Promise<void>((resolve) => { startTween(TOP(), 0); tween!.done = resolve; });
    },
    setAxes(x, y, h) {
      const changed = x !== axes[0] || y !== axes[1];
      axes = [x, y, h];
      layout();
      if (changed && visible) startTween(TILT(), 1);
      else { controls.target.copy(centre); kick(); }
    },
    setColours,
    setSelected(i) { selected = i; placeBox(selBox, selected, 1.5); kick(); },
    setChain(steps, shown) { chainSteps = steps; chainShown = shown; buildArrows(); kick(); },
    setPreview(steps) { preview = steps; buildArrows(); kick(); },
    resetView() { startTween(TILT(), 1); },
  };
}
