# Aquifer — Reproducible Scientific Validation & Experimental Results

All tables in this document are reproduced directly from the bundled normalized datasets and original raw sources via:

```bash
python3 scripts/run_validation_experiments.py --dataset1 /path/to/Dataset1.csv
npm test
```

Structured machine-readable output from the earlier experimental validation snapshot is stored in [`src/data/validation_experiments.json`](src/data/validation_experiments.json). Where bundled registry snapshots have since expanded (notably the national USGS WQX 3.0 extract: **6,300 wells / 11,096 measurements** vs the earlier 3-state experimental snapshot of `1,997` wells / `2,899` tests), both current bundled counts and historical experimental snapshot counts are explicitly distinguished below.

---

## 1. Scope, Benchmark Definitions & Epistemic Boundaries

- **What spatial optimization measures**: Historical potential straight-line geographic coverage of distinct measured high-arsenic well records (`> T_demand`) by selected lower-arsenic candidate records (`<= T_cand`), using exact Haversine distance (`R = 6,371,000 m`), 3D Cartesian grid indexing, and deterministic ascending `source_id` tie-breaking.
- **What it does NOT establish**: Actual households served, people saved, reductions in arsenic exposure, walking distance, physical accessibility, ownership/sharing permission, or current drinking-water safety.
- **Exact optimality reference (`OPT`)**: Computed via HiGHS mixed-integer linear programming (`scipy.optimize.milp`, zero relative gap) over the exact maximum-coverage bipartite graph (active candidates deduplicated by identical coverage sets; exact equivalence).
- **Competitor baselines**:
  - **Greedy Maximum Coverage**: Aquifer's production overlap-aware submodular greedy selector (`src/engine/greedyCoverage.ts`).
  - **Dispersed Density `NMS(R)` / `NMS(2R)`**: Non-maximum suppression density ranking — iteratively selects the highest-degree candidate at least `R` or `2R` meters from all previously selected candidates (`2R` guarantees zero overlap).
  - **Farthest-Point (`k`-center)**: Seeded at the highest-degree active candidate, iteratively adds the active candidate maximizing minimum distance to already-selected candidates.
  - **Naive Density**: Top-`k` candidates by individual neighbor count (ignoring overlap).
  - **Analytical Random**: Exact expected coverage without replacement, `Σ_i [1 - C(N - d_i, k) / C(N, k)]`.
- **Censoring & detection-limit rule**: Non-detects (`< DL`, `ND`) preserve original qualifiers, original measured values/units, and positive detection limits without zero substitution. Observations with missing/zero DL or `DL > T` are classified as `indeterminate` and excluded from exceedance denominators, optimization pools, and temporal crossings. Temporal crossings count **transitions between consecutive determinate observations** (excluding indeterminate non-detects).

---

## 2. Raw Data Sources, Retention & Applicability (16-Dataset Registry + France ADES)

