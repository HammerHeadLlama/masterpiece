import type { Nuclide } from '../../physics/nuclides';
import { get, label } from '../../physics/nuclides';
import type { MountStation } from '../types';
import { cfont, TEACHER_EVENT, THEME_EVENT } from '../../ui/teacher';
import {
  KE2, R0_DEFAULT, V0_DEFAULT, alphaBranch, emitters, gateSet, gnLines, halfLifeSpan, measuredLog10T,
  modelStats, predict, predictFor, reducedMassMeV, type Emitter, type GamowResult,
} from './physics';
import './gamow.css';

const css = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || '#888';

/** human half-life from log10 seconds */
export function fmtT(log10s: number): string {
  const s = 10 ** log10s;
  const units: [number, string][] = [[3.15576e7, 'yr'], [86400, 'd'], [3600, 'h'], [60, 'min'], [1, 's'], [1e-3, 'ms'], [1e-6, 'µs'], [1e-9, 'ns'], [1e-12, 'ps'], [1e-15, 'fs'], [1e-18, 'as']];
  for (const [f, u] of units) {
    if (s >= f || u === 'as') {
      const v = s / f;
      if (v >= 1e4) return `${sci(Math.log10(v))} ${u}`;
      return `${v < 10 ? v.toPrecision(2) : Math.round(v).toString()} ${u}`;
    }
  }
  return `${sci(log10s)} s`;
}
function sci(l: number): string {
  const e = Math.floor(l), m = 10 ** (l - e);
  return `${m.toFixed(1)}×10${sup(e)}`;
}
function sup(n: number): string {
  const d = '⁰¹²³⁴⁵⁶⁷⁸⁹';
  return (n < 0 ? '⁻' : '') + String(Math.abs(n)).split('').map((c) => d[+c]).join('');
}
const zColor = (z: number, zmin: number, zmax: number) => {
  const t = zmax > zmin ? (z - zmin) / (zmax - zmin) : 0.5;
  return `hsl(${Math.round(250 - 230 * t)} 70% 50%)`;
};

interface Canvas { cv: HTMLCanvasElement; ctx: CanvasRenderingContext2D; w: number; h: number }
function setup(cv: HTMLCanvasElement, h: number): Canvas {
  const dpr = window.devicePixelRatio || 1;
  const w = Math.max(200, cv.clientWidth);
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  cv.style.height = `${h}px`;
  const ctx = cv.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { cv, ctx, w, h };
}

