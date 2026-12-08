"""Shield station prototype (independent of the TypeScript): pins gates shield.1-5 before they are written.

Geometry (cm, axis z towards the detector):
  point source at z = -D; NaI 3"x3" crystal, front face z = 0;
  Pb slab: disc radius RS, z in [-GAP - x, -GAP]; back wall: disc radius RW, z in [-D - WG - WT, -D - WG].
Physics: same model as the spectrometer. mu_total from NIST XrayMassCoef (log-log interpolation);
Compton from Klein-Nishina on free electrons; the rest of mu_total ("photo-like": photoelectric + coherent + pair)
is local absorption. In Pb a photo-like absorption above the K edge leaves a K vacancy with probability
1 - 1/r_K (r_K = jump ratio of the table at the edge) and fluoresces with omega_K.
A photon that reaches the crystal is tracked there to absorption or escape (no return to the lead).

Run: python -I proto.py
"""
import math
import re
import sys
from pathlib import Path

import numpy as np

RAW = Path(__file__).resolve().parents[2] / 'data' / 'raw'
MEC2 = 510.99895
RE = 2.8179403262e-13
NA = 6.02214076e23

D, GAP, RS = 10.0, 1.0, 10.0
WG, WT, RW = 2.0, 5.0, 15.0
CR, CH = 3.81, 7.62
OMEGA_K = 0.96
KX = [(74.969, 100.0), (72.805, 59.8), (84.94, 34.6)]  # Kalpha1, Kalpha2, Kbeta (summed); relative intensities


def nist(name):
    h = (RAW / name).read_text(encoding='utf8')
    rows = []
    for m in re.finditer(r'<TD>([0-9.]+E[-+][0-9]+)</TD>\s*<TD>([0-9.]+E[-+][0-9]+)</TD>\s*<TD>([0-9.]+E[-+][0-9]+)</TD>', h):
        r = (float(m[1]), float(m[2]))
        if rows and rows[-1] == r:
            continue
        rows.append(r)
    return rows


def mu_rho(rows, E):  # E MeV; above-edge value at a repeated energy
    if E <= rows[0][0]:
        return rows[0][1]
    hi = 1
    while hi < len(rows) - 1 and rows[hi][0] <= E:
        hi += 1
    lo = hi - 1
    if rows[lo][0] == E:
        return rows[lo][1]
    t = math.log(E / rows[lo][0]) / math.log(rows[hi][0] / rows[lo][0])
    return math.exp(math.log(rows[lo][1]) + t * math.log(rows[hi][1] / rows[lo][1]))


def sigma_kn(E):
    k = E / MEC2
    a = 1 + 2 * k
    return 2 * math.pi * RE ** 2 * ((1 + k) / k ** 2 * (2 * (1 + k) / a - math.log(a) / k) + math.log(a) / (2 * k) - (1 + 3 * k) / a ** 2)


PB = nist('nist_z82.html')
NAT, IT = nist('nist_z11.html'), nist('nist_z53.html')
RHO_PB, RHO_NAI = 11.35, 3.667
NE_PB = RHO_PB * 82 / 207.2 * NA
wNa, wI = 22.98977 / 149.894, 126.90447 / 149.894
NE_NAI = RHO_NAI * (wNa * 11 / 22.98977 + wI * 53 / 126.90447) * NA
EK = next(PB[i][0] for i in range(1, len(PB)) if PB[i][0] == PB[i - 1][0] and PB[i][0] > 0.05)
RK = next(PB[i][1] / PB[i - 1][1] for i in range(1, len(PB)) if PB[i][0] == PB[i - 1][0] and PB[i][0] > 0.05)
PK = 1 - 1 / RK


def mu_pb(Ek):
    return RHO_PB * mu_rho(PB, Ek / 1000), sigma_kn(Ek) * NE_PB


def mu_nai(Ek):
    return RHO_NAI * (wNa * mu_rho(NAT, Ek / 1000) + wI * mu_rho(IT, Ek / 1000)), sigma_kn(Ek) * NE_NAI


def cyl_interval(p, u, R, z0, z1):
    t0, t1 = 0.0, math.inf
    if abs(u[2]) < 1e-15:
        if p[2] < z0 or p[2] > z1:
            return None
    else:
        a, b = (z0 - p[2]) / u[2], (z1 - p[2]) / u[2]
        if a > b:
            a, b = b, a
        t0, t1 = max(t0, a), min(t1, b)
    A = u[0] ** 2 + u[1] ** 2
    B = 2 * (p[0] * u[0] + p[1] * u[1])
    C = p[0] ** 2 + p[1] ** 2 - R * R
    if A < 1e-15:
        if C > 0:
            return None
    else:
        disc = B * B - 4 * A * C
        if disc <= 0:
            return None
        s = math.sqrt(disc)
        t0, t1 = max(t0, (-B - s) / (2 * A)), min(t1, (-B + s) / (2 * A))
    return (t0, t1) if t1 > t0 else None


