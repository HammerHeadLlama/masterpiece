# SPEC: nuclide-workshop station `shell` (shell-model builder)

A station on the nuclide card: solve the radial Schrödinger equation for one nucleon in the mean field of the clicked nucleus, draw the level ladder, and fill its protons and neutrons in level by level. Size M, built 2026-12-07 evening (hard stop 23:30), in parallel with four other stations. Week 2026-W50.

## Question
Why are 2, 8, 20, 28, 50, 82, 126 special? The hub's "data − SEMF" view (main SPEC gate 3) shows ridges at N = 50, 82, 126 and Z = 50, 82. This station shows where they come from: a smooth well gives shells, and the spin–orbit force moves the big gaps onto those numbers.

## Demo moment (15 s)
1. Click Pb-208 on the chart, then "Shell model" on its card.
2. Two ladders, neutrons and protons, on one energy axis: 126 neutrons and 82 protons fill exactly to a wide gap. The proton ladder sits higher because of the Coulomb term.
3. Turn spin–orbit off: the levels merge into nl shells, and the labelled gaps jump to 2, 8, 20, 40, 58, 92 (values computed, not typed).
4. Turn it back on: 1h11/2 dives into the shell below, and the gaps return to 2, 8, 20, 50, 82, 126.
5. Click Pb-209 or Bi-209: the last odd nucleon sits alone in 2g9/2 or 1h9/2, and the predicted Jπ is set next to the dataset's.

## Assumptions (decided, not asked)
1. **Potential.** Woods–Saxon with the Bohr–Mottelson global parameters (Nuclear Structure vol. I, eq. 2-181/2-182):
   - V(r) = V₀ f(r) + V_ls r₀² (l·s) (1/r) df/dr, with f = 1/(1 + exp((r − R)/a)).
   - V₀ = −(51 − 33 (N − Z)/A) MeV for neutrons and −(51 + 33 (N − Z)/A) MeV for protons.
   - R = r₀ A^{1/3}, r₀ = 1.27 fm, a = 0.67 fm, V_ls = −0.44 V₀ (so j = l + ½ goes down).
   - l·s = ½[j(j+1) − l(l+1) − ¾].
2. **Coulomb (protons).** A uniformly charged sphere of radius R and charge (Z − 1)e: inside (Z−1)e²(3 − r²/R²)/(2R), outside (Z−1)e²/r, with e² = 1.43996 MeV fm. Toggle in the UI; on by default.
3. **Constants.** ħc = 197.32698 MeV fm, m_n c² = 939.56542 MeV, m_p c² = 938.27209 MeV. No reduced-mass or recoil correction.
4. **Box.** u(0) = 0 and u(30 fm) = 0. States with E < 0 are bound; everything else is ignored. A near-threshold state in a 30 fm box moves by at most a few keV. Both solvers use the same box, so the comparison in gate 2 is unaffected.
5. **Filling.** Independent particles, levels filled in energy order, 2j + 1 per level (2(2l + 1) with spin–orbit off). No pairing, no deformation, no residual interaction. Nucleons beyond the last bound level are reported as "unbound".
6. **Jπ prediction.** The extreme single-particle model: for odd A, Jπ = j^(−1)^l of the level holding the last odd nucleon (a particle above or a hole below a closure). For even–even nuclei it predicts 0+. For odd–odd nuclei it makes no prediction, and the panel says so.
7. **Magic gaps.** On the ladder, the six largest gaps between consecutive bound levels are shaded and labelled with the number of nucleons below them. Nothing in the code knows the magic numbers.

## Model
- **Method A: Numerov shooting.** The grid is r_i = i·h. Integration starts at i₀ = ⌈√(l(l+1)/1.2)⌉, so 1 + h²q/12 ≥ 0.9 everywhere it is used, with u = r^{l+1} at i₀ − 1 and i₀. It integrates outward to 30 fm and counts sign changes. The count at E = 0 is the number of bound states for (l, j). Each state n_r is found by bisection on "node count > n_r" over [min V − 1, 0], 60 halvings.
- **Method B: finite differences.** −(ħ²/2m)u'' + [V + ħ² l(l+1)/(2mr²)] u = E u on the same box, with the 3-point stencil. This gives a symmetric tridiagonal matrix. Its eigenvalues below 0 come from Sturm-sequence bisection, at h = 0.02 and 0.01 fm, combined by Richardson extrapolation (4E_{h/2} − E_h)/3.
- **The UI** uses method A at h = 0.01 fm. Both species, about 30 levels each, solve in tens of ms.