| Dataset | Raw Source & License | Raw → Retained | Method & Censoring | Spatial Optimization Applicability |
|---|---|---:|---|---|
| **Araihazar Lab** | HydroShare `8e1373d8...` (`Dataset2.csv`), **CC BY 4.0** | 6,605 → **6,595** wells (10 missing coord excluded; 6,561 unique exact coords) | Lab assay (`ppb`, 1:1 `µg/L`) | **Enabled** (dense village survey) |
| **Araihazar Extended Field-Kit** | HydroShare `48e779d1...` (Knappett et al. 2024), **CC BY 4.0** | **46,976** retained field-kit observations | Historical categorical field-kit screening (`0` & `999` indeterminate; no dates) | **Disabled** (category-only screening archive; union summary enabled) |
| **Northern Punjab, Pakistan** | EarthChem 2724 (`2724-3...v2.xlsx`), **CC-BY-SA-4.0** | 20,578 → **20,575** records (3 missing coords excluded; positional join, 0 mismatches; 19,672 unique exact coords; 983 repeated collector names at differing coords) | ITS Arsenic Econo Quick **categorical field-kit bins** (`0–1,000 µg/L`; `0` ≠ proven absence; no dates) | **Enabled** (dense 215-village screening; clearly labeled field-kit only) |
| **Mandari Village, Bangladesh** | BGS/DPHE Tech Report `WC/00/19`, **BGS/DPHE attribution** | 236 → **236** boreholes (226 unique exact coords) | ICP-AES lab (`25` `<30 µg/L` censored, DL = 30 µg/L) + Arsenator | **Enabled at 50 µg/L only** (`0` determinate `<=10 µg/L` candidates due to `DL=30`) |
| **BGS National Bangladesh** | BGS/DPHE Tech Report `WC/00/19`, **BGS/DPHE attribution** | 3,534 → **3,534** boreholes (61 districts) | ICP-AES / AFS lab (`1,105` censored: `994` `<0.5`, `111` `<6 µg/L`) | **Disabled** (median spacing **2,957 m**; only 7.6% within 100 m) |
| **BGS Special Study Areas** | BGS/DPHE Tech Report `WC/00/19`, **BGS/DPHE attribution** | 271 samples → **270** mapped well samples (Chapai Nawabganj, Faridpur, Lakshmipur) | Historical lab (`92` censored below DL) | **Disabled** (historical special-study sampling design; district summary enabled) |
| **BGS BWDB Monitoring Network** | BGS/DPHE Tech Report `WC/00/19`, **BGS/DPHE attribution** | **113** monitoring boreholes nationwide | Historical lab (`18` censored below DL) | **Disabled** (monitoring stations, not household drinking wells) |
| **Araihazar Paired Kit/Lab** | HydroShare `8e1373d8...` (`Dataset1.csv`), **CC BY 4.0** | 944 → **943** pairs (1 negative lab value `-0.02 ppb` excluded; all 943 geolocated) | Paired field kit vs lab (`ppb`) | **Lab-confirmation holdout** (study-specific; not transferred to Pakistan) |
| **India CGWB 2024** | CGWB / processed CSV (aggregate bundled + local CSV replay) | 15,185 → **2,007** matched stations (42 ambiguous groups excluded) | Monitoring stations (Pre/Post monsoon) | **Disabled** (monitoring stations, not household drinking wells) |
| **California GAMA & DDW** | SWRCB / Data.CA.gov, **No Restrictions on Public Use** | 109,628 → **109,103** tests across **16,669** wells (`525` dedup, `0` blank unit) | Untreated raw-water lab (`35,007` ND; `131` indet at `10`, `92` latest indet) | **Disabled** (untreated utility/monitoring wells; temporal trends only) |
| **USGS WQP WQX 3.0 (National)** | USGS NWIS (`49 U.S. states + D.C.`, 2018–2025; Alaska query returned 0), **US Public Domain** | 11,422 → **11,096** measurements across **6,300** wells (`290` non-GW, `36` QC-contaminated excluded; supersedes earlier 3-state experimental snapshot of `1,997` wells / `2,899` tests) | NWIS monitoring lab (`2,827` ND preserving `Censoring Level`, `17` indet at `10`, `13` at `50`; `2,276` Provisional) | **Disabled** (median spacing **3,136 m**; monitoring wells only) |
| **UNEP GEMS/Water GFQA v3** | Zenodo `18459694` (`GFQA_v3.zip`), **CC BY 4.0** | 492,999 all-water → **30,671** groundwater tests across **3,216** stations in **16 countries** (`462,328` non-GW excluded; `gems-*` country views filter this canonical parent) | Lab monitoring (`As-Tot`/`As-Dis`; `mg/l`→`µg/L`; `17,310` `<` ND, `11` latest indet; method code `0` unspecified; `1990–2023`) | **Disabled** (national monitoring stations across Mexico + 15 European countries; temporal crossings enabled) |
| **Cambodia WellMap 2010** | Open Development Cambodia (`well.geojson`), **CC-BY-4.0** | 59,759 features → **41,957** valid As records (`17,685` no As, `117` bad UTM48N excluded; `39,227` unique coords) | Mixed archive: UNICEF field kits (`34,021`) + RDI DWQI (`6,970`) + TSRWSSP/WV (`966`); `18,478` zeros (`≠` proven absence); `3,335` `PHUM COORD` village centroids marked | **Disabled** (composite multi-agency archive with 3,335 village centroids; province summary enabled) |
| **Vietnam Red River Delta** | Winkel et al. (2011) *PNAS* / Eawag (`database_rrd_vietnam.xls`) | 512 → **512** wells (`16` provinces; `2005–2007`) | ICP-MS lab (`133` [26.0%] `>10`, `55` [10.7%] `>50`; `Fe`, `Mn`, `pH`, `Depth`) | **Disabled** (median spacing **3,201 m**; `0` wells within 200 m) |
| **Mexico Comarca Lagunera** | Zenodo `23424291` (latest rev. of `20357021`), **CC BY 4.0** | 116 → **116** wells (`58` public supply, `58` agricultural; UTM 13N→WGS84; `21` within 50 m of GEMStat Mexico kept separate by namespace) | Lab As (`113` [97.4%] `>10`, `41` [35.3%] `>50`) + F (`30` `>1.5 mg/L`) + multicriteria `αw` priority & kriging variance ranks | **Disabled** (median spacing **1,541 m**; kriging variance-reduction monitoring-network objective, not household switching) |
| **Eawag Global Synthesis** | Podgorski & Berg (2020) *Science*, **CC0 1.0 Public Domain** | **56,190** `1 km²` spatial pixels | Model/synthesis pixel averages | **Disabled** (`1 km²` pixel averages, NOT individual wells) |
| **France ADES (18 Regions)** | Eaufrance / BRGM Hub'Eau API (2024), **Licence Ouverte 2.0** | **9,733** monitoring stations partitioned disjointly across 18 `fr-*` regions | National groundwater monitoring (qualification 1 only; `< DL` preserved) | **Disabled** (monitoring stations; commune summaries enabled) |

