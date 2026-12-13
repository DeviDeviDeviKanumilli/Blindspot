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

## Cross-dataset empirical validation (9 real datasets, global coverage)

- **Araihazar, Bangladesh (HydroShare Dataset 2, Lab, CC BY 4.0, 6,595 geolocated wells)**:
  - At `100 m`, `20` inspections, candidates `<= 10 µg/L`:
    - Demand `> 10 µg/L`: **641** greedy vs **339** density vs **162.5** analytical random.
    - Demand `> 50 µg/L`: **497** greedy vs **313** density vs **91.0** analytical random.
- **Northern Punjab, Pakistan (EarthChem 2724, ITS Econo Quick field kit, CC-BY-SA-4.0, 20,575 geolocated records across 215 villages)**:
  - Joined positionally across worksheets (`0` sample-name mismatches; `983` collector IDs recurred at differing coordinates; clearly distinguished as categorical field-kit screening, not lab assays, with `0 µg/L` not treated as proven absence).
  - At `100 m`, `20` inspections: `> 10 µg/L` = **1,195** greedy vs **519** density vs **98.2** random (~107 ms runtime); `> 50 µg/L` = **722** vs **208** vs **31.3**. At `200 m`, `> 10 µg/L`: **1,956** greedy vs **195** density vs **212.4** random (showing how naive density collapses into a single hotspot).
- **Mandari Village, Bangladesh (BGS/DPHE WC/00/19, Lab, 236 boreholes)**:
  - Independent small-area transferability test (median 75.6 m spacing). Because 89.4% exceed 10 µg/L and only 25 candidates exist, coverage is inherently bounded (`27` at 100 m / 20 sites; `48` vs `42` density at 200 m / 5 sites) — reported honestly.
- **Bangladesh National Survey (BGS/DPHE WC/00/19, Lab, 3,534 boreholes across 61 districts)**:
  - Median nearest-neighbor spacing is **2,957 m** (only 7.6% within 100 m). Neighborhood well-switching optimization is **explicitly disabled** to avoid fabricating local switching opportunities from sparse reconnaissance data; national mapping and 61-district summaries are provided instead.
- **Araihazar Paired Field-Kit vs Lab (HydroShare Dataset 1, CC BY 4.0, n = 943 pairs)**:
  - Quantifies screening reliability (`> 10 µg/L`: 97.2% sensitivity, 89.3% specificity; `> 50 µg/L`: 93.6% sensitivity, 85.0% specificity) and boundary uncertainty (`Kit=10`: 24.2% exceed 10 µg/L in lab; `Kit=50`: 19.3% exceed 50 µg/L in lab) with Wilson 95% CIs and an explicit non-transferability warning across different kit instruments.
- **India CGWB 2024 Seasonal Monitoring (2,007 uniquely matched stations; aggregate bundled + local CSV replay)**:
  - At `10 µg/L`: **66** seasonal threshold crossings (**13 upward**, **53 downward**). At `50 µg/L`: **25** crossings (**6 upward**, **19 downward**). Monitoring stations only — not household drinking wells.
- **California GAMA & DDW Public-Supply Wells (SWRCB via Data.CA.gov, 16,669 wells, 109,103 lab tests, 2002–2024)**:
  - Preserves original qualifiers (`=`, `<`, `ND`, `S`) and detection limits without zero substitution (`131` indeterminate observations at `10 µg/L`, `92` latest indeterminate wells; determinate exceedance **7.3%** [`1,218 / 16,577`]). Distinguishes `14,175` Municipal & `2,073` Domestic supply wells from `222` Monitoring & `181` Irrigation wells. Across `10,956` multi-date Municipal wells (untreated raw groundwater), **895** crossed the `10 µg/L` EPA MCL across determinate consecutive tests (`12.4%–15.4%` annual raw-water exceedance, 2010–2019). Local handpump switching disabled; raw well levels do not equate to treated tap water.
- **USGS Water Quality Portal WQX 3.0 (CA/NV/ME, 2018–2025, US Public Domain, 1,997 monitoring wells, 2,899 strict groundwater tests)**:
  - Excludes 197 non-groundwater and 6 QC-contaminated rows, preserves all 256 `Censoring Level` detection limits without zero substitution, attributes same-day status strictly to the selected observation, and tracks **396** multi-date NWIS monitoring wells (**6** crossing `10 µg/L`; **14.6%** latest determinate exceedance). Local switching disabled (median 1,904 m spacing; monitoring wells only).
- **Eawag Global Groundwater Arsenic Synthesis (Podgorski & Berg 2020, *Science*, CC0 1.0 Public Domain, 56,190 `1 km²` pixels)**:
  - Macro-regional global context (`10,737` [19.1%] > `10 µg/L`; South Asia 31.8%, South America 29.5%, East/SE Asia 26.5%). Strictly labeled as `1 km²` pixel averages (NOT individual wells) with local switching disabled.
- **Isolated fictional invalidation demo + Offline PWA + Local OCR + Multilingual cards**:
  - Verified end-to-end offline in headless Chrome (`Offline ready (cached)`, IndexedDB reload persistence, atomic rollback on coordinate conflicts, threshold-change reevaluation, local offline Tesseract PNG OCR, and A4/A5 English/Bengali/Hindi cards with draft warnings).

## AI disclosure

AI coding assistants (OpenAI Codex and Google Antigravity) assisted with implementation, dataset adapters, automated tests, draft translations, and documentation. Tesseract runs locally for English OCR; optional browser translation uses a locally installed browser Translator model when available. No generative AI model ranks wells, modifies thresholds, assigns permissions, or approves plans. Non-English translations require native review.

## Pre-submission checklist

- Confirm live deployment at `https://aquifer-field.vercel.app` matches the final integrated build.
- Repository visibility is handled separately by the repository owner.
- Verify the ≤ 2-minute captioned demonstration video link while signed out.
- Submit before December 13, 2026, at 1:00 PM EST.
