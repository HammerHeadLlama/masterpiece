# SPEC: loschmidts-button

Loschmidt's Button. Size S, hard cap 4 h. Pitch #2 of the 2026-W47 drop.
Ship: Sun 2026-11-22, shown to a friend.

## Assumptions (decided, not asked; change any before milestone 1)
1. Geometry: N = 256 disks, a 16 × 16 square lattice with spacing 1.25σ centred in a hard-walled box of side L = 80σ. Picked from a prototype scan of eight (N, spacing, L) combinations because it leaves the widest gap between "the box looks full" (t ≈ 26) and "double precision can no longer undo it" (t ≈ 50–60). A 400-disk blob in a 100σ box is already marginal at 1.5 times its fill time.
2. The nudge moves every disk by ε in a random direction. A one-disk nudge is seed-noisy, because nothing happens until that disk next collides: in the prototype the same 10⁻³σ nudge left 0, 0, 4, 75 or 161 of 256 disks astray, depending on seed. One-disk "stain" mode is a stretch.
3. Three changes from the pitch:
   - "The reversal error grows at a Lyapunov rate you fit" had nothing to be checked against. Gate 10 replaces it with three checks that can fail.
   - Energy tolerance tightened from 1e-10 to 1e-12.
   - Poincaré recurrence of the microstate is unobservable even at N = 4. The stretch is macrostate recurrence against Kac's lemma.
4. Deploy like uv-catastrophe: static build into /docs/loschmidts-button, Pages serving main:/docs, Vite base './'.
5. Event-driven dynamics, so there is no timestep and no timestep bound.
6. (Added 2026-11-27, after M4.) Velocity and nudge directions are drawn by rejection from the unit disk and normalised with √, not as (cos θ, sin θ). Math.cos and Math.sin are implementation-approximated: Node 24 and Chromium 156 disagreed by one ulp on 19 of the 512 blob velocity components, and chaos turned that into a different run. With only + − × ÷ and √ (IEEE, correctly rounded in every engine) a seed gives the same bits in Node, the browser and the GIF. The direction is still uniform in [0, 2π).

## Goal and demo moment
A gas spreads out of a tight blob and its entropy rises. Press Reverse and every velocity flips: the gas un-mixes, entropy falls, and the lattice re-forms. Wait longer before pressing, or nudge the disks by a thousandth of a diameter at the reversal, and it never comes home.

What the demo has to make clear: Loschmidt was right that the mechanics is reversible, and the entropy-lowering state is real. It is also exponentially fragile. Each extra collision per disk costs about 2.5 decimal digits of precision [prototype: 0.39 collisions per disk per decade of ε], so the reversed state has to be prepared to a precision that runs out. Roundoff in the last bit of a float64 stands in for the rest of the universe. The nudge selector is there so nobody leaves thinking irreversibility is an IEEE 754 artefact.

10-second README GIF, seed 1: the blob spreads to t = 32 and S climbs to its plateau. Reverse: the entropy curve retraces its own mirror image down to ln 4 and the 16 × 16 lattice snaps back. Then the same run with a 10⁻³σ nudge: the curve peels off the mirror image, the disks heat-map from grey to red, and a smeared cloud arrives instead of a lattice.

## Model
Units: disk diameter σ = 1, mass m = 1, initial speed v₀ = 1. Time unit σ/v₀. kT ≡ E/N = m⟨v²⟩/2 (two quadratic degrees of freedom per disk), so kT = 0.5.

Geometry. Box [0, L]², L = 80. Centres live in [σ/2, L − σ/2]², side W = L − σ = 79. Packing fraction η = Nπσ²/(4L²) = π/100 = 0.031416.

Initial conditions (seeded mulberry32; seed is a URL parameter).
- Blob: x, y = 30.625 + 1.25k, k = 0…15. Every disk has speed v₀ and a direction uniform in [0, 2π).
- Equilibrium (gates only): random sequential placement of 256 non-overlapping disks, same velocities, then relax for 10 collisions per disk.