*Secondary sources intentionally deferred to protect submission readiness*: CONAGUA Mexico national portal, Ontario PGMN, CSIRO Australia, EEA Europe, Stats NZ, Spain Zenodo `20931195`, and Burkina Faso (raw access unconfirmed). Note that UNEP GEMStat v3 already supplies open national groundwater monitoring across 15 European countries and 2,151 stations in Mexico.

---

## 3. Experiment 1 — Spatial Optimization Multi-Baseline & Exact Optimality

### 3.1 Full Record-Level Benchmark Grid (All 38 Configurations Solved to Exact HiGHS `OPT`)

| Dataset (`T_cand / T_dem`) | Radius | Budget `k` | Exact `OPT` | **Greedy** | `% OPT` | `NMS(2R)` | `NMS(R)` | Farthest-Pt | Naive Density | Analytical Random |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **Araihazar** (`10 / 10`) | 50 m | 5 | 83 | **83** | 100.0% | 83 | 78 | 32 | 78 | 12.5 |
| Araihazar (`10 / 10`) | 50 m | 10 | 144 | **144** | 100.0% | 144 | 132 | 49 | 124 | 24.8 |
| Araihazar (`10 / 10`) | 50 m | 20 | 250 | **249** | 99.6% | 249 | 242 | 81 | 158 | 49.2 |
| Araihazar (`10 / 10`) | 50 m | 50 | 515 | **514** | 99.8% | 509 | 488 | 205 | 326 | 119.8 |
| Araihazar (`10 / 10`) | 100 m | 5 | 203 | **203** | 100.0% | 203 | 203 | 68 | 139 | 42.3 |
| Araihazar (`10 / 10`) | 100 m | 10 | 364 | **364** | 100.0% | 364 | 357 | 91 | 260 | 83.4 |
| **Araihazar (`10 / 10`)** | **100 m** | **20** | **641** | **641** | **100.0%** | **640** | **608** | **230** | **339** | **162.5** |
| Araihazar (`10 / 10`) | 100 m | 50 | 1,305 | **1,302** | 99.8% | 1,281 | 1,212 | 574 | 681 | 377.2 |
| Araihazar (`10 / 10`) | 200 m | 5 | 467 | **467** | 100.0% | 467 | 467 | 190 | 387 | 126.8 |
| Araihazar (`10 / 10`) | 200 m | 10 | 842 | **842** | 100.0% | 842 | 842 | 371 | 496 | 244.9 |
| Araihazar (`10 / 10`) | 200 m | 20 | 1,485 | **1,477** | 99.5% | 1,461 | 1,384 | 548 | 700 | 458.6 |
| **Araihazar (`10 / 10`)** | **200 m** | **50** | **2,802** | **2,765** | **98.7%** | **2,649** | **2,535** | **1,527** | **1,192** | **966.4** |
| **Araihazar (`10 / 50`)** | **100 m** | **20** | **499** | **497** | **99.6%** | **488** | **464** | **208** | **313** | **91.0** |
| Araihazar (`10 / 50`) | 100 m | 50 | 948 | **944** | 99.6% | 916 | 908 | 430 | 510 | 213.1 |
| **Northern Punjab** (`10 / 10`) | 50 m | 20 | 527 | **527** | 100.0% | 511 | 446 | 117 | 260 | 33.4 |
| Northern Punjab (`10 / 10`) | 50 m | 50 | 1,024 | **1,021** | 99.7% | 983 | 898 | 176 | 469 | 82.5 |
| **Northern Punjab (`10 / 10`)** | **100 m** | **20** | **1,195** | **1,195** | **100.0%** | **1,195** | **1,065** | **239** | **519** | **98.2** |
| Northern Punjab (`10 / 10`) | 100 m | 50 | 2,100 | **2,079** | 99.0% | 2,049 | 1,791 | 403 | 666 | 236.7 |
| **Northern Punjab (`10 / 10`)** | **200 m** | **20** | **1,956** | **1,956** | **100.0%** | **1,956** | **1,736** | **428** | **195** | **212.4** |
| Northern Punjab (`10 / 10`) | 200 m | 50 | 3,098 | **3,049** | 98.4% | 3,027 | 2,732 | 796 | 542 | 490.0 |
| **Northern Punjab (`10 / 50`)** | **100 m** | **20** | **725** | **722** | **99.6%** | **718** | **626** | **119** | **208** | **31.3** |
| **Northern Punjab (`10 / 50`)** | **100 m** | **50** | **1,179** | **1,159** | **98.3%** | **1,093** | **1,036** | **240** | **328** | **76.0** |
| **Mandari (`10 / 10`, negative)** | **100 m / 200 m** | **20** | **0** | **0** | **100.0%** | **0** | **0** | **0** | **0** | **0.0** |
| Mandari (`50 / 50`) | 100 m | 5 | 22 | **22** | 100.0% | 22 | 19 | 15 | 19 | 5.1 |
| **Mandari (`50 / 50`)** | **100 m** | **20** | **47** | **47** | **100.0%** | **44** | **43** | **39** | **43** | **19.2** |
| Mandari (`50 / 50`) | 200 m | 5 | 49 | **49** | 100.0% | 48 | 49 | 30 | 25 | 18.2 |
| **Mandari (`50 / 50`)** | **200 m** | **20** | **101** | **99** | **98.0%** | **80** | **93** | **83** | **74** | **57.3** |