def sample_cos(E, rng):
    k = E / MEC2
    while True:
        c = 2 * rng.random() - 1
        r = 1 / (1 + k * (1 - c))
        if rng.random() < 0.5 * r * r * (r + 1 / r - (1 - c * c)):
            return c


def rotate(u, c, rng):
    s = math.sqrt(max(0.0, 1 - c * c))
    ph = 2 * math.pi * rng.random()
    ux, uy, uz = u
    if abs(uz) > 0.99999:
        return (s * math.cos(ph), s * math.sin(ph), c * (1 if uz > 0 else -1))
    d = math.sqrt(1 - uz * uz)
    return (ux * c + s * (ux * uz * math.cos(ph) - uy * math.sin(ph)) / d,
            uy * c + s * (uy * uz * math.cos(ph) + ux * math.sin(ph)) / d,
            uz * c - s * d * math.cos(ph))


def iso(rng):
    c = 2 * rng.random() - 1
    s = math.sqrt(1 - c * c)
    ph = 2 * math.pi * rng.random()
    return (s * math.cos(ph), s * math.sin(ph), c)


def detector(p, u, E, rng):
    dep = 0.0
    while E > 1:
        iv = cyl_interval(p, u, CR, 0.0, CH)
        if not iv:
            break
        mt, mc = mu_nai(E)
        mt = max(mt, mc)
        s = -math.log(1 - rng.random()) / mt
        if iv[0] + s >= iv[1]:
            break
        t = iv[0] + s
        p = (p[0] + t * u[0], p[1] + t * u[1], p[2] + t * u[2])
        if rng.random() * mt >= mc:
            return dep + E
        c = sample_cos(E, rng)
        E2 = E / (1 + E / MEC2 * (1 - c))
        dep += E - E2
        E = E2
        u = rotate(u, c, rng)
    return dep


def regions(x, wall):
    r = []
    if x > 0:
        r.append((RS, -GAP - x, -GAP))
    if wall:
        r.append((RW, -D - WG - WT, -D - WG))
    return r


def photon(E, u, x, wall, rng, kx=True):
    """Follow one photon from the source; returns (deposit in crystal keV, interacted in Pb?)."""
    p = (0.0, 0.0, -D)
    regs = regions(x, wall)
    stack = [(p, u, E, False)]
    dep = 0.0
    touched = False
    while stack:
        p, u, E, hit = stack.pop()
        while E > 1:
            best = None
            for (R, z0, z1) in regs:
                iv = cyl_interval(p, u, R, z0, z1)
                if iv and (best is None or iv[0] < best[0][0]):
                    best = (iv, (R, z0, z1))
            det = cyl_interval(p, u, CR, 0.0, CH)
            if det and (best is None or det[0] < best[0][0]):
                dep += detector(p, u, E, rng)
                touched = touched or hit
                break
            if best is None:
                break
            (t0, t1), _ = best
            mt, mc = mu_pb(E)
            s = -math.log(1 - rng.random()) / mt
            if t0 + s >= t1:
                p = (p[0] + (t1 + 1e-9) * u[0], p[1] + (t1 + 1e-9) * u[1], p[2] + (t1 + 1e-9) * u[2])
                continue
            t = t0 + s
            p = (p[0] + t * u[0], p[1] + t * u[1], p[2] + t * u[2])
            hit = True
            if rng.random() * mt >= mc:
                if kx and E > EK * 1000 and rng.random() < PK and rng.random() < OMEGA_K:
                    q = rng.random() * sum(w for _, w in KX)
                    for ex, w in KX:
                        q -= w
                        if q < 0:
                            break
                    stack.append((p, iso(rng), ex, True))
                E = 0
                break
            c = sample_cos(E, rng)
            E = E / (1 + E / MEC2 * (1 - c))
            u = rotate(u, c, rng)
    return dep, touched


def fwhm(E):
    return 0.07 * 661.657 * math.sqrt(E / 661.657)