export const mount: MountStation = (host: HTMLElement, nu: Nuclide) => {
  const brA = alphaBranch(nu);
  host.innerHTML = `
    <p class="g-cap"></p>
    <div class="g-top">
      <figure class="g-fig">
        <canvas class="g-barrier" role="img"></canvas>
        <figcaption class="g-hover" aria-live="polite">&nbsp;</figcaption>
      </figure>
      <div class="g-side">
        <table class="g-read"><tbody></tbody></table>
        <label class="g-r0">r₀ <input type="range" min="1.0" max="1.5" step="0.01" value="${R0_DEFAULT}" aria-label="Nuclear radius parameter r0 in fm"> <output></output> fm
          <button type="button" class="btn ghost g-reset">Reset</button></label>
        <p class="g-stats" aria-live="polite"></p>
      </div>
    </div>
    <h3>Geiger–Nuttall: every α emitter in the dataset</h3>
    <figure class="g-fig">
      <canvas class="g-gn" role="img"></canvas>
      <figcaption class="g-gnhover" aria-live="polite">&nbsp;</figcaption>
    </figure>
    <p class="g-note"></p>`;
  const $ = <T extends Element>(s: string) => host.querySelector(s) as T;
  const barrierCv = $<HTMLCanvasElement>('.g-barrier');
  const gnCv = $<HTMLCanvasElement>('.g-gn');
  const slider = $<HTMLInputElement>('.g-r0 input');
  const out = $<HTMLOutputElement>('.g-r0 output');

  const all = emitters();
  const measured = all.filter((e) => e.meas !== null);
  const gateIds = new Set(gateSet().map((e) => e.nu.i));
  const lines = gnLines();
  const span = halfLifeSpan();
  const zmin = Math.min(...measured.map((e) => e.nu.z)), zmax = Math.max(...measured.map((e) => e.nu.z));
  const mu = reducedMassMeV(nu);
  const meas = measuredLog10T(nu);
  const self = all.find((e) => e.nu.i === nu.i);

  let r0 = R0_DEFAULT;
  let res: GamowResult | null = predictFor(nu, r0);
  let barrierMap: { x: (r: number) => number; rAt: (px: number) => number; ox: number; ow: number } | null = null;
  let gnPts: { px: number; py: number; e: Emitter }[] = [];

  $('.g-note').textContent =
    `Filled: even-even, α branch ≥ 50 % (${gateIds.size} nuclides, used for the lines and the RMS). Hollow: the other ${measured.length - gateIds.size} measured α emitters. ` +
    `Lines: least-squares fit per Z with ≥ 5 filled points (${lines.length} lines, r from ${Math.min(...lines.map((l) => l.r)).toFixed(3)} to ${Math.max(...lines.map((l) => l.r)).toFixed(3)}). ` +
    `Dashed: WKB prediction for Z = ${nu.z}, Qα swept. Measured α half-lives span ${span.orders.toFixed(1)} orders of magnitude, from ${label(span.lo.nu)} to ${label(span.hi.nu)}.`;

  function readout() {
    const tb = $<HTMLTableSectionElement>('.g-read tbody');
    if (!res || mu === null) {
      tb.innerHTML = `<tr><td colspan="2">Qα or a mass is missing for ${label(nu)}: no prediction.</td></tr>`;
      return;
    }
    const rows: [string, string][] = [
      ['Qα', `${res.q.toFixed(3)} MeV`],
      ['R = r₀(A_d^⅓ + 4^⅓)', `${res.r.toFixed(2)} fm`],
      ['b (outer turning point)', `${res.b.toFixed(1)} fm`],
      ['Barrier height V(R)', `${res.vR.toFixed(1)} MeV`],
      ['Gamow factor G (numeric WKB)', res.gNum.toFixed(3)],
      ['G (closed form)', res.g.toFixed(3)],
      ['Tunnelling P = e^−G', sci(res.log10P)],
      ['Assault frequency ν', `${sci(Math.log10(res.nu))} s⁻¹`],
      ['Predicted t½ (α)', fmtT(res.log10T)],
      ['Measured t½ (α partial)', meas === null ? (nu.hlText ? `not usable (${nu.hlText}${brA == null ? ', α % unknown' : ''})` : 'not measured') : fmtT(meas)],
    ];
    if (meas !== null) rows.push(['Predicted vs measured', ratio(res.log10T - meas)]);
    tb.innerHTML = rows.map(([k, v]) => `<tr><th scope="row">${k}</th><td>${v}</td></tr>`).join('');
    const dau = get(nu.z - 2, nu.n - 2);
    $('.g-cap').textContent = `${label(nu)} → ${dau ? label(dau) : `(Z = ${nu.z - 2}, A = ${nu.a - 4})`} + α. ` +
      `The α (${res.q.toFixed(2)} MeV) meets a ${res.vR.toFixed(1)} MeV Coulomb wall and must tunnel from R = ${res.r.toFixed(1)} fm to b = ${res.b.toFixed(1)} fm. ` +
      `It hits the wall ${sci(Math.log10(res.nu))} times a second and gets through once in ${sci(-res.log10P)} tries.`;
    barrierCv.setAttribute('aria-label', `Coulomb barrier for ${label(nu)}: well inside ${res.r.toFixed(1)} fm, barrier height ${res.vR.toFixed(1)} MeV, alpha energy ${res.q.toFixed(2)} MeV, tunnelling region from ${res.r.toFixed(1)} to ${res.b.toFixed(1)} fm.`);
  }
  function ratio(d: number): string {
    const f = 10 ** Math.abs(d);
    const s = f < 1000 ? f.toPrecision(2) : sci(Math.abs(d));
    return d < 0 ? `prediction ${s}× too short` : `prediction ${s}× too long`;
  }
  function stats() {
    const s = modelStats(r0);
    $('.g-stats').textContent = `With r₀ = ${r0.toFixed(2)} fm over ${s.n} even-even α-dominated emitters: RMS ${s.rms.toFixed(2)} orders of magnitude, mean offset ${s.bias >= 0 ? '+' : ''}${s.bias.toFixed(2)} (negative = predicted too fast; no preformation factor), slope ${s.slope.toFixed(3)}.`;
  }

  function drawBarrier() {
    const { ctx, w, h } = setup(barrierCv, 260);
    if (!res) return;
    const m = { l: 46, r: 10, t: 12, b: 30 };
    const rmax = res.b * 1.2;
    const vmin = -V0_DEFAULT - 5, vmax = Math.max(res.vR * 1.1, res.q * 1.5);
    const X = (r: number) => m.l + (r / rmax) * (w - m.l - m.r);
    const Y = (v: number) => m.t + (1 - (v - vmin) / (vmax - vmin)) * (h - m.t - m.b);
    barrierMap = { x: X, rAt: (px) => ((px - m.l) / (w - m.l - m.r)) * rmax, ox: m.l, ow: w - m.l - m.r };
    const fg = css('--fg'), muted = css('--muted'), grid = css('--grid'), acc = css('--accent'), blue = css('--blue');
    ctx.font = cfont(11, 'system-ui, sans-serif');
    // axes
    ctx.strokeStyle = grid; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(m.l, Y(0)); ctx.lineTo(w - m.r, Y(0)); ctx.stroke();
    ctx.fillStyle = muted; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    const vstep = niceStep((vmax - vmin) / 6);
    for (let v = Math.ceil(vmin / vstep) * vstep; v <= vmax; v += vstep) ctx.fillText(`${v}`, m.l - 4, Y(v));
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    const rstep = niceStep(rmax / 6);
    for (let r = 0; r <= rmax; r += rstep) ctx.fillText(`${r}`, X(r), h - m.b + 4);
    ctx.fillText('r (fm)', w - m.r - 20, h - 14);
    ctx.save(); ctx.translate(11, m.t + (h - m.t - m.b) / 2); ctx.rotate(-Math.PI / 2); ctx.fillText('V (MeV)', 0, 0); ctx.restore();
    // tunnelling region
    const Vc = (r: number) => (2 * res!.zd * KE2) / r;
    ctx.fillStyle = acc; ctx.globalAlpha = 0.18;
    ctx.beginPath(); ctx.moveTo(X(res.r), Y(res.q));
    for (let i = 0; i <= 200; i++) { const r = res.r + ((res.b - res.r) * i) / 200; ctx.lineTo(X(r), Y(Vc(r))); }
    ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1;
    // potential
    ctx.strokeStyle = fg; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(X(0), Y(-V0_DEFAULT)); ctx.lineTo(X(res.r), Y(-V0_DEFAULT)); ctx.lineTo(X(res.r), Y(res.vR));
    for (let i = 1; i <= 300; i++) { const r = res.r + ((rmax - res.r) * i) / 300; ctx.lineTo(X(r), Y(Vc(r))); }
    ctx.stroke();
    // Q line
    ctx.strokeStyle = blue; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(X(0), Y(res.q)); ctx.lineTo(X(res.r), Y(res.q)); ctx.stroke();
    ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(X(res.r), Y(res.q)); ctx.lineTo(X(res.b), Y(res.q)); ctx.stroke();
    ctx.setLineDash([]); ctx.beginPath(); ctx.moveTo(X(res.b), Y(res.q)); ctx.lineTo(X(rmax), Y(res.q)); ctx.stroke();
    // labels
    // Qα sits at the right end of its own line, so it never runs off the plot when b is near rmax.
    ctx.fillStyle = blue; ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
    ctx.fillText(`Qα = ${res.q.toFixed(2)} MeV`, X(rmax) - 2, Y(res.q) - 3);
    // V(R) above the barrier peak, clear of the descending curve.
    ctx.fillStyle = fg; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
    ctx.fillText(`V(R) = ${res.vR.toFixed(1)} MeV`, X(res.r) + 6, Y(res.vR) - 3);
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.fillText(`R = ${res.r.toFixed(1)}`, X(res.r), Y(-V0_DEFAULT) + 3);
    // b under the turning point, clamped inside the plot.
    ctx.fillStyle = acc;
    const bTxt = `b = ${res.b.toFixed(0)}`, bHalf = ctx.measureText(bTxt).width / 2 + 2;
    ctx.fillText(bTxt, Math.min(Math.max(X(res.b), m.l + bHalf), w - m.r - bHalf), Y(res.q) + 5);
    ctx.fillText(`tunnel, G = ${res.g.toFixed(1)}`, X((res.r + res.b) / 2), Y(res.q) - 16 > Y(Vc((res.r + res.b) / 2)) ? Y(res.q) - 16 : Y(res.q) + 18);
    // Well depth to the right of the wall, away from the V axis.
    ctx.fillStyle = muted; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
    ctx.fillText(`well −${V0_DEFAULT} MeV`, X(res.r) + 8, Y(-V0_DEFAULT) - 3);
  }

  function drawGN() {
    const { ctx, w, h } = setup(gnCv, 340);
    const m = { l: 46, r: 12, t: 10, b: 32 };
    const xs = measured.map((e) => e.x), ys = measured.map((e) => e.meas!);
    const x0 = Math.floor(Math.min(...xs)), x1 = Math.ceil(Math.max(...xs));
    const y0 = Math.floor(Math.min(...ys)) - 1, y1 = Math.ceil(Math.max(...ys)) + 1;
    const X = (x: number) => m.l + ((x - x0) / (x1 - x0)) * (w - m.l - m.r);
    const Y = (y: number) => m.t + (1 - (y - y0) / (y1 - y0)) * (h - m.t - m.b);
    const muted = css('--muted'), grid = css('--grid'), acc = css('--accent'), fg = css('--fg');
    ctx.font = cfont(11, 'system-ui, sans-serif');
    ctx.strokeStyle = grid; ctx.fillStyle = muted; ctx.lineWidth = 1;
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    const ys0 = niceStep((y1 - y0) / 7);
    for (let y = Math.ceil(y0 / ys0) * ys0; y <= y1; y += ys0) {
      ctx.beginPath(); ctx.moveTo(m.l, Y(y)); ctx.lineTo(w - m.r, Y(y)); ctx.stroke();
      ctx.fillText(`${y}`, m.l - 4, Y(y));
    }
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    const xs0 = niceStep((x1 - x0) / 8);
    for (let x = Math.ceil(x0 / xs0) * xs0; x <= x1; x += xs0) ctx.fillText(`${x}`, X(x), h - m.b + 4);
    ctx.fillText('Z_d / √(Qα / MeV)', (m.l + w) / 2, h - 14);
    ctx.save(); ctx.translate(11, m.t + (h - m.t - m.b) / 2); ctx.rotate(-Math.PI / 2); ctx.fillText('log₁₀ t½ (s)', 0, 0); ctx.restore();
    ctx.save(); ctx.beginPath(); ctx.rect(m.l, m.t, w - m.l - m.r, h - m.t - m.b); ctx.clip();
    // fitted lines
    for (const l of lines) {
      ctx.strokeStyle = zColor(l.z, zmin, zmax); ctx.lineWidth = 1.2; ctx.globalAlpha = 0.8;
      ctx.beginPath(); ctx.moveTo(X(l.xmin), Y(l.icpt + l.slope * l.xmin)); ctx.lineTo(X(l.xmax), Y(l.icpt + l.slope * l.xmax)); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // points
    gnPts = [];
    for (const e of measured) {
      const px = X(e.x), py = Y(e.meas!);
      gnPts.push({ px, py, e });
      const c = zColor(e.nu.z, zmin, zmax);
      ctx.beginPath(); ctx.arc(px, py, gateIds.has(e.nu.i) ? 3 : 2.5, 0, 2 * Math.PI);
      if (gateIds.has(e.nu.i)) { ctx.fillStyle = c; ctx.fill(); } else { ctx.strokeStyle = c; ctx.lineWidth = 1; ctx.stroke(); }
    }
    // WKB curve for clicked Z (Q swept, Z_d and A_d fixed)
    if (mu !== null) {
      ctx.strokeStyle = fg; ctx.lineWidth = 1.5; ctx.setLineDash([5, 4]);
      ctx.beginPath();
      let started = false;
      for (let i = 0; i <= 160; i++) {
        const x = x0 + ((x1 - x0) * i) / 160;
        const q = ((nu.z - 2) / x) ** 2;
        const p = predict(nu.z - 2, nu.a - 4, q, mu, r0);
        if (!isFinite(p.log10T) || p.r >= p.b) { started = false; continue; }
        if (started) ctx.lineTo(X(x), Y(p.log10T)); else { ctx.moveTo(X(x), Y(p.log10T)); started = true; }
      }
      ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.restore();
    // clicked
    if (self) {
      const px = X(self.x);
      const py = self.meas !== null ? Y(self.meas) : res ? Y(res.log10T) : null;
      if (py !== null) {
        ctx.strokeStyle = acc; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(px, py, 7, 0, 2 * Math.PI); ctx.stroke();
        ctx.fillStyle = acc; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
        ctx.fillText(`${label(nu)}${self.meas === null ? ' (predicted)' : ''}`, px + 9, py - 4);
      }
    }
    // Z legend
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    const lx = m.l + 8; let ly = m.t + 10;
    for (const z of [zmin, Math.round((zmin + zmax) / 2), zmax]) {
      ctx.fillStyle = zColor(z, zmin, zmax); ctx.beginPath(); ctx.arc(lx, ly, 4, 0, 2 * Math.PI); ctx.fill();
      ctx.fillStyle = muted; ctx.fillText(`Z = ${z}`, lx + 8, ly); ly += 15;
    }
    gnCv.setAttribute('aria-label', `Geiger–Nuttall plot of ${measured.length} measured alpha emitters, log half-life against Z over root Q, with ${lines.length} straight-line fits, one per element; ${label(nu)} highlighted.`);
  }

  function draw() { readout(); drawBarrier(); drawGN(); }
  const onSlide = () => {
    r0 = +slider.value; out.textContent = r0.toFixed(2);
    res = predictFor(nu, r0);
    stats(); draw();
  };
  const onReset = () => { slider.value = String(R0_DEFAULT); onSlide(); };
  const onBarrierMove = (ev: PointerEvent) => {
    if (!res || !barrierMap) return;
    const rect = barrierCv.getBoundingClientRect();
    const r = barrierMap.rAt(ev.clientX - rect.left);
    if (r < 0) return;
    const v = r < res.r ? -V0_DEFAULT : (2 * res.zd * KE2) / r;
    const zone = r < res.r ? 'inside the well' : r < res.b ? `forbidden: V − Q = ${(v - res.q).toFixed(2)} MeV` : 'free α';
    $('.g-hover').textContent = `r = ${r.toFixed(1)} fm, V = ${v.toFixed(2)} MeV (${zone})`;
  };
  const onGnMove = (ev: PointerEvent) => {
    const rect = gnCv.getBoundingClientRect();
    const mx = ev.clientX - rect.left, my = ev.clientY - rect.top;
    let best: (typeof gnPts)[number] | null = null, bd = 64;
    for (const p of gnPts) { const d = (p.px - mx) ** 2 + (p.py - my) ** 2; if (d < bd) { bd = d; best = p; } }
    $('.g-gnhover').textContent = best
      ? `${label(best.e.nu)}: Qα = ${best.e.q.toFixed(3)} MeV, Z_d/√Q = ${best.e.x.toFixed(2)}, α t½ = ${fmtT(best.e.meas!)}, predicted ${fmtT(predictFor(best.e.nu, r0)!.log10T)}`
      : ' ';
  };

  slider.addEventListener('input', onSlide);
  $('.g-reset').addEventListener('click', onReset);
  barrierCv.addEventListener('pointermove', onBarrierMove);
  gnCv.addEventListener('pointermove', onGnMove);
  const ro = new ResizeObserver(() => { drawBarrier(); drawGN(); });
  const onTheme = () => { drawBarrier(); drawGN(); };
  addEventListener(THEME_EVENT, onTheme);
  addEventListener(TEACHER_EVENT, onTheme);
  ro.observe(host);
  out.textContent = r0.toFixed(2);
  stats();
  draw();
  return () => {
    ro.disconnect();
    removeEventListener(THEME_EVENT, onTheme);
    removeEventListener(TEACHER_EVENT, onTheme);
    slider.removeEventListener('input', onSlide);
    barrierCv.removeEventListener('pointermove', onBarrierMove);
    gnCv.removeEventListener('pointermove', onGnMove);
  };
};

function niceStep(raw: number): number {
  const p = 10 ** Math.floor(Math.log10(raw));
  const f = raw / p;
  return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * p;
}
