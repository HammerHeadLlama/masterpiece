# SPEC: nuclide-workshop station `shield` (lead shield and backscatter)

This station appears on the Cs-137 and Co-60 cards. It covers "a lead shield or backscatter geometry", which the main SPEC left out of scope. Built 2026-12-08. The Pb cross sections come from NIST XCOM (`data/raw/nist_z82.html`, fetched once with Daniel's OK). They reach the code through `scripts/bake.mjs` → `attenuation.json` → `material('Pb')`, at density 11.35 g/cm³.

## Question
What does lead actually do to a γ spectrum?

## Demo moment (15 s)
1. Open the Cs-137 card and press "Lead shield". The side view shows the source, a Pb slab and the 3″×3″ NaI crystal. The spectrum shows the bare 662 keV line.
2. Drag the slab to 1 cm. The photopeak drops to the narrow-beam prediction exp(−μx/cosθ), computed per event. The readout puts both side by side. The continuum does not drop as much, and the readout shows the ratio as **buildup** > 1.
3. A peak near 75 keV grows. These are Pb K x-rays from photoabsorption in the slab, and the panel marks the line.
4. Turn on the back wall. A bump appears near 200 keV. It sits between E′(180°) and E′(120°), both computed, because wall photons come back at 120°–160°.

## Assumptions (decided, not asked)
1. **Geometry, in cm, with the axis towards the detector:**
   - Point source at z = −10. Crystal front face at z = 0.
   - Slab: disc of radius 10, from z = −1 − x to −1, with x from 0 to 5.
   - Wall: disc of radius 15, from z = −17 to −12 (2 cm behind the source, 5 cm thick).
   - No room, no housing, no air.
2. **Same photon model as the spectrometer.** NIST μ_total, interpolated log-log. Compton scattering uses Klein–Nishina on free electrons. The rest of μ_total (photoelectric, coherent, pair) counts as photo-like local absorption. Coherent scatter is therefore absorption, and pair production gives no 511 keV escape. Both are small below 1.33 MeV in Pb at the level of these gates.
3. **Pb K fluorescence.**
   - A photo-like absorption above the K edge leaves a K vacancy with probability P_K = 1 − 1/r_K. The edge (88.00 keV) and the jump ratio r_K = 4.023 are read from the NIST table, which gives P_K = 0.751.
   - The vacancy fluoresces with ω_K = 0.96, emitting one K x-ray isotropically.
   - Line energies and relative intensities are Kα1 74.969 (100), Kα2 72.805 (59.8) and the Kβ group at 84.94 (34.6). These and ω_K are **literature constants** (standard x-ray data tables), not in the committed raw data. They are written in `physics.ts` with this note.
   - The intensity-weighted mean is 76.1 keV, where NaI shows one unresolved peak.
   - No L x-rays and no Auger electrons; electrons deposit locally.
4. **No return from the crystal.** A photon that reaches the crystal is tracked there by `trackPhoton` until it is absorbed or escapes, and never comes back to the lead. Iodine K x-rays escaping the crystal are not modelled, as in the spectrometer.
5. **Singles spectrum.** Each photon is tracked on its own, with no coincidence summing. Co-60 is shown as its two lines, weighted by photons per decay from the baked scheme.

## Model
- **Tracking (`trackShield`).**
  - Nearest region first: slab, wall or crystal.
  - In lead, draw a distance with μ_T = max(μ_total, μ_KN). The photon either exits the region or interacts: absorbed with probability (μ_T − μ_KN)/μ_T (K fluorescence above), otherwise Compton scattered.
  - Fluorescence photons go on a stack and are tracked in the same way.
- **Stratified emission, exact.** Every photon that can reach lead or the crystal starts inside one of two cones:
  - the forward cone that holds the slab (and therefore the crystal);
  - the backward cone that holds the wall.

  A photon outside both reaches nothing. Each cone is sampled uniformly and weighted by its solid-angle share. With the wall off, a photon in the backward cone reaches nothing, so the wall's contribution (wall on − wall off) is exactly the backward-cone spectrum with the wall on. Gate 3 uses this; there is no subtraction noise.
- **Narrow-beam prediction.** A no-lead run in the same cone, with each event weighted by exp(−μ(E₀)·x / cosθ): the chance that the same photon crosses the slab uncollided. Its net photopeak area, with σ from Σw², is the prediction. The same weights summed over all counts above 100 keV give the narrow-beam total. Buildup is the lead total divided by that.
- **HVL:** a weighted least-squares fit of ln T = −μx through the origin, with σ(ln T) = σ_T / T. HVL = ln2/μ.
- **Areas:** `netArea` from the spectrometer (window ±0.6 FWHM, close sidebands), with NaI resolution 7% at 662 keV, ∝ √E.

## Verification gates
Bracketed values come from the NumPy prototype (`stations/shield/proto.py`, 2026-12-08) and from an 8-seed scan of the TypeScript before the gate seeds were fixed. Tests print `[gateshield.N]` lines; the rows live in `src/stations/shield/gates.json`.

0. **Data check:** the Pb K edge read from the table is 88.0 keV, and μ_total > μ_KN at 662 keV. [μ_total 1.2612 /cm, μ_KN 0.6930 /cm, jump 4.023]
1. **Narrow beam:**
   - Setup: pencil beam along the axis, 662 keV, x = 0.5, 1, 2 and 3 cm, 10⁵ photons each, using the full transport code.
   - Check: the uncollided fraction lands within 4σ (binomial) of exp(−μx).
   - [Prototype: 10 seeds × 4 thicknesses, z mean 0.12, sd 0.76, max |z| 1.70]
2. **HVL:** the fit from gate 1 lands within 4σ of ln2/μ = 0.5496 cm and lies in 0.5–0.7 cm. [z mean 0.24, sd 0.65; 0.5510 ± 0.0012]
3. **Backscatter:**
   - Setup: backward cone with the wall on, 10⁶ photons at each of 662, 1173 and 1332 keV.
   - Check: the peak of the bump (5-channel running mean, 120–350 keV) lies between E′(180°) and E′(120°).
   - [Prototype: 204–208 for Cs (band 184–225), 234–238 for 1173 (210–264), 238 for 1332 (214–271); TS scan 201–209, 229–239, 239–249]
   - **Change from the plan.** The plan said "within 1 FWHM of E/(1+2E/511)". The prototype showed that with a real wall 2 cm behind the source, most returning photons scatter at 120°–160°. E′(θ) is flat there, so the bump sits about 20 keV above the 180° value for Cs and 25–30 keV above it for Co. The criterion was changed to the 120°–180° band before the test was written. It was not loosened after a failure.
4. **Buildup:**
   - Setup: forward cone of slab x, 662 keV, with x = 1 cm (1.5 × 10⁶ photons per run) and x = 2 cm (6 × 10⁵).
   - Check: the photopeak net area with lead lands within 4σ of the narrow-beam prediction. Counts above 100 keV divided by the narrow-beam total exceed 1 by more than 4σ.
   - [Prototype: peak ratio 0.94–1.06, buildup 1.37–1.64 (z 13–18). TS scan at 1 cm: peak z −2.3 to 1.5]
5. **Pb K x-ray:**
   - Setup: the x = 1 cm runs of gate 4.
   - Check: the net area at 76.1 keV exceeds 4σ with lead, has |z| < 4 without lead, and the background-subtracted centroid (55–100 keV) lies within 1 FWHM of 76.1 keV.
   - [Prototype at 10⁵: z 1.9–3.4, too weak, so the photon count was raised. TS scan at 1.5 × 10⁶: z 7.5–10.9 with lead, no lead |z| ≤ 1.8]

## UI
- **Left:** side-view SVG of the geometry to scale. Source, slab (its width follows the slider), wall (when on) and crystal.
- **Controls:**
  - Pb thickness slider from 0 to 5 cm in 0.1 steps.
  - Back-wall toggle.
  - Source buttons: Cs-137 or Co-60, defaulting to the opening card.
  - "Run" re-simulates. The spectrum also fills progressively in animation-frame batches.
- **Right:** live spectrum (log counts) with computed markers:
  - the photopeak(s);
  - the Compton edge(s);
  - the backscatter band E′(180°)–E′(120°);
  - the Pb K x-ray at 76.1 keV.
- **Readout** (all from the simulation or the baked data):
  - μ and HVL at the main line;
  - photopeak area with lead vs the narrow-beam prediction;
  - buildup;
  - Pb K x-ray net area ± σ;
  - transmission exp(−μx).
- CSS lives in `src/stations/shield/shield.css`, scoped under `.st-shield`.

## Milestones (each ends with gates green and a local commit)
1. S1: NIST Pb fetch and bake, SPEC, prototype, physics, gates 0–5.
2. S2: panel and browser check.

## Cut order
1. Co-60 option (keep Cs-137).
2. Progressive fill animation (keep a single run).

Gates are never cut.