def spectrum(E0, x, wall, n, seed, emax=800.0, nb=400, cone=None):
    """Isotropic emission (or, with cone=cos_max, emission into the forward cone only, weight = cone fraction)."""
    rng = np.random.default_rng(seed)
    h = np.zeros(nb)
    for _ in range(n):
        if cone is None:
            u = iso(rng)
        else:
            c = cone + (1 - cone) * rng.random()
            s = math.sqrt(1 - c * c)
            ph = 2 * math.pi * rng.random()
            u = (s * math.cos(ph), s * math.sin(ph), c)
        d, _ = photon(E0, u, x, wall, rng)
        if d > 0:
            e = d + fwhm(d) / 2.3548 * rng.standard_normal()
            i = int(e / emax * nb)
            if 0 <= i < nb:
                h[i] += 1
    return h


def net_area(counts, kpc, E, win=0.6):
    """port of src/physics/peakarea.ts netArea (no neighbours)."""
    fw = max(1.5, fwhm(E))
    half = win * fw
    ch = lambda e: int(round(e / kpc))
    lo, hi = ch(E - half), ch(E + half)
    w = hi - lo + 1
    sw = max(2, round(w / 2))
    G = counts[lo:hi + 1].sum()
    B = counts[lo - sw:lo].sum() + counts[hi + 1:hi + sw + 1].sum()
    k = w / (2 * sw)
    sg = fwhm(E) / 2.3548200450309493
    share = lambda c0, c1: 0.5 * (math.erf(((c1 + 1) * kpc - E) / (sg * math.sqrt(2))) - math.erf((c0 * kpc - E) / (sg * math.sqrt(2))))
    den = share(lo, hi) - k * (share(lo - sw, lo - 1) + share(hi + 1, hi + sw))
    return (G - k * B) / den, math.sqrt(G + k * k * B) / den


def cone_run(E0, x, n, seed, emax=800.0, nb=400, xw=0.0):
    """Emission into the cone that holds the whole slab (exact with the wall off: nothing else can be reached).
    Returns (spectrum, uncollided-weighted spectrum of the no-lead geometry, cone fraction)."""
    rng = np.random.default_rng(seed)
    cmax = (D - GAP) / math.hypot(D - GAP, RS)
    frac = (1 - cmax) / 2
    h = np.zeros(nb)
    hw = np.zeros(nb)
    mt, _ = mu_pb(E0)
    for _ in range(n):
        c = cmax + (1 - cmax) * rng.random()
        s_ = math.sqrt(1 - c * c)
        ph = 2 * math.pi * rng.random()
        u = (s_ * math.cos(ph), s_ * math.sin(ph), c)
        d, _ = photon(E0, u, x, False, rng)
        if d > 0:
            e = d + fwhm(d) / 2.3548 * rng.standard_normal()
            i = int(e / emax * nb)
            if 0 <= i < nb:
                h[i] += 1
                hw[i] += math.exp(-mt * xw / c)
    return h, hw, frac


def gate1_2(seed=1):
    E = 661.657
    mt, _ = mu_pb(E)
    rng = np.random.default_rng(seed)
    out = []
    for x in (0.5, 1.0, 2.0, 3.0):
        n = 100000
        k = 0
        for _ in range(n):
            # pencil beam along +z through the slab: uncollided = no interaction before the far face
            if -math.log(1 - rng.random()) / mt >= x:
                k += 1
        T = k / n
        sd = math.sqrt(T * (1 - T) / n)
        out.append((x, T, sd))
    z1 = [(T - math.exp(-mt * x)) / sd for x, T, sd in out]
    # weighted LS of ln T = -mu x
    w = np.array([(T / sd) ** 2 for _, T, sd in out])
    xs = np.array([x for x, _, _ in out])
    ys = np.array([math.log(T) for _, T, _ in out])
    mu_fit = -np.sum(w * xs * ys) / np.sum(w * xs * xs)
    smu = 1 / math.sqrt(np.sum(w * xs * xs))
    hvl = math.log(2) / mu_fit
    shvl = hvl * smu / mu_fit
    return mt, out, z1, hvl, shvl