Free flight between events. For a pair, Δr = r_j − r_i, Δv = v_j − v_i, b = Δr·Δv, c = |Δr|² − σ², D = b² − |Δv|²c.
- They collide iff b < 0 and D > 0, after τ = c / (−b + √D), clamped to τ ≥ 0.
- Use that form, never (−b − √D)/|Δv|². The textbook root subtracts two nearly equal numbers when the disks are almost touching, which is exactly the situation right after a reversal. The clamp matters because roundoff leaves touching pairs with c ≈ −1e-13; an approaching pair with c < 0 collides now.
- Collision, equal masses: n̂ = Δr/|Δr|, q = Δv·n̂, then v_i += q n̂ and v_j −= q n̂. Normalise by the actual |Δr|, not by σ, so n̂ is a unit vector to roundoff and energy is conserved to roundoff whatever the contact error.
- Wall: τ = (L − σ/2 − x)/vx for vx > 0, (σ/2 − x)/vx for vx < 0, same in y, clamped to ≥ 0. Flip that component and add 2m|v_n| to the wall-impulse counter.

Numerical method: event-driven molecular dynamics. A time-stepped integrator would add truncation error of order Δtᵖ, which would swamp roundoff and turn the reversal horizon into a statement about the integrator. With exact free flight and exact collision times the only error is the last bit of each float, so the horizon measures the gas.

Event bookkeeping, sized for N = 256 (no heap, no cell lists):
- T[i][j] is the predicted absolute collision time of pair (i, j), +∞ if none. tw[i] is disk i's next wall time. best[i] = min_j T[i][j] with its partner.
- Next event = min over i of min(best[i], tw[i]): an O(N) scan.
- At an event, advance every disk to the event time (x += v·dt), resolve it, then recompute row and column of each disk involved and tw. For any other disk k: if the new T[k][d] beats best[k], take it; if best[k]'s partner was a disk involved, rescan row k. Predictions for untouched pairs stay valid and are never recomputed.

State mutates only at events and at a reversal. This is a hard rule:
- runUntil(t) resolves every event with time ≤ t and leaves the state at the last event. It does not advance positions to t.
- Rendering, snapshots and every observable read positions as x + v·(t − t_state) into a scratch buffer.
- Reason: an extra x += v·dt per frame changes the roundoff pattern, and chaos amplifies that. The outcome of a long reversal would then depend on frame rate, and the GIF frames (each rendered from scratch at ?t=…) would disagree with each other.
- reverseAt(t_r): advance the state to t_r, negate every velocity, rebuild all predictions. t_r is quantised to the snapshot grid.

Nudge at the reversal: after negating velocities, each disk moves by ε along a direction from a separate seeded stream, then predictions are rebuilt. ε = 0 means roundoff is the only perturbation.

Recorder. Forward path: positions every Δt_snap = 0.25 (pure reads). Return path at return time s, compared with the forward snapshot at t_r − s:
- e_i(s) = |r_i^return(s) − r_i^forward(t_r − s)|, Δ(s) = √(mean_i e_i²), in units of σ.
- Horizon s* = first s with Δ > 0.1σ, by log-linear interpolation between samples.
- Home count at s = t_r: disks with e_i < σ/2.
- Per-disk partner sequence (collision partners in order, −1 for a wall). A perfect return reads each disk's forward sequence backwards.