#### Key Spatial Findings (Including Honest Baselines & Negative Results)
1. **Near-exact global optimality**: Across all 38 tested instances, greedy maximum coverage reaches **98.0%–100.0% of the provable HiGHS MILP global optimum (`OPT`)**, running in milliseconds directly in the browser without an MILP solver.
2. **Honest baseline nuance (`NMS(2R)` vs Greedy)**:
   - **Naive density** fails badly (in Northern Punjab at `200 m, k=20`, it covers `195` — *worse than random* at `212.4` — because top-density candidates pile into a single village hotspot).
   - **Farthest-point (`k`-center)** fails on coverage because maximizing spatial dispersion pushes selections into low-density peripheries (`230` vs `641` in Araihazar; `239` vs `1,195` in Punjab at `100 m, k=20`).
   - **Spatially dispersed density (`NMS(2R)`)** is a **very strong competitor** at small budgets in large areas (matching or nearly matching greedy at `100 m, k=20`: `640` vs `641` in Araihazar; `1,195` vs `1,195` in Punjab). However, when budgets grow (`k=50`) or in compact high-overlap villages (`Mandari 200 m, k=20`), hard `2R` exclusion prohibits beneficial partially-overlapping placements, so greedy outperforms `NMS(2R)` by **+116 wells** in Araihazar (`2,765` vs `2,649`), **+66 wells** in Punjab (`1,159` vs `1,093`), and **+19 wells (+24%)** in Mandari (`99` vs `80`).
3. **Honest negative results**:
   - **Mandari Village at `10 µg/L`**: Preserving the actual ICP-AES laboratory detection limit (`<30 µg/L` across 25 readings) without zero substitution yields **0** determinate candidates at `10 µg/L` (earlier naive zero-substitution would have fabricated 25 false `<=10 µg/L` candidates, several of which had Arsenator readings of `18–42 µg/L`).
   - **BGS National (`n=3,534`), California GAMA (`n=16,669`), USGS WQX 3.0 (`n=6,300` national; `n=1,997` in the earlier 3-state experimental snapshot), Eawag Global (`n=56,190`), and France ADES (`n=9,733`)**: Local well-switching optimization is **explicitly disabled** due to reconnaissance spacing (~3 km median), untreated utility/monitoring-well scope, or `1 km²` pixel aggregation.

