# SPEC: nuclide-workshop station `gamow`: why α decay takes 10⁻⁷ s or 10¹⁰ yr

A station on the nuclide card for every α emitter: the Coulomb barrier, the WKB tunnelling factor, a predicted half-life against the measured one, and the Geiger–Nuttall plot of every α emitter in the dataset. Size S, built 2026-12-07 in parallel with four other stations. Folder `src/stations/gamow/`.

## Question
Po-212 and U-238 both emit an α particle with a few MeV. Why does one live 0.3 µs and the other 4.5 billion years? Answer: the α has to tunnel through the Coulomb barrier, and the tunnelling probability is exp(−G) with G roughly ∝ Z/√Q. A factor of two in Q moves t½ by 24 orders of magnitude.

## Demo moment, 15 s
1. Click U-238, press "Tunnelling". The barrier is drawn: well inside R, Coulomb 1/r outside, the α energy line at Qα = 4.27 MeV and the shaded forbidden region from R to b. The readout gives G ≈ 88, P = e^{−G} ≈ 10⁻³⁸, predicted t½ vs measured.
2. Click Po-212 on the chart and open it again: the shaded region is much thinner, G ≈ 32, t½ ≈ 10⁻⁷ s.
3. The Geiger–Nuttall plot below shows every α emitter, log₁₀ t½ vs Z_d/√Qα, coloured by Z. Straight lines appear, one per element. The clicked nuclide is ringed and the WKB curve for its element is drawn through the cloud.

## Assumptions (decided, stated in the UI)
1. **Q.** Qα comes from mass excesses via `qAlpha` (`src/physics/nuclides.ts`), keV → MeV. The α and daughter share Q as kinetic energy in the CM frame; the barrier uses the reduced mass μ = m_α m_d/(m_α + m_d) from atomic masses (A·u + Δ). Electron screening and recoil corrections beyond μ are ignored.
2. **Radius.** R = r₀(A_d^{1/3} + 4^{1/3}) with **r₀ = 1.2 fm** (textbook value, not fitted). The prototype shows the prediction is very sensitive to it: r₀ = 1.1 / 1.2 / 1.3 fm gives RMS 0.47 / 1.00 / 2.16 dex. The UI has an r₀ slider so this can be seen; the gate uses 1.2.
3. **Barrier.** V(r) = 2Z_d k e²/r with k e² = 1.439964548 MeV fm for r > R; square well inside. No centrifugal term (ℓ = 0), no nuclear tail.
4. **Assault frequency.** Square well of depth **V₀ = 35 MeV**; the α moves inside with kinetic energy Q + V₀, speed v = c√(2(Q+V₀)/μc²) (non-relativistic), and hits the wall at ν = v/(2R).
5. **Decay constant.** λ = ν e^{−G}, t½ = ln 2/λ. No preformation factor: the model is expected to predict decays a few to ten times too fast (prototype bias −0.93 dex), and the UI says so.
6. **Measured half-lives.** `hl` (seconds) from the IAEA bake. The α partial half-life is t½/(BRα/100) using the α branch % from `modes`. A nuclide counts as measured only if hl > 0, its `hlText` has no limit operator (LT, GT, …), the α branch is a number > 0, and neither parent nor daughter mass is AME systematics.
7. **Gate population** "even-even α-dominated": Z and N even, measured as above, BRα ≥ 50%. This drops weak branches whose % is often an upper limit (e.g. Pb-202 "1%").

## Model
- Outer turning point b = 2Z_d k e²/Q. With x = R/b and k = √(2μQ)/ħc:
  - **WKB numeric:** G = (2/ħc)∫_R^b √(2μ(V(r) − Q)) dr, evaluated with the substitution r = b − (b − R)t², which removes the square-root zero at b, then composite Simpson with 20000 panels on t ∈ [0, 1].
  - **Closed form:** G = 2kb[arccos √x − √(x(1−x))].
- **Geiger–Nuttall lines.** For each Z with at least 5 even-even α-dominated emitters, an ordinary least-squares fit of log₁₀ t½ against Z_d/√Q (Q in MeV) and the Pearson r.
- **WKB curve on the GN plot** for the clicked element: Z_d and A_d fixed, Q swept so Z_d/√Q covers the axis range, predicted log₁₀ t½ drawn as a line.

## Verification gates
Bracketed values come from the NumPy prototype `stations/gamow/proto.py` (2026-12-07, r₀ = 1.2 fm, V₀ = 35 MeV). Tests in `tests/stations/gamow.test.ts` print `[gategamow.N]` lines; rows in `src/stations/gamow/gates.json`.

1. **gamow.1 WKB integral.** Numeric G vs closed form over every nuclide with an α mode and Qα > 0 [761 nuclides, worst relative 1.6e-12 (Dy-161, Qα = 0.34 MeV, R/b = 0.016; 4000 panels gave 9.9e-10, too close to the tolerance)]. Count exact, worst relative ≤ 1e-9.
2. **gamow.2 Predicted vs measured.** Even-even α-dominated set [n = 127]: RMS of (log₁₀ t½,pred − log₁₀ t½,meas) ≤ 1.10 dex [0.996]; bias reported [−0.934]; n exact.
3. **gamow.3 Slope.** OLS slope of measured vs predicted log₁₀ t½ on the same set within 1 ± 0.05 [0.990], Pearson r ≥ 0.995 [0.9990].
4. **gamow.4 Geiger–Nuttall lines.** Zs with ≥ 5 even-even α-dominated emitters [10 lines: Z = 78, 84, 86, 88, 90, 92, 94, 96, 98, 100]: count exact, every line r ≥ 0.98 [min 0.9923, Rn].
5. **gamow.5 Span.** Over every measured α emitter [555], the α partial half-lives span [42.89] orders of magnitude, from Be-8 [−16.09] to Bi-209 [26.80]. Extremes exact by name, span within 0.01.
6. **gamow.6 Spot checks.** U-238: G [88.006] within 0.01, predicted log₁₀ t½ [16.689] within 0.01. Po-212: G [32.295] within 0.01, predicted [−7.545] within 0.01. (Catches a units slip that the RMS could hide.)

## UI
- Panel `.st-gamow`, two canvases stacked:
  - **Barrier.** V(r) in MeV vs r in fm from 0 to ~1.3 b: well (depth −V₀) inside R, Coulomb outside, Q line, shaded tunnelling region R→b, labels R, b, V(R) = barrier height. Hover reads r and V(r).
  - **Geiger–Nuttall.** All measured α emitters, log₁₀ t½ (α partial) vs Z_d/√Qα, colour by Z (sequential), even-even α-dominated filled, others hollow; fitted lines per Z; clicked nuclide ringed; WKB curve for its Z dashed. Hover shows the nuclide label.
- Readout: Qα, R, b, barrier height, G (numeric and closed form), P = e^{−G}, ν, predicted t½, measured t½ (or "not measured"), ratio, and a one-line caption.
- r₀ slider (1.0–1.5 fm) re-draws the barrier and readout for the clicked nuclide and shows the live RMS over the gate set. Reset restores 1.2.
- Every number comes from `physics.ts`; nothing is typed in.

## Milestones
1. M1 (0:40): SPEC, physics.ts, tests, gates.json, green.
2. M2 (1:20): panel with barrier, GN plot, readout, CSS.
3. M3 (1:50): r₀ slider, hover, browser check, commit.

Cut order: hover readouts, r₀ slider, WKB curve on GN plot. Gates are never cut.
