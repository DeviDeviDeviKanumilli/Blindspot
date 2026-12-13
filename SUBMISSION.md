# Aquifer — Blind Spot Hackathon 2026 Submission

[Live app](https://aquifer-field.vercel.app) · [Technical README](README.md)

## Theme connection ("After the headlines")

Groundwater arsenic contamination in South Asia left international headlines decades ago, yet exposure persists because groundwater chemistry shifts seasonally while testing budgets stay tight. After a headline survey ends, a field team still faces two operational gaps: deciding which candidate wells to retest first, and knowing which household switching plans must be suspended when a newer reading shows arsenic has risen.

## What Aquifer is (and is not)

Aquifer is an **offline fieldwork prototype** that helps groundwater-testing teams:
1. Prioritize candidate wells for reverification across historical or local datasets using overlap-aware geographic coverage.
2. Preserve append-only measurement history under explicit evidentiary authority and configurable freshness rules.
3. Automatically suspend affected intervention plans, keep replacement candidates strictly pending field verification, and generate deterministic follow-up tasks when new measurements or policy settings change.

Aquifer does **not** establish current drinking-water safety, claim demonstrated exposure reductions or households served, provide multi-device cloud synchronization, implement real-world household plan creation, laboratory chain-of-custody authentication, or supervisory plan approval workflows, or claim a newly invented optimization algorithm.

## Cross-dataset empirical validation (16-dataset registry + France ADES 18 regional partitions & global synthesis)

The bundled registry spans **16 core datasets** (15 named map datasets plus India CGWB 2024 seasonal review) alongside **France ADES (2024)** partitioned across 18 regional views (`9,733` stations) and an interactive **Unified Global Atlas (`#map/atlas`)**. Historical experimental snapshot counts in [`src/data/validation_experiments.json`](src/data/validation_experiments.json) are explicitly distinguished from current bundled counts in [`RESULTS.md`](RESULTS.md).

- **Araihazar, Bangladesh (HydroShare Dataset 2, Lab, CC BY 4.0, 6,595 geolocated wells / 6,561 unique coords)**:
  - At `100 m`, `20` inspections, candidates `<= 10 µg/L`:
    - Demand `> 10 µg/L`: **641** greedy (**100.0% of exact HiGHS MILP `OPT = 641`**) vs **640** `NMS(2R)` vs **230** farthest-point vs **339** naive density vs **162.5** analytical random.
    - Demand `> 50 µg/L`: **497** greedy (`99.6%` of `OPT = 499`) vs **488** `NMS(2R)` vs **313** naive density vs **91.0** random. At `200 m`, `k=50`: **2,765** (`98.7%` of `OPT = 2,802`) vs **2,649** `NMS(2R)` vs **1,192** naive density. Full 38-configuration multi-baseline & duplicate-coordinate sensitivity tables in [`RESULTS.md`](RESULTS.md).
- **Northern Punjab, Pakistan (EarthChem 2724, ITS Econo Quick field kit, CC-BY-SA-4.0, 20,575 geolocated records / 19,672 unique coords across 215 villages)**:
  - Joined positionally across worksheets (`0` sample-name mismatches; `983` collector IDs recurred at differing coordinates; clearly distinguished as categorical field-kit screening, not lab assays, with `0 µg/L` not treated as proven absence).
  - At `100 m`, `20` inspections: `> 10 µg/L` = **1,195** (`100.0%` of `OPT = 1,195`; **1,131 / 1,133 `OPT`** after exact-coordinate deduplication) vs **239** farthest-point vs **519** naive density vs **98.2** random; `> 50 µg/L` = **722** (`99.6%` of `OPT = 725`) vs **208** naive density vs **31.3** random. At `100 m`, `k=50` (`>50`): **1,159** (`98.3%` of `OPT`) vs **1,093** `NMS(2R)`.
- **Mandari Village, Bangladesh (BGS/DPHE WC/00/19, Lab, 236 boreholes / 226 unique coords)**:
  - Independent small-area transferability test (median 75.6 m spacing). Preserving the actual ICP-AES laboratory detection limit (`< 30 µg/L` across 25 readings) without zero substitution exposes **0** determinate candidates at the `10 µg/L` WHO guideline (`25` indeterminate; honest negative result), while at the `50 µg/L` Bangladesh standard (`70` determinate `<= 50 µg/L` candidates vs `166` > `50 µg/L`), greedy covers **47** (`100% OPT`) vs **44** `NMS(2R)` vs **43** naive density (**19.2** random) at `100 m / 20 sites` and **99** (`98.0% OPT`) vs **80** `NMS(2R)` vs **83** farthest-point vs **74** naive density (**57.3** random) at `200 m / 20 sites`.
- **Bangladesh National Survey (BGS/DPHE WC/00/19, Lab, 3,534 boreholes across 61 districts)**, **BGS Special Study Areas (270 mapped wells, 92 below DL)**, and **BGS BWDB Monitoring Network (113 boreholes, 18 below DL)**:
  - Median nearest-neighbor spacing in the national survey is **2,957 m** (only 7.6% within 100 m). Neighborhood well-switching optimization is **explicitly disabled** across all three reconnaissance/monitoring sets to avoid fabricating local switching opportunities; mapping and district summaries are provided instead.
- **Araihazar Extended Field-Kit Survey (Knappett et al. 2024, HydroShare, CC BY 4.0, 46,976 observations)**:
  - Historical field-kit category archive (`As_Result` categories `0` and `999` preserved as indeterminate without zero substitution); map and union summaries enabled, neighborhood optimization disabled.
- **Araihazar Paired Field-Kit vs Lab (HydroShare Dataset 1, CC BY 4.0, n = 943 pairs)**:
  - Quantifies screening reliability (`> 10 µg/L`: 97.2% sensitivity, 89.3% specificity; `> 50 µg/L`: 93.6% sensitivity, 85.0% specificity) and retrospective **held-out lab-confirmation prioritization** under 5-fold stratified CV and 4-quadrant spatial block holdout ([`RESULTS.md`](RESULTS.md)): under a `20%` testing budget (`B = 188`), held-out kit-bin calibration resolves **73.9%** (`3.70×` random) of all `10 µg/L` errors (**68.4%** spatial holdout) and **59.6%** (`2.99×` random; `>2×` naive `|kit - 50|` heuristic) of all `50 µg/L` errors (**55.0%** spatial holdout). Adding local 250 m spatial neighbor-kit features gave mixed/null gains on small false-reassurance pools and is reported honestly; calibration is strictly study-specific and never transferred to Pakistan.
- **India CGWB 2024 Seasonal Monitoring** covers 2,007 matched stations. The build includes both aggregate results and paired station records for `#replay/india`. Field Review also accepts a local processed CSV.
  - At `10 µg/L`: **66** seasonal threshold crossings (**13 upward**, **53 downward**). At `50 µg/L`: **25** crossings (**6 upward**, **19 downward**). Monitoring stations only — not household drinking wells.
- **California GAMA & DDW Public-Supply Wells (SWRCB via Data.CA.gov, 16,669 wells, 109,103 lab tests, 2002–2024)**:
  - Preserves original measured values/units separately from normalized `µg/L` concentrations and keeps qualifiers (`=`, `<`, `ND`, `S`) and detection limits without zero substitution (`131` indeterminate observations at `10 µg/L`, `92` latest indeterminate wells; determinate exceedance **7.3%** [`1,218 / 16,577`]). Distinguishes `14,175` Municipal & `2,073` Domestic supply wells from `222` Monitoring & `181` Irrigation wells. Across `10,956` multi-date Municipal wells (untreated raw groundwater), **895** crossed the `10 µg/L` EPA MCL between consecutive determinate observations (excluding indeterminate non-detects; `12.4%–15.4%` annual raw-water exceedance, 2010–2019). Local handpump switching disabled; raw well levels do not equate to treated tap water.
- **USGS Water Quality Portal WQX 3.0 (2018–2025, U.S. public domain)** includes **6,300 NWIS wells** and **11,096 groundwater measurements** across **49 states and D.C.** (superseding the earlier 3-state experimental snapshot of `1,997` wells / `2,899` tests recorded in `validation_experiments.json`; the Alaska query returned no matching records).
  - Filters excluded 290 non-groundwater rows and 36 quality-control contamination rows. The snapshot preserves original units, laboratory status and the available detection limits for 2,827 non-detects. Of 1,136 wells with repeat samples, 31 crossed 10 µg/L (8 crossed 50 µg/L) between consecutive determinate observations. Local switching is disabled for this monitoring dataset.
- **France ADES Groundwater Quality Network (Eaufrance / BRGM Hub'Eau, 2024, Licence Ouverte 2.0, 9,733 stations across 18 regional partitions)**:
  - Latest 2024 qualification-1 arsenic observation per BSS station partitioned disjointly by region (`fr-*`), retaining left-censored reporting limits; monitoring stations only, local switching disabled.
- **UNEP GEMS/Water GFQA v3 (Zenodo `18459694`, CC BY 4.0, 3,216 groundwater stations across 16 countries, 30,671 tests, 1990–2023)**:
  - Filtered strictly to `Water Type == "Groundwater station"` (excluding 462,328 river/lake/reservoir rows; explicitly reporting 16-country groundwater coverage rather than the archive's 42-country surface footprint). Preserves original `mg/l` values/limits and `17,310` `<` non-detects (`11` indeterminate latest stations; **25.2%** latest determinate exceedance > `10 µg/L`). Across **2,491** multi-date stations, **568** crossed `10 µg/L` (**172** crossed `50 µg/L`) between consecutive determinate observations. Local switching disabled.
- **Cambodia National WellMap 2010 (Open Development Cambodia, CC-BY-4.0, 41,957 valid arsenic records of 59,759 features across 24 provinces)**:
  - Converts UTM 48N→WGS84, distinguishes `34,021` UNICEF field-kit and `6,970` RDI DWQI records (`15,042` [35.9%] > `10 µg/L`, `9,038` [21.5%] > `50 µg/L`), and explicitly flags `3,335` village-centroid (`PHUM COORD`) records. Local switching disabled; province summaries enabled.
- **Vietnam Red River Delta (Winkel et al. 2011, *PNAS* / Eawag, 512 ICP-MS laboratory wells across 16 provinces, 2005–2007)**:
  - `133` (26.0%) > `10 µg/L`, `55` (10.7%) > `50 µg/L`. Median spacing is **3,201 m** (`0` wells within 200 m) -> local switching explicitly disabled.
- **Mexico Comarca Lagunera (Zenodo `23424291`, CC BY 4.0, 116 wells: 58 public supply, 58 agricultural)**:
  - `113` (97.4%) > `10 µg/L`, `41` (35.3%) > `50 µg/L`, `30` with Fluoride > `1.5 mg/L`; preserves multicriteria priority weights (`αw`) and kriging variance-reduction network ranks (`21` wells within 50 m of GEMStat Mexico stations remain separated by namespace). Local switching disabled (median 1,541 m spacing).
- **Eawag Global Groundwater Arsenic Synthesis (Podgorski & Berg 2020, *Science*, CC0 1.0 Public Domain, 56,190 `1 km²` pixels)**:
  - Macro-regional global context (`10,737` [19.1%] > `10 µg/L`; South Asia 31.8%, South America 29.5%, East/SE Asia 26.5%). Strictly labeled as `1 km²` pixel averages (NOT individual wells) with local switching disabled.
- **Isolated fictional invalidation demo + Offline PWA + Local OCR + Multilingual cards**:
  - Offline Chrome checks covered the readiness status in Workspace settings, IndexedDB reload persistence, atomic rollback on coordinate conflicts, threshold-change reevaluation, local Tesseract PNG OCR, and A4/A5 English/Bengali/Hindi cards with draft warnings.

## AI disclosure

AI coding assistants (OpenAI Codex and Google Antigravity) assisted with implementation, dataset adapters, automated tests, draft translations, and documentation. Tesseract runs locally for English OCR; optional browser translation uses a locally installed browser Translator model when available. No generative AI model ranks wells, modifies thresholds, assigns permissions, or approves plans. Non-English translations require native review.

## License & Pre-submission checklist

- **Software license**: MIT License ([`LICENSE`](LICENSE)); all third-party OCR/font assets and datasets retain their documented licenses in [`README.md`](README.md).
- Confirm live deployment at `https://aquifer-field.vercel.app` matches the final integrated build.
- Repository visibility is handled separately by the repository owner.
- Verify the ≤ 2-minute captioned demonstration video link while signed out.
- Submit before December 13, 2026, at 1:00 PM EST.
