# SPEC: nuclide-workshop station `isomer` (nuclear isomers and the Weisskopf estimate)

A station on the Co-60, Cs-137, Ba-133 and Tc-99 cards. It answers the "isomer physics beyond Co-60m on the card" item that the main SPEC left out of scope. Built 2026-12-08. All isomer data comes from the committed raw CSVs through `scripts/bake.mjs` (`schemes.json` → `isomers`); nothing new is downloaded.

## Question
Most excited nuclear states decay in picoseconds. Why does Ba-137m wait 2.55 minutes and Tc-99m six hours?

## Demo moment (15 s)
1. Cs-137 card → "Isomers". The plot shows log T½ against Eγ, with Weisskopf lines for E1–E4 and M1–M4 (A = 137), and the four isomers as points.
2. The Ba-137m point sits on the M4 line: hindrance log₁₀F ≈ −0.3, computed. A big spin change (11/2⁻ → 3/2⁺, ΔJ = 4, parity change) at modest energy is what makes it wait.
3. Press "Decay a sample": 10⁴ nuclei decay live. The population curve falls with the fitted T½ next to 153.12 s, and γ and conversion-electron counts give e⁻/γ next to α = 0.1124.
4. Switch to Tc-99m: a 2.17 keV E3 step (α = 1.4 × 10¹⁰, essentially never a photon) feeds the 140.5 keV line; photons per decay from the Monte Carlo sit next to 0.89.

## Assumptions (decided, not asked)
1. Weisskopf single-particle estimate with R = 1.2 A^⅓ fm and the standard statistical factor; the magnetic rate uses the usual (ħ/m_p c R)² · 10 factor (Blatt and Weisskopf). The lowest multipole of a mixed transition ("M3+(E4)") is the one compared.
2. T½,γ (partial γ half-life of a transition) = T½ / (photons per decay). Photons per decay = I_γ / I_feed for Ba-137m (I_feed = 94.7% from the Cs-137 β⁻ branch); for the parent isomers the γ intensity is per 100 decays of the isomer itself, so it is I_γ / 100.
3. α values are the dataset's total conversion coefficients; no attempt to recompute them.
4. Non-IT branches of parent isomers (β⁻ of Tc-99m, 0.0037%; β⁻ of Co-60m, 0.25%; EC of Ba-133m, 0.0104%) are counted as "other" and emit nothing in the Monte Carlo.

## Model
- Weisskopf rate (s⁻¹): λ(EL) = 8π(L+1) / (L[(2L+1)!!]²) · (α_fs ħc) / ħ · (E/ħc)^(2L+1) · (3/(L+3))² R^(2L); λ(ML) = λ(EL) · 10 (ħ/(m_p c R))². Computed in `weisskopfRate`; no copied coefficients.
- Hindrance F = T½,γ / T½,W; log₁₀F < 0 means faster than the single-particle estimate.
- α from intensities (Ba-137m): I_γ / I_feed = 1/(1+α), so α = I_feed/I_γ − 1 with first-order errors from both quoted uncertainties.
- Exact-event Monte Carlo (`IsomerMC`): each nucleus draws t = −τ ln u (u from `nextOpen`, IEEE-exact integer RNG), then a branch weighted by I(1+α) over the isomer's own transitions plus (1 − itFrac)·100 for non-IT decay; each transition emits a photon with probability 1/(1+α), otherwise a conversion electron, and the walk continues through the levels below the isomer.
- Half-life fit: exponential maximum likelihood T̂ = ln2 · mean(t), σ = T̂/√N.

## Verification gates
Bracketed values are from the NumPy prototype (`stations/isomer/proto.py`, 2026-12-08, 200 repeats where stated). Tests print `[gateisomer.N]` lines; rows live in `src/stations/isomer/gates.json`.

1. **Weisskopf formula vs textbook coefficients:** E1–E4, M1–M4 on a grid A ∈ {20, 60, 137, 238}, E ∈ {0.05, 0.5, 2} MeV. Worst deviation ≤ 7%. [worst 6.3%, M3: formula 15.0 vs textbook 16; ratios E1 1.025, E2 0.997, E3 0.997, E4 0.969, M1 0.999, M2 0.998, M3 0.937, M4 0.991.] The plan said 5%; the prototype showed the textbook's 2-figure M3 coefficient is 6.3% off the formula, so the tolerance was set to 7% before the test was written.
2. **α of Ba-137m from intensities** within 2σ of the quoted 0.1124. [0.1128 ± 0.0035, z = 0.12]
3. **Monte Carlo Ba-137m:** 10⁵ nuclei, seed 1371. Fitted T½ within 4σ of 153.12 s; e⁻/γ within 4σ of α. [200 repeats: z(T½) mean 0.03 sd 1.00; z(ratio) mean 0.12 sd 1.06]
4. **Tc-99m branching:** 10⁶ nuclei, seed 9943. 140.5 keV photons per decay within 4σ (binomial) of the model 0.8902 and within 1σ of the dataset 0.89 ± 0.04. [z mean 0.11 sd 0.99]
5. **M4 isomers near the Weisskopf line:** log₁₀F in (−1, 2) for Ba-137m (662 keV M4) and Tc-99m (142.6 keV M4). [−0.30, −0.82; for reference Co-60m M3 −0.44, Ba-133m M4 −0.08, Tc-99m 2.17 keV E3 +1.53]

## UI
- Left: SVG plot of log₁₀ T½,γ against Eγ (log axis, 10 keV–3 MeV) for the chosen card's A. Weisskopf lines E1–E4 solid, M1–M4 dashed, labelled at the edge. Isomer transitions as points; the chosen one highlighted, hover shows log₁₀F.
- Right top: level sketch of the chosen isomer: isomer level, levels below, Jπ, transition arrows with E, multipolarity and α.
- Right bottom: "Decay a sample" (10⁴ nuclei): population curve N(t) against the exponential, live γ and e⁻ counts.
- Isomer picker (four buttons) defaults to the isomer of the opening card.
- Readout (all computed): T½, T½,γ, T½,W, log₁₀F, α (data) and α from intensities where defined, ΔJ and parity change, Monte Carlo T½ ± σ and e⁻/γ.
- CSS in `src/stations/isomer/isomer.css`, scoped under `.st-isomer`.

## Milestones (each ends with gates green and a local commit)
1. I1: SPEC, bake extension, physics module, gates 1–5.
2. I2: panel with plot, level sketch, decay Monte Carlo and readout; browser check.

## Cut order
1. Population-curve animation (keep the final counts and fit).
2. Hover detail on plot points.
Gates are never cut.