Observables and the analytic results the code must reproduce:
- Collisions per disk c = 2 × (pair collisions)/N. This is the clock on every readout.
- Coarse-grained entropy S = −Σ p_k ln p_k over M = 8 × 8 equal cells of the centre square, p_k = n_k/N. The blob puts exactly 64 disks in each of the four central cells, so S(0) = ln 4 exactly.
- Ideal plateau: S_ideal(N, M) = −M Σ_{k=1}^{N} Binom(k; N, 1/M) (k/N) ln(k/N), the exact mean of the plug-in estimator for independent uniform points. S_ideal(256, 64) = 4.0278. The first-order formula ln M − (M − 1)/(2N) = 4.0358 is not good enough at 4 disks per cell.
- Hard disks sit above the ideal plateau. Cell-count variance scales with S₀ = kT(∂n/∂P)_T = 1/(Z + η dZ/dη) = 0.8807, so the shift is (1 − S₀)(M − 1)/(2N) = +0.0147, giving 4.0425.
- Velocity relaxation: κ = ⟨v⁴⟩/⟨v²⟩² starts at exactly 1 and relaxes to 2N/(N + 1) = 1.99222. Microcanonical: velocities are uniform on a (2N − 1)-sphere, so |v_i|²/Σ|v|² is Beta(1, N − 1). The N → ∞ limit is 2, the 2D Maxwell–Boltzmann value.
- Enskog collision frequency per disk: ν_E = 2 (N − 1)/W² · σ χ √(π kT/m) · f_w, with χ = (1 − 7η/16)/(1 − η)² = 1.05127 (Henderson) and f_w = 1 − 4σ/(πW) + σ²/(πW²) = 0.98393. ν_E = 0.10594, mean free time 9.44. f_w is the wall correction: two uniform points in a square of side W have pair-distance density (2r/W²)(π − 4r/W + r²/W²), not 2πr/W².
- Equation of state from the wall: P = (wall impulse)/(Δt · 4W), Z = PW²/(NkT). Virial theorem for hard disks: Z = 1 + 2ηχ = 1.06605.
- Sensitivity law: Δ grows as e^{λt}, so the time a reversal survives a nudge ε is s*(ε) = ln(δ_c/ε)/λ + const. s* is linear in ln(1/ε). In equilibrium the reversed trajectory is as typical as the forward one, so the slope is the same for running forward and for un-running.
- Low-density kinetic theory for λ exists (van Zon, van Beijeren, Dellago, arXiv:chao-dyn/9710020), but it is an expansion valid at much lower density than η = 0.03. No gate uses it.

## Verification gates
Vitest. Values in brackets are what an independent NumPy prototype of this model (brute-force event search) measured on 2026-11-20; the tolerances sit outside them. JS and NumPy are both IEEE-754 binary64 but order operations differently, so chaotic quantities agree in scale, not digit for digit. Never loosen a tolerance to pass. Whole suite under 90 s.

- Gate 0: `npm run build` and `npm test` succeed; the dev server renders the page with no console errors.
- Gate 1, two-body and wall analytics, each to 1e-12:
  - Head-on, L = 30: A at (10, 15) with v = (1, 0), B at (20, 15) with v = (−1, 0). They collide at t = 4.5 and swap velocities; at t = 5, A is at x = 14 and B at x = 16.
  - Glancing, same box, A as before, B at rest at (20, 15 + 1/√2): contact at t = 10 − 1/√2. Afterwards v_A = (0.5, −0.5), v_B = (0.5, 0.5), and v_A·v_B = 0.
  - One disk, L = 11, start (3, 4), v = (1, 0.5): after 6 wall hits it is back at (3, 4) with v = (1, 0.5) at t = 40.
- Gate 2, conservation and integrity: blob seeds 1–3 to t = 240, sampled every 1.
  - |E/E₀ − 1| < 1e-12 [≤ 2.2e-16 after 4,300 collisions; ≤ 8.9e-16 after 26,880].
  - Smallest pair gap > −1e-9σ [−3.2e-13 in the equilibrium runs]. Every centre inside [σ/2 − 1e-9, L − σ/2 + 1e-9].
  - Event times never decrease.
- Gate 3, determinism: SHA-256 over the bytes of (x, y, vx, vy, t_state).
  - Same seed, two runs to t = 100: identical hash.
  - One runUntil(100) against 1,000 calls of runUntil in steps of 0.1 with a position read after each: identical hash.
