# SPEC: nuclide-workshop station `rutherford` (Geiger–Marsden scattering)

A station in the nuclide-workshop hub: fire α particles at the clicked nucleus, integrate every trajectory, histogram the scattering angles and lay Rutherford's 1/sin⁴(θ/2) over them. Then push the energy up until the α touches the nucleus, watch the formula fail at large angles, and read the nuclear radius off the data. Size S, built 2026-12-07 in parallel with four other stations. IB HL core (Topic E.3 / structure of the atom, nuclear radius R = R₀A^{1/3}).

## Question
How did Geiger and Marsden know the atom has a tiny, heavy, positive nucleus, and how big is that nucleus?

## Demo moment, 20 s
1. Click Au-197 and press "Scattering foil". At 7.7 MeV (the RaC′ α energy Geiger and Marsden used), α tracks bend round the gold nucleus; a few bounce straight back.
2. The histogram of counts vs θ fills in live and sits on the Rutherford curve over four decades, out to 180°.
3. Slide the energy to 40 MeV. The large-angle bins drop below the curve and red "touched the nucleus" tracks appear.
4. Press "Energy scan": the station runs 10–60 MeV, plots data/Rutherford against the inferred closest approach ρ, every energy collapses onto one step, and the station reports R and r₀ from that step.

## Model
- **Units.** Lengths in fm, energies in MeV, ke² = 1.439964 MeV fm. The α has charge z = 2; the target has charge Z of the clicked nuclide.
- **Head-on closest approach** d = 2·z·Z·ke²/E (E = α kinetic energy).
- **Equation of motion** (non-relativistic, point charges, target fixed). In units of d and v∞ the equation is universal: r̈ = ½ r̂/r². So the deflection depends only on b/d, and the analytic result is θ(b) = 2 arctan(d/(2b)) and r_min(b) = (d/2)(1 + √(1 + (2b/d)²)).
- **Integrator.** Dormand–Prince 5(4) with adaptive steps, error measured relative to r for positions and to v∞ for velocities. A trajectory starts at distance R₀ on the incoming line with the speed fixed by energy and the offset fixed so that L = b·v∞ exactly, and stops at r > R₀ moving outward. θ = angle of the final velocity. The closest approach is found by bisection on the step in which r·v changes sign.
  - Gate runs: R₀ = 10⁶ d, tol 1e-13 (tail error ≈ ½ b/R₀² ≤ 5e-11 rad for b ≤ 100 d).
  - Live runs: R₀ = 10⁴ d, tol 1e-9 (tail error ≤ 2e-7 rad, far below a 5° bin).
- **Beam.** Uniform over a disc of radius b_max = (d/2)·cot(θ_min/2), so every particle in the beam scatters by at least θ_min (10° live, 20° in gate 4). Impact parameters are sampled as b = b_max√u.
- **Rutherford prediction per bin** (no free normalisation): N_exp = N·(d/2)²·[cot²(θ₁/2) − cot²(θ₂/2)]/b_max², the integral of N/(πb_max²)·(d/4)²/sin⁴(θ/2) over the bin's solid angle.
- **Nuclear contact.** R = r₀(A^{1/3} + 4^{1/3}), r₀ = 1.2 fm by default (slider 1.0–1.6 fm). An α whose numerical r_min < R is marked "touched": it is removed from the elastic histogram and drawn red. The contact energy is E_c = 2·Z·ke²/R (25.60 MeV for Au-197).
- **Recovering R from the data.** For each detected (elastic) event the experimenter infers the closest approach from θ and E alone: ρ = (d/2)(1 + 1/sin(θ/2)). Across an energy scan, R̂ = min ρ over every elastic event ("the closest any α came and still scattered as Rutherford says"), and r̂₀ = R̂/(A^{1/3} + 4^{1/3}). The scan plot shows data/Rutherford per bin against ρ.
- **RNG.** xoshiro128** from `src/physics/rng.ts`, seeded.

## Assumptions (decided, not asked)
1. Fixed target: no recoil. For Au-197 m_α/M = 0.020, so lab and CM angles differ by up to ~1° at 90°; the panel says so. Recoil (CM energy, lab-angle transform) is the first cut-order item that was cut.
2. Non-relativistic: at 60 MeV, v/c = 0.18 and γ − 1 = 0.016. Stated on the panel.
3. Bare nuclei: no electron screening. Screening matters only at θ well below θ_min.
4. Contact model is a black disc: any α with r_min < R is absorbed or scatters "anomalously" and is not counted. Real data roll off over ~1–2 fm (diffuse surface, nuclear potential, refraction); this model gives a sharp step.
5. One collision per α (thin foil, single scattering). No multiple scattering, no energy loss in the foil.
6. `applies`: Z ≥ 6 and stable, or half-life ≥ 10¹⁶ s (≈ 3×10⁸ y, so U-238, Th-232, K-40, Bi-209 count).