### 3.2 Duplicate-Coordinate Sensitivity Analysis (`100 m, k=20`)

Because multiple survey records can share identical recorded GPS coordinates without establishing whether they represent distinct physical tubewells or repeated/co-located entries, we conservatively collapse identical `(lat, lon)` pairs (a location is demand if *any* reading exceeds `T_dem`, and a candidate only if *all* readings are determinate `<= T_cand`):

| Dataset | Records → Unique Exact Coords | `T_cand / T_dem` | Exact `OPT` | **Greedy** | `NMS(2R)` | `NMS(R)` | Farthest-Pt | Naive Density | Random |
|---|---:|---|---:|---:|---:|---:|---:|---:|---:|
| Araihazar | 6,595 → **6,561** | `10 / 10` | 641 | **641** | 640 | 608 | 228 | 339 | 161.4 |
| Araihazar | 6,595 → **6,561** | `10 / 50` | 498 | **496** | 486 | 463 | 207 | 305 | 90.3 |
| Northern Punjab | 20,575 → **19,672** | `10 / 10` | 1,133 | **1,131** | 1,131 | 949 | 205 | 427 | 94.7 |
| Northern Punjab | 20,575 → **19,672** | `10 / 50` | 711 | **708** | 703 | 611 | 107 | 254 | 30.8 |
| Mandari Village | 236 → **226** | `50 / 50` | 46 | **46** | 43 | 42 | 39 | 42 | 18.7 |

Even after strict exact-coordinate deduplication (`-903` co-located Punjab records), greedy reaches **99.6%–100.0% of exact `OPT`** (`1,131 / 1,133` in Punjab; `641 / 641` in Araihazar) and maintains **11.9× random** coverage in Punjab (`94.7`) and **4.0× random** in Araihazar (`161.4`).

---

## 4. Experiment 2 — Retrospective Laboratory-Confirmation Prioritization (`HydroShare Dataset 1`, n = 943)

**Design**: Using all `943` valid non-negative geolocated paired field-kit/laboratory observations from Araihazar (`Dataset1.csv`; 1 negative lab blank `-0.02 ppb` excluded), laboratory values are strictly hidden from all ranking policies. Models are trained strictly on training folds and evaluated **independently within each held-out fold** (eliminating cross-fold score-pooling artifacts), reporting exact analytical expectations over uniform random tie-breaking within equal score bins. We evaluate BOTH **5-fold stratified CV** and **4-quadrant spatial block holdout** (median split at `23.7848°N, 90.6251°E`; quadrant sizes `229, 243, 243, 228`).

**Policies**:
1. **Held-out Calibrated Kit-Bin (`CalibKit`)**: Laplace-smoothed empirical error/exceedance probability per discrete kit bin fitted strictly on training folds.
2. **Held-out Kit + 250 m Neighbor Kit (`Kit+Spatial`)**: Ridge-regularized combination of training-fold kit-bin probability and local 250 m neighbor *kit* exceedance/disagreement rate (uses only observable kit values; 97.6% of wells have ≥1 neighbor within 250 m).
3. **Uncalibrated Distance Heuristic (`|kit - T|`)**: Ranks kit bins closest to threshold `T` (or highest low-kit bin for `kit <= T`).
4. **Spatial-Only (`250 m Neighbor Kit`)**: Uses local neighbor kit readings without the target well's kit reading.
5. **Exact Analytical Random**: Uniform random testing without replacement.

### 4.1 Objective A — Detecting False Reassurance (`kit <= T`, target: `lab > T`)

