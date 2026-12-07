# SPEC: Bateman lab (decay-chain dice), station `bateman`

A station of nuclide-workshop. Size S, hard cap 2.5 h (deadline 23:30, 2026-12-07). Code lives in `src/stations/bateman/`, tests in `tests/stations/bateman.test.ts`, gate rows in `src/stations/bateman/gates.json`.

## Question
If every nucleus decays at random, why does a lump of uranium ore behave so predictably, and why does every daughter in the chain end up with the same activity as U-238?

## Demo moment (15 s)
1. Click U-238 on the chart, then "Decay dice" on the card.
2. 1000 nuclei roll their dice down all 14 steps of the chain. The dots (Monte-Carlo decays per time bin, with √n error bars) sit on the Bateman curves across 24 decades of time, from 164 µs Po-214 to 4.5 Gyr U-238.
3. Past about 10⁶ years every daughter's activity curve has merged into U-238's line: secular equilibrium. The table shows A_i/A_U-238 → 1.000.
4. Press "Roll again" (new seed) and the dots jump about inside their error bars; drop N₀ to 100 and the bars grow by √10.

## Model
- **Chain.** `chain()` from `src/physics/chains.ts` (follows `decay_1` only; branchings such as Bi-214's 0.02% α are ignored, as on the hub). Members m = 1..M with λ_m = ln2 / t½. The end member is stable (λ = 0). If the chain stops early (unfollowable mode or unknown t½), the last followed member is treated as the end and holds its atoms; the UI says so.
- **Analytic (Bateman).** N_n(t) = N₀ · (λ₁⋯λ_{n−1}) · (−1)^{n−1} · f[λ₁, …, λ_n], the divided difference of f(x) = e^{−xt}. This equals the textbook sum Σ_i e^{−λ_i t}/∏_{j≠i}(λ_j − λ_i), but the textbook sum loses every digit when λ's are close or when t ≪ 1/λ of the slow members (terms of order 1 cancel to 1e-200). The divided differences are computed on sorted λ's:
  - spread (x_j − x_i)·t > 8: recursion f[x_i..x_j] = (f[x_{i+1}..x_j] − f[x_i..x_{j−1}]) / (x_j − x_i);
  - spread ≤ 8 (a cluster, including exactly equal λ's): the series f[x_i..x_j] = e^{−x_i t} t^k Σ_{m≥0} (−1)^{k+m} h_m(u)/(k+m)!, u_l = (x_l − x_i)·t ∈ [0, 8], h_m the complete homogeneous symmetric polynomial, summed until terms < 1e-18 of the sum.
  - Activity A_n = λ_n N_n. Decays of member n up to t: D_n(t) = N₀ − Σ_{k≤n} N_k(t) (everything that has passed member n).
- **Independent stiff solver.** Radau IIA (3-stage, order 5, L-stable) on dN/dt = A·N with A lower-bidiagonal. Because A is bidiagonal the stage equations are solved species by species with one 3×3 solve each. Steps: h = r·t with r = 0.001, starting at t₀ = 1e-8/λ_max; the last step is cut to land on each output time.
- **Monte Carlo (the dice).** Exact event sampling: nucleus j draws a lifetime τ = −ln(u)/λ_m for each member it passes through (xoshiro128**, `src/physics/rng.ts`). Its arrival and departure times at each member are cumulative sums. This is the "roll a die every tick" process with the tick taken to zero, so it is exact for every half-life at once (164 µs and 4.5 Gyr in one run) and needs no time step.
  - Atoms N_n(t) at a time = nuclei with arrival ≤ t < departure at member n.
  - Decays per log-time bin [t_a, t_b) = departures from member n in the bin. Displayed activity = decays / (t_b − t_a), error bar √(decays)/(t_b − t_a).
- **Time axis.** Logarithmic, 10^{−7}…10^{18.5} s (clipped to the chain's own range: from 0.01·t½_min to 20·t½_max), 6 bins per decade.
- **Secular equilibrium.** When λ₁ ≪ every other λ, A_n/A₁ → ∏_{k=2..n} λ_k/(λ_k − λ₁) ≈ 1. For U-238 at 10⁸ y this is 1 + 7.2e-5 at worst (U-234).

## Assumptions (decided, not asked)
1. Only `decay_1` is followed; branching ratios are ignored (same as the hub chain stepper).
2. N₀ choices 100, 1000, 10⁴, 10⁵ (default 1000). The chain can be cut to its first k members (k ≥ 2); the cut member is then the absorbing end.
3. Activity is plotted relative to A₁(0) = λ₁N₀ on a log y axis down to 10⁻⁶ (daughter activities ≥ that are what a student can see).
4. Relative-accuracy gates use cells where the activity is ≥ 1e-12·A₁(0). Below that, Radau's start-up error on tiny early-time values (t ≪ every 1/λ) dominates; these are 6 decades below the plot floor.
5. Prototype: NumPy 2.5.4 + mpmath 1.3.0 (600 digits), scratch dir, not in the repo.

## Verification gates
Bracketed values were measured on the Python prototype (2026-12-07). Tolerances sit outside them. Tests print `[gatebateman.N]` lines.

1. **Analytic vs stiff solver.** U-238, U-235, Th-232 chains, 60 log times 1e-8…10^{18.5} s, all members with A_n ≥ 1e-12·A₁(0): max |N_dd − N_radau|/N_dd ≤ 1e-9 [5.1e-13, 2.6e-13, 2.0e-13]. (The divided differences themselves matched 600-digit mpmath to ≤ 5.4e-15 [threshold 8].)
2. **Monte-Carlo mean vs Bateman.** N₀ = 1000, 400 seeds, U-238 and Th-232 chains, 49 log times 1e-6…1e18 s. Cells with S·N₀·p ≥ 20 and S·N₀·(1−p) ≥ 20:
   - atoms: binomial z = (mean − N₀p)/√(N₀p(1−p)/S), every |z| < 4 [max 2.20, 1.29];
   - decays per bin: z with Poisson variance, every |z| < 4 [max 1.88, 1.69];
   - χ²/dof < 1.5 over the parent's decays per bin (disjoint bins, independent Poisson cells).
   - *Revised during B1 (21:10).* The first draft took χ²/dof over all atom and decay cells [0.74, 0.69; 0.36, 0.61 on NumPy's RNG]. That is not a χ²:
     - atoms are cumulative counts, correlated across time;
     - daughters in equilibrium repeat the parent's decay count (the same nuclei);
     - parent and end atoms are exact complements.
     
     So one draw counts 10–14 times. With the TS xoshiro seeds 1–400 it gave 1.42 (U-238 atoms) and 1.67 (Th-232), with every |z| < 2.8. The tolerance is unchanged; only the cells were corrected.
3. **Conservation.** MC: Σ_n N_n(t) = N₀ exactly at every time and seed [true]. Analytic: |Σ_n N_n/N₀ − 1| ≤ 1e-12 at every time [≤ 4.4e-16].
4. **Equal and near-equal λ.** Four members with λ = 1 s⁻¹ exactly, then stable: N_k = N₀ (t^k/k!) e^{−t}, max rel ≤ 1e-12 [9.7e-14]. λ = 1, 1+δ, 1+2δ, 1+3δ for δ = 1e-12, 1e-8, 1e-4, 1e-2: finite everywhere and vs Radau ≤ 1e-9 [≤ 1.9e-11].
5. **Secular equilibrium.** U-238 chain at t = 10⁸ y: analytic A_n/A₁ vs ∏ λ_k/(λ_k − λ₁) ≤ 1e-9 relative [6.7e-16], and max |A_n/A₁ − 1| < 1e-4 [7.2e-5]. MC (N₀ = 10⁵, seed 238): in the bin starting at 10¹⁶ s, every member's decay count vs U-238's is within 4σ of the analytic ratio, σ from Poisson on both [n/a].

## UI
- Controls: N₀ (100 / 1000 / 10⁴ / 10⁵), chain length (2…M), view (activity / atoms), "Roll again" (new seed, shown), and a time slider (log t) with a playhead line.
- Plot (canvas): log t on x with year/day/s ticks, one colour per member; solid lines = Bateman; dots with √n bars = MC.
- Table at the playhead: member, t½, Bateman N, MC N, activity ratio A_n/A₁ (Bateman and MC). A secular-equilibrium badge lights when every ratio is within 1% of 1.
- Caption with the numbers of the current run (all computed).
- CSS in `src/stations/bateman/bateman.css`, scoped under `.st-bateman`.

## Milestones (each ends gates green + local commit)
1. B1 (0:45): SPEC; physics (`bateman.ts`, `radau.ts`, `dice.ts`) and gates 1–5.
2. B2 (1:30): panel (plot, controls, table, caption), browser check on U-238.
3. B3 (2:00): polish, progress note, final report.

Cut order: playhead table → atoms view → chain-length control. Never gates.

## Shared changes needed
None planned.
