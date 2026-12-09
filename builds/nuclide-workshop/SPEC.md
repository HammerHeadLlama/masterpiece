# SPEC: nuclide-workshop

A nuclear-physics workshop: one explorer for every known nuclide, plus experiment stations. This build covers the hub and the first station, a Co-60 gamma spectrometer. Size M, hard cap 4 h for this build. Week 2026-W50.
Ship: when gates are green and Daniel has clicked through it. Teacher demo for Magan (Oxford IB pp. 636–637, Co-60 γ1/γ2).

## Assumptions (decided, not asked; change any before milestone 1)
1. Data: IAEA LiveChart (ENSDF/AME) `ground_states` for all 3386 nuclides, downloaded 2026-12-07 into `data/raw/`. The raw CSVs are committed, and `scripts/bake.mjs` turns them into `src/data/*.json`. The app makes no network calls.
2. Mass excesses flagged `me_systematics = Y` are AME extrapolations. They are drawn hollow and are left out of the SEMF fit and the Q checks.
3. "Stable" means `half_life = STABLE` (244 nuclides). Long-lived primordials (U-238, Th-232, K-40, Bi-209) are therefore unstable, as ENSDF has them.
4. Decay mode colour uses `decay_1` collapsed to α, β−, β+/EC, p, n, SF, IT, stable and other. These are the same categories as Fig 14 on textbook p. 627.
5. The 3D view uses three.js 0.187 with one InstancedMesh (3386 boxes). The 2D view is a canvas drawn by hand.
6. The detector model is a cylinder with the source on its axis. Attenuation comes from NIST XCOM-style total μ/ρ tables (XrayMassCoef). NaI uses the mass-fraction mixture of Na (0.1534) and I (0.8466).
   - Compton μ = Klein–Nishina σ × electron density.
   - "Photo-like absorption" μ = total − Compton, clamped ≥ 0. It lumps photoelectric, coherent and pair production together as full local absorption. This slightly overstates the photopeak above 1.022 MeV, and the UI says so.
7. Electrons deposit locally. The source capsule absorbs Co-60 betas (max 318 keV). There is no bremsstrahlung, no X-ray escape and no backscatter from a lead shield.
8. Resolution is Gaussian with FWHM ∝ √E: NaI 7.0% at 662 keV, HPGe 1.9 keV at 1332 keV (FWHM² = a + bE fit through 1.0 keV at 122 keV).
9. Deploy: static build into `/docs/nuclide-workshop`, `base './'`.

## Goal and demo moment
Every nucleus ever measured, on one chart you can rotate, with the physics of a real gamma source one click away.

Demo, 15 s:
1. Start on the 2D N–Z chart (Fig 14).
2. Press "Valley": the chart lifts into 3D with height = mass per nucleon. It tilts into Fig 13b's valley, labelled "free proton plain", "iron lake", "fusion hill" and "region of α emission".
3. Click Co-60. The card shows its row in the periodic table, its β− arrow onto Ni-60 and the level scheme (Fig 6).
4. "Open spectrometer": the two photopeaks, Compton edges and the backscatter peak grow live. Slide the source closer and the 2505 keV sum peak appears.

## Model

### Hub
Axes are chosen from: N, Z, A, N−Z, N/Z, B/A, mass excess, mass per nucleon, log₁₀ t½, Sn, Sp, Qα, Qβ−, data−SEMF. In 3D the user picks X, Y and height.

- **Mass per nucleon** = atomic_mass / A, in µu. It is the textbook's "iron lake" quantity.
  - The minimum is at Fe-56 (998838.13 µu).
  - The maximum B/A is at Ni-62 (8794.5555 keV).
  - Both facts are shown on the card with this explanation: Ni-62 has the most binding, but Fe-56 has the lowest mass per nucleon because of its better n/p mix (mₙ > mₚ + mₑ).
- **SEMF:** B = a_v A − a_s A^{2/3} − a_c Z(Z−1)/A^{1/3} − a_a (N−Z)²/A + δ a_p/√A.
  - δ = +1 for even-even, −1 for odd-odd, 0 otherwise.
  - The coefficients are fitted at load time by least squares (5×5 normal equations solved by Cholesky) on measured nuclides with A ≥ 16.
  - "data − SEMF" is the shell-effect view. Its ridges at N = 50, 82, 126 and Z = 50, 82 are the magic numbers.
- **Q values** are recomputed from mass excesses: Qα = Δ(Z,N) − Δ(Z−2,N−2) − Δ(He-4) and Qβ− = Δ(Z,N) − Δ(Z+1,N−1).
- **Chains** follow `decay_1` to a stable end. The chain stepper animates the arrows on the chart. It handles U-238, U-235, Th-232 and any clicked nuclide whose chain uses only α/β−/β+/EC/IT.