| Threshold & Validation | Pool (`FN` targets) | Budget `B` (`%`) | **CalibKit** (Recall, Lift) | `Kit+Spatial` | `|kit - T|` Heur | Spatial-Only | Random |
|---|---|---:|---:|---:|---:|---:|---:|
| **`10 µg/L` · 5-fold CV** | 205 (21 FN) | 41 (20%) | **9.9** (47.3%, **2.36×**) | 11.5 (54.8%) | 9.9 | 8.7 | 4.2 (20%) |
| **`10 µg/L` · 5-fold CV** | 205 (21 FN) | 62 (30%) | **15.0** (71.4%, **2.36×**) | 15.0 (71.4%) | 15.0 | 10.3 | 6.4 (30%) |
| **`10 µg/L` · 4-quad Spatial** | 205 (21 FN) | 62 (30%) | **14.1** (66.9%, **2.21×**) | 11.0 (52.4%) | 14.1 | 10.8 | 6.4 (30%) |
| **`50 µg/L` · 5-fold CV** | 448 (29 FN) | 90 (20%) | **17.3** (59.8%, **2.98×**) | 11.3 (39.1%) | 17.3 | 9.0 | 5.8 (20%) |
| **`50 µg/L` · 5-fold CV** | 448 (29 FN) | 134 (30%) | **25.8** (89.0%, **2.98×**) | 26.0 (89.7%) | 25.8 | 10.7 | 8.7 (30%) |
| **`50 µg/L` · 4-quad Spatial** | 448 (29 FN) | 135 (30%) | **22.2** (76.5%, **2.55×**) | 16.0 (55.2%) | 22.2 | 9.8 | 8.7 (30%) |

### 4.2 Objective B — Resolving All Misclassifications (`FN + FP` across all `n = 943`)

| Threshold & Validation | Total Errors | Budget `B` (`%`) | **CalibKit** (Recall, Lift) | `Kit+Spatial` | `|kit - T|` Heur | Spatial-Only | Random |
|---|---:|---:|---:|---:|---:|---:|---:|
| **`10 µg/L` · 5-fold CV** | 43 | 94 (10%) | **19.8** (45.9%, **4.61×**) | 19.0 (44.2%) | 16.4 | 3.6 | 4.3 (10%) |
| **`10 µg/L` · 5-fold CV** | 43 | 188 (20%) | **31.8** (73.9%, **3.70×**) | 28.0 (65.1%) | 20.3 | 12.0 | 8.6 (20%) |
| **`10 µg/L` · 4-quad Spatial** | 43 | 95 (10%) | **21.6** (50.2%, **4.99×**) | 15.0 (34.9%) | 16.1 | 5.8 | 4.3 (10%) |
| **`10 µg/L` · 4-quad Spatial** | 43 | 188 (20%) | **29.4** (68.4%, **3.43×**) | 24.0 (55.8%) | 22.6 | 12.6 | 8.6 (20%) |
| **`50 µg/L` · 5-fold CV** | 103 | 94 (10%) | **30.7** (29.8%, **2.99×**) | 33.5 (32.5%) | 18.1 | 16.3 | 10.3 (10%) |
| **`50 µg/L` · 5-fold CV** | 103 | 188 (20%) | **61.4** (59.6%, **2.99×**) | 62.0 (60.2%) | 27.5 | 24.8 | 20.5 (20%) |
| **`50 µg/L` · 4-quad Spatial** | 103 | 95 (10%) | **31.0** (30.1%, **2.99×**) | 32.6 (31.6%) | 17.8 | 16.0 | 10.4 (10%) |
| **`50 µg/L` · 4-quad Spatial** | 103 | 188 (20%) | **56.7** (55.0%, **2.76×**) | 60.0 (58.3%) | 27.4 | 25.7 | 20.6 (20%) |

#### Key Lab-Confirmation Findings (Including Honest Null/Mixed Spatial Result)
1. **Substantial held-out gain from empirical kit-bin calibration**: Under a `20%` laboratory confirmation budget (`B = 188`), held-out kit-bin calibration recovers **73.9% (`3.70×` random)** of all `10 µg/L` errors and **59.6% (`2.99×` random)** of all `50 µg/L` errors in 5-fold CV — and generalizes robustly to unseen geographic quadrants (**68.4% / `3.43×`** at `10 µg/L`; **55.0% / `2.76×`** at `50 µg/L`).
2. **Why held-out calibration beats symmetric distance heuristics**: At `50 µg/L`, `kit = 100 µg/L` has a **32.7%** lab misclassification rate (`64/196`), whereas `kit = 25 µg/L` (numerically closer to 50) has only a **2.8%** error rate (`3/108`). Empirical calibration learns this asymmetry directly on held-in folds and resolves **more than 2× as many errors** (`56.7–61.4` vs `27.4–27.5`) as naive `|kit - 50|` ranking!
3. **Honest negative/mixed result for 250 m spatial neighbor-kit features**: Adding local 250 m neighbor-kit features gives slight gains on `50 µg/L` total errors (`60.0` vs `56.7` at `B=188` spatial holdout) but degrades or adds variance on smaller false-reassurance pools (`21` and `29` total FN events) in geographic holdout (`16.0` vs `22.2` at `50 µg/L, 30%`). Simple held-out kit-bin calibration is therefore the more reliable policy on this cohort.
4. **Strict non-transferability**: These empirical rates apply solely to the Araihazar paired study and are **never transferred** to Pakistan EarthChem 2724 (`ITS Econo Quick`) or any other kit/region without local paired validation.