## Verification gates
Bracketed values come from the NumPy prototype (`proto.py`, `mc.py` in the session scratchpad, 2026-12-07; NumPy RNG, so MC numbers differ seed for seed from the TS runs, only their spread carries over). Tests print `[gaterutherford.N]` lines; `src/stations/rutherford/gates.json` feeds the README table.

1. **Deflection angle.** Integrated θ vs 2 arctan(d/(2b)) for b/d ∈ {0.01, 0.03, 0.1, 0.3, 0.5, 1, 2, 5, 10, 30, 100}: worst |Δθ| ≤ 1e-8 rad [4.7e-11, dominated by the R₀ tail].
2. **Conservation.** Energy and angular momentum relative error along every gate-1 trajectory, measured inside r ≤ 1000 d: ≤ 1e-10 each [E 9.3e-13, L 1.9e-12]. Outside 1000 d, forming L = x v_y − y v_x loses digits to cancellation (|r||v|/L·ε ≈ 1e-8 at r = 10⁶ d, b = 0.01 d), so the check is made where the force acts.
3. **Closest approach.** Numerical r_min vs (d/2)(1 + √(1 + (2b/d)²)) for the gate-1 set: relative ≤ 1e-9 [6.4e-13].
4. **Histogram vs Rutherford.** Au-197 at 7.7 MeV (below contact, so nothing is removed), N = 2×10⁵ integrated trajectories, θ_min = 20°, 16 bins of 10° from 20° to 180° (every bin expects ≥ 47 counts): χ²/dof < 2.6 (p ≈ 3×10⁻⁴ for 16 dof) and max |z| < 4 [200 seeds: χ²/dof mean 0.93, 99th percentile 2.11; max |z| 99th percentile 3.04]. Also 0 events touched.
5. **Contact counting.** Au-197 at 40 MeV, r₀ = 1.2 fm, N = 10⁵, θ_min = 10°: the number of touched events must match N·(R² − R d)/b_max² within 4σ binomial [p = 0.02691; 200 seeds: z s.d. 1.00, max |z| 3.2].
6. **Recover r₀ from an energy scan.** Au-197, true r₀ = 1.2 fm, 21 energies 10–60 MeV in 2.5 MeV steps, 2×10⁴ events each, θ_min = 10°: |r̂₀/r₀ − 1| ≤ 1e-3 [200 seeds: mean 2.7e-5, 99th percentile 1.3e-4, max 1.9e-4; the estimator is biased high by the gap to the nearest event].

## UI (panel `.st-rutherford`)
- Controls: α energy slider 1–60 MeV (default 7.7), r₀ slider 1.0–1.6 fm, rate (α per frame), Fire/Pause, Reset, Energy scan, log/linear y.
- Left canvas: the target nucleus (disc of radius R, to scale with d), the last ~60 integrated tracks (grey elastic, red touched), a dashed circle at d. Scale bar in fm.
- Right canvas: histogram counts per 5° bin from 10° to 180° (log y default) with the Rutherford curve and its per-bin expectation, touched counts stacked in red, and a computed marker at θ_c (contact angle) when E > E_c.
- Readout (all computed): d, R, E_c, b_max, N fired, N touched, χ²/dof of elastic bins vs prediction, θ_c.
- Scan view: data/Rutherford against ρ for every energy, the R̂ line, R̂ and r̂₀ readout.
- Captions name the assumptions (fixed target, non-relativistic, black-disc contact).

## Files
```
stations/rutherford/SPEC.md            this file
src/stations/rutherford/meta.ts        eager meta (applies, title, button)
src/stations/rutherford/physics.ts     integrator, sampling, prediction, scan estimator
src/stations/rutherford/panel.ts       mount(); canvases and controls
src/stations/rutherford/rutherford.css scoped under .st-rutherford
src/stations/rutherford/gates.json     gate rows for scripts/gate-table.mjs
tests/stations/rutherford.test.ts      gates 1–6
```

## Milestones (each ends with gates green and a local commit)
1. M1, 0:45: physics.ts and gates 1–6.
2. M2, 1:30: panel with live tracks, histogram and readout; browser check on Au-197.
3. M3, 2:00: energy scan view, captions.

Cut order: recoil (cut), scan animation (run in chunks without drawing), linear-y toggle, track fading.