## Verification gates
Bracketed values come from the NumPy/SciPy prototype (scratch `shell.py`, `p2.py`–`p4.py`, 2026-12-07; method B there used `scipy.linalg.eigh_tridiagonal`). Tests print `[gateshell.N]` lines. The rows are in `src/stations/shell/gates.json`.

1. **Harmonic-oscillator limit.**
   - Setup: the same Numerov solver with V = ½mω²r², ħω = 10 MeV, h = 0.005 fm, box 16 fm, l = 0…7.
   - Check 1: every level with N = 2n_r + l ≤ 6 must equal ħω(N + 3/2) within a relative error of 1e-6 [worst 7.3e-8].
   - Check 2: grouping levels by energy (within 1e-4 ħω), the occupancy Σ2(2l+1) of shell N must equal (N + 1)(N + 2) for N = 0…6. Exact.
2. **Two methods agree.**
   - Setup: Woods–Saxon with spin–orbit, for Pb-208 neutrons, Pb-208 protons (with Coulomb) and O-16 neutrons.
   - Check 1: method A and method B find the same bound levels (count and n l j labels).
   - Check 2: max |ΔE| ≤ 1e-4 MeV [8.96e-6, 7.75e-6, 2.07e-5 MeV; 29, 19, 5 levels].
3. **Magic numbers from gaps (none supplied).**
   - Pb-208 neutron well, spin–orbit on: the six largest gaps fall at exactly {2, 8, 20, 50, 82, 126} [8, 82, 2, 126, 20, 50 in size order]. 28 is weak in this one heavy well [1.71 MeV, 9th].
   - Ni-56 neutron well, spin–orbit on: the four largest gaps are exactly {2, 8, 20, 28} [2, 8, 20, 28].
   - Pb-208 neutron well, spin–orbit off: the six largest gaps are exactly {2, 8, 20, 40, 92, 138} [8, 2, 20, 92, 40, 138]. This is the "wrong" set, which is the point.
4. **Ground-state Jπ.** The single-particle prediction (spin–orbit on, each nucleus in its own well) is compared with the dataset's `jp` (parentheses stripped) for 19 odd-A nuclides one nucleon from a closure: N-15, O-15, O-17, F-17, K-39, Ca-39, Ca-41, Sc-41, Ca-49, Ni-57, Sr-87, Y-89, Zr-91, Sb-133, Sn-133, Tl-207, Pb-207, Pb-209, Bi-209. The test needs 19/19 hits [19/19].

## UI
- The panel `.st-shell` opens from the card button "Shell model" for every nuclide with A ≥ 4.
- Controls: spin–orbit on/off, Coulomb on/off.
- The SVG ladder has a shared energy axis in MeV, from the deepest level to 0.
  - Neutron ladder on the left, proton ladder on the right.
  - Each level is a bar at its computed energy, labelled n l j and 2j+1, with leader lines when labels would collide.
  - Occupied slots are filled dots, empty slots are rings.
  - The six largest gaps per ladder are shaded and tagged with the number of nucleons below them.
  - A dashed line marks the last filled level.
- Readout:
  - V₀, R, a and V_ls for each species.
  - The last neutron and last proton levels.
  - Predicted Jπ vs the dataset's Jπ.
  - The largest-gap numbers for each species, all from the solver.
- Caption: it links the gaps to the hub's shell-residual ridges.

## Milestones
1. S1 (0:45): solver (both methods), parameters, gates 1–4 green, commit.
2. S2 (1:15): panel with ladders, toggles, filling, Jπ readout; browser check on Pb-208; commit.
3. S3 (if time): polish (V(r) inset with levels, hover highlight).

## Cut order
1. V(r) inset.
2. Coulomb toggle (keep Coulomb always on for protons).
3. Proton ladder (keep neutrons).
4. Never the gates.