---

## 5. Multi-Year Temporal Groundwater Transitions (Why Static Maps Fail)

- **India CGWB 2024 (`2,007` matched pre/post-monsoon monitoring stations)**: **66** threshold crossings at `10 µg/L` (`13` upward, `53` downward); **25** at `50 µg/L` (`6` upward, `19` downward). Monitoring stations only.
- **California GAMA & DDW (`16,669` wells, `109,103` untreated raw-water tests, 2002–2024)**: `131` indeterminate observations at `10 µg/L` (`92` wells with indeterminate latest reading; determinate latest exceedance **7.3%** [`1,218 / 16,577`]). Counting **transitions between consecutive determinate observations** (excluding indeterminate non-detects) across `10,956` multi-date Municipal wells, **895** crossed the `10 µg/L` EPA MCL (`160` net upward / `178` net downward; `181` crossed `50 µg/L`), with annual determinate Municipal exceedance persisting at **12.4%–15.4%** across 2010–2019.
- **USGS WQX 3.0 — Current national NWIS snapshot (`6,300` wells, `11,096` strict groundwater measurements across 49 U.S. states + D.C., 2018–2025)**: `2,827` non-detects preserving `Censoring Level` limits (`17` indeterminate at `10 µg/L`, `13` at `50 µg/L`; `12` / `10` indeterminate latest wells), `2,276` Provisional, `9,710` resolved site-date observations, `1,136` multi-date wells, **31** crossing `10 µg/L` (`8` net upward / `11` net downward) and **8** crossing `50 µg/L` (`4` upward / `3` downward) between consecutive determinate observations (**9.5%** [`596 / 6,288`] latest determinate exceedance `> 10 µg/L`; median spacing `3,136 m`). *(Historical experimental snapshot recorded in `src/data/validation_experiments.json` covered the earlier 3-state CA/NV/ME subset: `1,997` wells, `2,899` tests, `256` non-detects, `396` multi-date wells, `6` crossings at `10 µg/L`, `14.6%` latest determinate exceedance; all `1,997` sites remain inside the national snapshot.)*
- **UNEP GEMS/Water GFQA v3 (`3,216` groundwater stations across `16` countries, `30,671` tests, 1990–2023)**: `17,310` non-detects preserving original `mg/l` limits (`11` indeterminate latest stations; latest determinate exceedance **25.2%** [`809 / 3,205`] `> 10 µg/L`, **6.4%** `> 50 µg/L`). Across **2,491** multi-date stations, **568** crossed `10 µg/L` (`215` net upward / `65` net downward) and **172** crossed `50 µg/L` between consecutive determinate observations.
- **Mexico Comarca Lagunera kriging variance-reduction comparison (`116` wells, Zenodo `23424291`)**: The source study's optimal monitoring-network design (`As_Opt` / `AsF_Opt`) reduces total kriging variance from `929.0` to `756.2` (`As`) and `1,858.0` to `1,604.2` (`As+F`) at `k=20`, versus `882.1` / `1,747.7` for adversarial placement. This is a complementary *regional interpolation* objective distinct from Aquifer's *local switching proximity* objective (inapplicable at Comarca Lagunera's `1,541 m` median spacing and `97.4% > 10 µg/L` exceedance); priority weights (`αw`) and rank metadata are preserved per well.

Together, these temporal records motivate Aquifer's core operational mechanism: connecting new or contradictory water-quality evidence directly to **atomic suspension of dependent intervention plans, preservation of prior evidence, pending verification candidates, and deterministic follow-up queues** rather than leaving static contamination maps decoupled from field operations.