- Gates 4–7 share one equilibrium run per seed (seeds 1–3): relax 10 collisions per disk, then measure over 200 collisions per disk, sampling once per collision per disk.
- Gate 4, Enskog: measured ν within 3% of ν_E computed from the run's own kT [+1.1%, −0.1%, −0.2%].
- Gate 5, equation of state: Z within 2% of 1 + 2ηχ [+0.1%, −0.1%, +0.1%].
- Gate 6, velocity relaxation: κ = 1 to 1e-12 at t = 0; the mean of κ over the 200 samples is within 0.05 of 2N/(N + 1) [1.981, 1.980, 1.984 against 1.992].
- Gate 7, entropy:
  - S_ideal: returns 0 for N = 1; S_ideal(256, 64) agrees with the mean plug-in entropy of 20,000 seeded multinomial samples to 0.002 [exact sum 4.0278].
  - Blob: S(0) = ln 4 to 1e-12.
  - Equilibrium: 0 < S̄ − S_ideal < 0.03 [+0.0143, +0.0130, +0.0125; excluded-volume prediction +0.0147].
  - Blob seeds 1–3: mean S over t in [100, 240] within 0.06 of S_ideal [+0.014, +0.004, +0.029].
- Gate 8, the reversal works (blob seeds 1–3, no nudge):
  - t_r = 20: final Δ < 1e-5σ [3.1e-9, 7.2e-9, 4.0e-9]; all 256 partner sequences are exact reversals [256/256 on each seed]; S returns to ln 4 to 1e-12.
  - t_r = 32: S(32) > S_ideal − 0.1, so the box does look full [within 0.02 of S_ideal]; final Δ < 1e-2σ [2.4e-7 to 4.7e-5 over five seeds]; 256 of 256 disks home.
- Gate 9, the reversal fails (blob seeds 1–3):
  - t_r = 32 with ε = 1e-3: final Δ > 1σ [5.4 to 9.2] and fewer than 64 disks home [9 to 21].
  - t_r = 150 with no nudge: final Δ > 5σ [29.4 to 30.2], fewer than 13 disks home [0], and S at the end above S_ideal − 0.15 [−0.009 to +0.010]. Energy still within 1e-12.
- Gate 10, sensitivity law (16 equilibrium seeds, ε in {1e-10, 1e-8, 1e-6, 1e-4}, the same nudge directions for every ε within a seed, samples every 1):
  - Forward: twin of the state with the nudge applied; t*(ε) = first time the twins are more than 0.1σ apart (RMS). Run at most 60.
  - Backward: run 80, reverse with the nudge, s*(ε) against the forward snapshots. Also ε = 0.
  - (a) Seed-mean t* and s* are each linear in ln(1/ε) with R² > 0.99 [0.9998, 0.9986].
  - (b) Backward slope / forward slope within 20% of 1 [1.001 over 16 seeds; 1.04 and 0.96 on the two halves; bootstrap s.d. 0.06]. Un-running the film is exactly as unstable as running it.
  - (c) The ε = 0 seed-mean horizon is within 15% of the backward fit extrapolated to ε = 2⁻⁴⁶σ = 1.42e-14σ, one ulp of a position near x = 64σ [47.2 against 47.5; equivalent nudge 1.7e-14σ]. The simulation's only error source is the last bit.
  - Log the slope as time per decade and collisions per disk per decade [3.70 and 0.393]. The README and the UI quote the logged number.

## UI and controls
Left: the box, a square canvas at 7 px per σ. Forward path: disks in one neutral colour. Return path: each disk coloured by log₁₀ e_i from −14 (grey) to 0 (red).

Right, stacked:
- Entropy S against elapsed time. Dashed lines at ln 4 and at S_ideal. A vertical marker at the reversal. After the reversal, a faint mirror image of the forward curve, S_fwd(t_r − s): a perfect reversal runs along it.
- log₁₀ Δ against return time s, axis −15 to +2, a line at 0.1σ, and a live straight-line fit over 1e-9 < Δ < 1e-2.

