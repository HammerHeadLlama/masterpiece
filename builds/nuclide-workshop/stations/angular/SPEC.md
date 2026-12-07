# SPEC: nuclide-workshop station `angular` (γγ angular correlation)

A station on the Co-60 card: the classic γγ directional-correlation experiment on the 4⁺→2⁺→0⁺ cascade in Ni-60 (1173 keV then 1332 keV). Size S, built 2026-12-07 in a side session, hard stop 23:30. It reuses the gated physics of `src/physics/correlation.ts` (main gate 10) and adds finite-detector attenuation.

## Question
Do the two gammas from one Co-60 decay "know" about each other? If the second photon came out in a random direction, a pair of detectors would count the same coincidence rate at every angle. They do not: the rate at 180° is 1/6 higher than at 90°.

## Demo moment (15 s)
1. Co-60 card → "γγ correlation". A top view shows the source, a fixed detector and a second detector on an arm.
2. Press "Scan 90°→180°": the arm steps through 10 angles; at each one the coincidence count grows live and a point with a Poisson error bar lands on the W(θ) plot.
3. The fit appears: a₂ = 0.12 ± 0.01, a₄ = 0.04 ± 0.01 next to 1/8 and 1/24; anisotropy W(180°)/W(90°) − 1 from the counts next to 0.1667.
4. Tick "isotropic (no correlation)": rescan, the points lie flat.
5. Open the detector half-angle to 30°: the anisotropy from the data drops to ≈ 0.105, as the Q_k formula predicts.

## Assumptions (decided, not asked)
1. Point source; each detector is a black cone of half-angle α (intrinsic efficiency 1 inside, 0 outside), both cones in the horizontal plane, axes at angle θ. Real NaI efficiency would only rescale the rate (both lines are within 12% in energy), so it is left out and the UI says so.
2. No scattering between detectors, no random (accidental) coincidences, no absorption in the source, no energy gating: a coincidence is "one photon in each detector" whichever photon is which (factor 2, W is symmetric).
3. Correlation: W(θ) = 1 + a₂cos²θ + a₄cos⁴θ with a₂ = 1/8, a₄ = 1/24 (`A2_420`, `A4_420`, pure E2–E2, no perturbation by hyperfine fields).
4. The arm runs from 90° to 180° in 5° steps (the classic range: W is symmetric about 90°).

## Model
- Legendre form: W = W̄ (1 + A₂P₂(cosθ) + A₄P₄(cosθ)), W̄ = 1 + a₂/3 + a₄/5 = 1.05, A₂ = (2a₂/3 + 4a₄/7)/W̄ = 0.10204, A₄ = (8a₄/35)/W̄ = 0.0090703.
- Finite-cone attenuation (uniform cone of half-angle α):
  Q_k(α) = ∫₀^α P_k(cosβ) sinβ dβ / ∫₀^α sinβ dβ = [P_{k−1}(cosα) − P_{k+1}(cosα)] / [(2k+1)(1 − cosα)].
  So Q₂ = ½cosα(1 + cosα). Measured: W_eff(θ) ∝ 1 + Q₂(α₁)Q₂(α₂)A₂P₂(cosθ) + Q₄(α₁)Q₄(α₂)A₄P₄(cosθ). W_eff is still a quartic in cosθ, so the same 1 + a₂cos² + a₄cos⁴ fit applies, with smaller effective a₂, a₄.
- Monte Carlo (does not use Q_k): the decays at one arm angle are a Poisson process. Only decays with one photon direction in each cone can make a coincidence, so the code draws them directly: candidate pairs arrive with probability p = 2(Ω₁/4π)(Ω₂/4π)·W_max/W̄ per decay (exponential gaps in decay number, exact Poisson), each candidate gets n₁ uniform in cone 1 and n₂ uniform in cone 2 (`rotateTo` from correlation.ts), and is kept with probability W(n₁·n₂)/W_max. Kept pairs are Poisson with mean D·2(Ω₁/4π)(Ω₂/4π)⟨W⟩/W̄. Isotropic mode: W ≡ 1.
- Fit: weighted least squares of rate y = k/D at each measured angle to p₀(1 + a₂c² + a₄c⁴), σ² = max(k,1)/D²; a₂ = p₁/p₀, a₄ = p₂/p₀ with first-order error propagation. Flat fit for the isotropic χ².
- Anisotropy from data: (k₁₈₀/D₁₈₀)/(k₉₀/D₉₀) − 1, σ = (1 + anisotropy)·√(1/k₉₀ + 1/k₁₈₀).

## Verification gates
Bracketed values are from the NumPy prototype (scratch `proto.py`, 2026-12-07; 200 repeats per setup unless stated). Tests print `[gateangular.N]` lines; rows live in `src/stations/angular/gates.json`.

1. **Fit from the station's counts:** α = 3°, 10 angles 90°…180°, D = 1e11 decays each, seed 4201. Fitted a₂ and a₄ each within 4σ of 1/8 and 1/24; anisotropy within 4σ of 1/6. [D = 3e10: 29k counts per angle, z(a₂) mean −0.14 sd 1.07, z(a₄) mean 0.09 sd 1.06; attenuation at 3° moves the anisotropy only to 0.1659.]
2. **Isotropic control:** same scan with W ≡ 1, α = 10°, D = 1e9, seed 4202. Flat fit χ² (9 dof) < 27.88 (p > 0.001); fitted a₂, a₄ each within 4σ of 0. [χ² mean 9.07; 0.2% of runs above 27.88]
3. **Q_k closed form vs numerical:** k = 2, 4 at α = 1, 3, 5, 10, 15, 20, 30, 45°; Simpson in β with 2000 panels. Worst |Δ| ≤ 1e-9. [4.9e-13] Also Q₂ = ½cosα(1+cosα) to 1e-12.
4. **Finite detectors wash out the anisotropy:** α = 20°, D = 1e8 at 90° and 180°, seed 4204. Anisotropy from counts within 4σ of the Q_k-attenuated prediction [0.13561], and below the ideal 1/6 by more than 4σ. [z vs prediction mean 0.02 sd 1.03; z vs ideal mean −8.3]

## UI
- Left: SVG top view. Source in the middle, fixed detector at θ = 0, movable detector on an arm; both drawn as cones with the chosen half-angle. Drag the arm (snaps to 5°, 90°…180°), or use the slider / arrow keys.
- Right: W(θ) plot, 90°…180°: data points (rate normalised by the fitted p₀) with Poisson error bars, the fitted curve, the theory curve for the chosen α (Q_k-attenuated), and the dashed ideal curve 1 + cos²/8 + cos⁴/24; in isotropic mode the theory line is flat.
- Controls: run/pause, "Scan 90°→180°" (fixed decays per angle), decays per second (speed), detector half-angle 1°–45°, isotropic toggle, reset.
- Readout (all from the simulation): coincidences and decays at the current angle, fitted a₂ ± σ and a₄ ± σ vs 1/8, 1/24 and vs the attenuated expectation, χ²/dof, anisotropy from data vs 0.1667 and the attenuated prediction, Q₂ and Q₄ for the chosen α with the formula.
- CSS in `src/stations/angular/angular.css`, scoped under `.st-angular`.

## Milestones (each ends with gates green and a local commit)
1. A1 (0:40): SPEC, physics module, gates 1–4.
2. A2 (1:30): panel with top view, live counting, plot, fit and readout; browser check.

## Cut order
1. Drag on the arm (keep slider and keys).
2. Scan button (keep manual stepping).
3. Teacher-mode sizing.
Gates are never cut.