### Co-60 station
- **Source.** Co-60 β− decays to Ni-60, branches from `60co_bm.csv`: 99.88% to the 2505.748 keV 4+ level, 0.12% to 1332.514 keV. Gamma lines come from `60co_g.csv`. The main cascade is 1173.228 then 1332.492 keV. Weak lines are included at their tabulated intensities.
- **Angular correlation.** The 4→2→0 cascade has W(θ) = 1 + a₂cos²θ + a₄cos⁴θ with a₂ = 1/8 and a₄ = 1/24. When the toggle is on, γ2 is sampled relative to γ1 by rejection against W/W_max (W_max = W(0) = 7/6). When it is off, the two gammas are isotropic and independent.
- **Transport.** Each photon is followed through a cylinder of radius R and height H, with its face at distance d from the point source.
  - Distance to the next interaction is −ln(u)/μ_tot(E).
  - The interaction is photo-like with probability μ_ph/μ_tot. Otherwise it is Compton: the angle is sampled from Klein–Nishina and the electron energy is deposited.
  - The photon is followed until it is absorbed or escapes, with a limit of 50 interactions.
  - The deposits of both cascade photons in one decay are summed (true coincidence summing).
- **Klein–Nishina.**
  - dσ/dΩ = (r_e²/2)·r²·(r + 1/r − sin²θ), with r = 1/(1 + α(1−cosθ)).
  - The total σ uses the closed form.
  - Sampling uses rejection on cosθ with an envelope of 1.
- **Lines on the spectrum.** These are computed, not hardcoded:
  - Compton edge: E·2α/(1+2α).
  - Backscatter peak: E/(1+2α).
  - Sum peak: E1 + E2.
- **RNG.** xoshiro128** with a seed, so gates are reproducible.

## Verification gates
Bracketed values were measured on the NumPy prototype (`proto.py` and `hub.py`, 2026-12-07). Tolerances sit outside the brackets. Gates print `[gateN]` lines that the README table quotes.

1. **Data integrity:** 3386 nuclides and 244 stable [3386, 244]; exact. Max B/A is Ni-62 = 8794.5555 keV [Ni-62] and min mass per nucleon is Fe-56 [Fe-56]; exact.
2. **SEMF:** coefficients (MeV) a_v, a_s, a_c, a_a, a_p must each be within 0.001 of [15.4138, 16.8602, 0.6952, 22.4975, 12.0278], fitted on n = 2484 [2484, exact]. RMS must be within 0.001 of [3.3130] MeV.
3. **Magic numbers from residuals.** These are local maxima of the mean residual by N (window ±2, > 1 MeV), with no list of magic numbers supplied:
   - By N: [16, 50, 82, 125], and the found set must contain 50, 82 and 125 or 126.
   - By Z: [50, 82], and the set must contain 50 and 82.
4. **Q values:** recomputed Qα must match the tabulated `qa` within 0.002 keV over every measured pair [n 2376, worst 0.00097]. Qβ− must match `qbm` within 0.002 keV [n 2249, worst 0.0010].
5. **Chains:**
   - U-238 → Pb-206 with 8α and 6β− [8, 6].
   - U-235 → Pb-207 with 7α and 4β− [7, 4].
   - Th-232 → Pb-208 with 6α and 4β− [6, 4].
   - All of these are exact.