Controls: Reverse (large, disabled once pressed), Reset, Pause, nudge selector {none, 10⁻¹², 10⁻⁹, 10⁻⁶, 10⁻³}σ, speed 2–40 time units per second (default 8), seed. The run pauses itself when s = t_r and at t = 400 if Reverse was never pressed.

Readouts, all from the simulation: t, collisions per disk, |E/E₀ − 1|, S, κ, Δ, fitted digits lost per collision per disk, and at the end "N of 256 disks home".

URL parameters ?seed=&tr=&kick=&t= render the state at elapsed time t deterministically (t > tr means return time s = t − tr). The GIF script uses these.

Frame loop: each animation frame advances the target time by speed/60, never by measured wall-clock time.

## Stack and file layout
TypeScript + Vite + Canvas 2D, Vitest, no runtime dependencies. Same toolchain versions as builds/uv-catastrophe (typescript 5.9.3, vite 8.3.5, vitest 5.0.5). SHA-256 from Web Crypto (globalThis.crypto in Node 22 and in the browser).

```
builds/loschmidts-button/
  SPEC.md  README.md  package.json  tsconfig.json  vite.config.ts  index.html  .gitignore
  src/
    prng.ts          mulberry32
    gas.ts           state, prediction, step, runUntil, positionsAt, reverseAt, nudge
    setup.ts         blob and equilibrium initial conditions
    observables.ts   entropy, S_ideal, κ, ν_E, Z, χ
    reversal.ts      recorder, e_i, Δ, horizon, home count, partner sequences
    draw.ts          box and the two plots
    main.ts          controls, frame loop, URL parameters
  tests/
    twobody.test.ts       Gate 1
    integrity.test.ts     Gates 2–3
    statmech.test.ts      Gates 4–7
    reversal.test.ts      Gates 8–9
    sensitivity.test.ts   Gate 10
  scripts/
    gate-table.mjs   README gate table from the test log (copy the uv-catastrophe one into this build and adapt it)
    make_gif.py      headless-Chrome frames from ?t=… (same)
```
Vite outDir: ../../docs/loschmidts-button, base './'.

## Milestones
Each ends with its gates green and one local commit.
1. Engine (80 min): scaffold, prng, gas, setup. Gates 0–3.
2. Stat mech (40 min): observables. Gates 4–7.
3. Reversal (45 min): recorder, nudge, horizons. Gates 8–10.
4. UI (55 min): box, both plots, controls, readouts, URL parameters. Gate 0 again in the browser.
5. Ship prep (20 min): production build into docs/, README with GIF and gate table, root README line, LOG.md line.

At 4 h, stop. Cut order if short: the live fit readout, then the mirror-image curve, then error colouring. The Reverse button, the entropy plot and the nudge selector are the demo and do not get cut.

## Out of scope
- Unequal masses, soft potentials, periodic boundaries, 3D.
- Heaps, cell lists, N above 256.
- Exactly reversible (integer or rational) arithmetic.
- A speed histogram against Maxwell–Boltzmann. κ carries that check.
- Stretch, after ship: one-disk nudge on the next disk to collide, to watch the error front spread.
- Stretch, after ship: Kac's lemma. Sample "all N disks in the left half" every τ; the mean return time is τ/μ, with μ → 2⁻ᴺ in the dilute limit: 16 samples at N = 4, 1,024 at N = 10, about 10⁷⁷ at N = 256.

## Ship
- Deploy: `npm run build` writes docs/loschmidts-button; Daniel pushes. Pages already serves main:/docs, so the URL is https://hammerheadllama.github.io/masterpiece/loschmidts-button/.
- README.md in the build folder: one paragraph, the GIF, the gate table with measured values from the test run.
- Ship date: Sunday 2026-11-22.
- Person: a friend. Let them press Reverse at t ≈ 32 first, then again after waiting to t ≈ 150, then with the 10⁻³ nudge. Say nothing until they ask why.
- LOG.md: one line at ship.