def main():
    E = 661.657
    mt, mc = mu_pb(E)
    print(f'Pb at 662 keV: mu_total {mt:.4f}/cm, mu_KN {mc:.4f}/cm, HVL ln2/mu = {math.log(2) / mt:.4f} cm; '
          f'K edge {EK * 1000:.2f} keV, jump {RK:.3f}, P_K {PK:.3f}')
    zs, hz = [], []
    for seed in range(1, 11):
        _, out, z1, hvl, shvl = gate1_2(seed)
        zs += z1
        hz.append((hvl - math.log(2) / mt) / shvl)
    print(f'gate 1: z of uncollided T over 10 seeds x 4 thicknesses: mean {np.mean(zs):.2f} sd {np.std(zs):.2f} max|z| {np.max(np.abs(zs)):.2f}')
    print(f'gate 2: z(HVL) mean {np.mean(hz):.2f} sd {np.std(hz):.2f}; last HVL {hvl:.4f} +- {shvl:.4f}')
    if 'g12' in sys.argv:
        return

    n = int(sys.argv[sys.argv.index('n') + 1]) if 'n' in sys.argv else 200000
    if 'g45' in sys.argv:
        E0 = 661.657
        kpc = 2.0
        for x in (1.0, 2.0):
            for seed in (21, 22):
                h, _, _ = cone_run(E0, x, n, seed)
                h0, hw, _ = cone_run(E0, 0.0, n, seed + 100, xw=x)
                pk, spk = net_area(h, kpc, E0)
                pr, spr = net_area(hw, kpc, E0)  # narrow-beam prediction: no-lead events weighted by exp(-mu x / cos)
                p0, _ = net_area(h0, kpc, E0)
                tot = h[int(100 / kpc):].sum()
                tot0 = h0[int(100 / kpc):].sum()
                T = math.exp(-mu_pb(E0)[0] * x)
                # total-count prediction: same uncollided weighting over all no-lead counts above 100 keV
                totp = hw[int(100 / kpc):].sum()
                B = tot / totp
                sB = B * math.sqrt(1 / tot + 1 / tot0)
                print(f'gate 4 x={x} seed={seed}: peak {pk:.0f}+-{spk:.0f} vs uncollided pred {pr:.0f}+-{spr:.0f} '
                      f'(z {(pk - pr) / math.hypot(spk, spr):.2f}, ratio {pk / pr:.3f}); p0 {p0:.0f}, exp(-mux) {T:.4f}; '
                      f'counts>100 keV {tot:.0f} vs pred {totp:.0f}: buildup {B:.3f} +- {sB:.3f} (z {(B - 1) / sB:.1f})')
                xa, sxa = net_area(h, kpc, 75.6)
                xa0, sxa0 = net_area(h0, kpc, 75.6)
                lo, hi = int(55 / kpc), int(100 / kpc)
                cen = (np.arange(lo, hi) + 0.5) * kpc
                seg = h[lo:hi] - np.interp(cen, [cen[0], cen[-1]], [h[lo:lo + 3].mean(), h[hi - 3:hi].mean()])
                cent = (seg * cen).sum() / seg.sum()
                print(f'gate 5 x={x}: Pb K x-ray net {xa:.0f}+-{sxa:.0f} (z {xa / sxa:.1f}); no lead {xa0:.0f}+-{sxa0:.0f} '
                      f'(z {xa0 / sxa0:.2f}); centroid {cent:.1f} keV, |d|/FWHM {abs(cent - 75.6) / fwhm(75.6):.2f}')
        return
    # gate 3: the wall's own contribution. Photons emitted outside the cone that holds the wall never reach it, and
    # with the wall off a photon inside that (backward) cone reaches nothing, so (wall on) - (wall off) is exactly the
    # spectrum of backward-cone photons with the wall on: no subtraction noise.
    cw = -(WG / math.hypot(WG, RW))  # cos of the cone edge, measured from +z (wall near-face rim)
    for E0 in (661.657, 1173.2, 1332.5):
        for seed in (31, 32):
            rng = np.random.default_rng(seed)
            h = np.zeros(400)
            bw = 1500 / 400
            for _ in range(n):
                c = -1 + (1 + cw) * rng.random()
                s_ = math.sqrt(1 - c * c)
                ph = 2 * math.pi * rng.random()
                d, _ = photon(E0, (s_ * math.cos(ph), s_ * math.sin(ph), c), 0.0, True, rng)
                if d > 0:
                    e = d + fwhm(d) / 2.3548 * rng.standard_normal()
                    i = int(e / 1500 * 400)
                    if 0 <= i < 400:
                        h[i] += 1
            sm = np.convolve(h, np.ones(5) / 5, mode='same')
            lo, hi = int(120 / bw), int(350 / bw)
            i = lo + int(np.argmax(sm[lo:hi]))
            ep = (i + 0.5) * bw
            bs = E0 / (1 + 2 * E0 / MEC2)
            print(f'gate 3 E0={E0} seed {seed}: bump at {ep:.1f} keV vs 180 deg {bs:.1f}; |d|/FWHM {abs(ep - bs) / fwhm(bs):.2f}; '
                  f'counts 120-350 {h[lo:hi].sum():.0f} of {n} in the cone (cone fraction {(1 + cw) / 2:.3f})')

if __name__ == '__main__':
    main()