6. **Klein–Nishina:** the closed-form σ must equal the numerical integral of dσ/dΩ (Simpson's rule, 20000 panels) within a relative error of 1e-9 for E = 50 keV to 3 MeV [≤ 3.6e-13 up to 1.33 MeV]. Compton edges must be 963.42 and 1118.10 keV and backscatter peaks 209.81 and 214.39 keV, all within 0.01 keV [as stated].
7. **KN sampler:** 2e5 samples of cosθ at 1332.5 keV are binned into 40 bins and compared with the integrated KN density. The test needs χ²/dof < 1.6 and max |z| < 4.5 [χ²/40 ≈ 1.0, max |z| 2.6].
8. **Pencil-beam transmission (exact physics check of the transport):**
   - Setup: a beam on the axis, perpendicular to the face, through an NaI slab with H = 2 cm and a large radius, for 1e5 photons at 662 keV.
   - Check 1: the fraction with no interaction must equal exp(−μ_tot·H) within 4σ (binomial).
   - Check 2: with the photo channel turned off and the radius set to infinity, the first-interaction energy deposits must follow the KN dσ/dT shape. The test needs χ²/dof < 1.6 over 30 bins.
9. **Summing rule:**
   - Setup: angular correlation off, NaI 3″×3″, d = 1 cm.
   - Measured: the sum-peak area (events where both photons are fully absorbed, resolution off), and the single-line full-energy efficiencies ε1 and ε2 from separate runs.
   - Check: sum-peak area / N_decays must equal ε1·ε2 within 4σ (propagated). Sum-peak area must fall with distance: d = 10 cm gives less than 0.2 × the area at d = 1 cm.
10. **Angular correlation sampler:** fit a₂ and a₄ from 1e6 sampled cosθ₁₂ values by least squares on 40 bins. Each must be within 4σ of 1/8 and 1/24 [0.1209 ± 0.0095, 0.0477 ± 0.0109].
11. **Build:** `tsc --noEmit` and `vite build` must be clean. The bundle must load in a browser with no console errors (checked by hand and dated in the README).
12. **Emission yields:** over 1e6 simulated decays, the per-decay photon counts of Co-60 1173.228 and 1332.492 keV, Cs-137 661.657 keV, Na-22 1274.537 keV and the Na-22 annihilation pair (2 × Σβ+) must each match the tabulated intensity within 4σ (binomial; pair-counted for 511 keV).
13. **Net peak area** (added in M4): the sideband net area of a photopeak must equal the true number of full-energy events within 4σ (Co-60 on NaI at 2 cm for both lines; Cs-137 on HPGe), using N = 150000 decays and seed 1313.

## UI and controls
- Left: the chart, either 2D canvas or 3D WebGL, toggled by a button that tweens between them.
  - Axis selects for X/Y (and height in 3D) and colour by decay mode, log t½ or B/A.
  - Presets: "Segrè (Fig 14)", "Valley (Fig 13b)", "B/A vs A (Fig 11)", "Shell residual" and "t½ landscape".
- Hover shows a tooltip. A click opens the card on the right.
- Card:
  - The symbol, for example ⁶⁰₂₇Co, with half-life, Jπ, decay modes and %, B/A, mass excess, Sn, Sp and Q values.
  - A mini periodic table with the element highlighted.
  - The isotope strip for that Z, coloured by stability.
  - Decay arrows drawn on the chart.
  - A level scheme for curated nuclides (Co-60, U-232, Cs-137, Na-22, Am-241, Ba-133, Ra-226).
  - Buttons: "Follow chain" and "Open spectrometer" (gamma sources only).
- Spectrometer panel:
  - Detector (NaI 3″×3″ or HPGe 6×6 cm), source distance 0.5–25 cm, activity speed, angular correlation toggle, log/linear y, reset, and source choice (Co-60, Cs-137, Na-22, Ba-133).
  - The histogram is 4096 channels from 0 to 3 MeV.
  - Computed markers for photopeaks, Compton edges, backscatter and the sum peak.
  - A live readout of peak areas and the sum-peak fraction.
- Teacher mode: bigger fonts, and a caption strip that quotes the IB idea each view shows.

## Stack and file layout
TypeScript 5.9.3, Vite 8.3.5, Vitest 5.0.5 and three 0.187.0. No UI framework.
```
builds/nuclide-workshop/
  SPEC.md README.md package.json tsconfig.json vite.config.ts index.html
  data/raw/            IAEA + NIST downloads (committed, read only)
  scripts/bake.mjs     raw → src/data/*.json
  scripts/gate-table.mjs
  src/data/            nuclides.json, schemes.json, attenuation.json
  src/physics/         rng.ts semf.ts nuclides.ts chains.ts kn.ts attenuation.ts transport.ts correlation.ts
  src/ui/              chart2d.ts chart3d.ts axes.ts card.ts periodic.ts levels.ts spectrometer.ts
  src/main.ts src/style.css
  tests/               one file per gate group
```

## Milestones (each ends with gates green and a local commit)
1. M0, 0:20: scaffold, bake and data gate 1.
2. M1, 0:50: physics core (SEMF, Q, chains, KN, sampler, correlation) with gates 2–7 and 10.
3. M2, 1:30: 2D chart with axes, presets, hover/click card and periodic table.
4. M3, 2:15: 3D view, valley preset with labels, and the 2D↔3D tween.
5. M4, 3:15: transport, spectrometer panel and gates 8–9.
6. M5, 3:45: level schemes, chain stepper, teacher mode, README and gate table.

Cut order, if the 4 h runs out:
1. Teacher mode.
2. Extra spectrometer sources beyond Co-60.
3. HPGe.
4. Chain animation (keep the static arrows).

## Out of scope (later stations: see stations/isomer/SPEC.md and stations/shield/SPEC.md)
Decay-chain dice / Bateman, Gamow / Geiger–Nuttall, Rutherford scattering, shell-model level filling, isomer physics beyond Co-60m on the card, and a lead shield or backscatter geometry. All of these are now built as stations; isomer physics and the lead shield and backscatter geometry were added 2026-12-08 (`stations/isomer/SPEC.md`, `stations/shield/SPEC.md`).

## Ship
`npm run readme:gates`, then a browser check and a local commit. Daniel pushes. Add a LOG.md line: date | nuclide-workshop | shipped | https://hammerheadllama.github.io/masterpiece/nuclide-workshop/ | lesson.
