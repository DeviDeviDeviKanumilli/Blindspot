# Aquifer

[Live app](https://aquifer-field.vercel.app) · [Submission brief](SUBMISSION.md)

**Aquifer** is an offline fieldwork prototype that helps groundwater-testing teams prioritize candidate sources for reverification, preserve measurement history under explicit evidentiary authority rules, and identify intervention plans requiring reassessment when new evidence arrives.

Historical measurements, field-kit screening bins, unverified uploads, and fictional demonstrations cannot establish current drinking-water safety. Aquifer does not issue drinking-water recommendations.

## Quick start

Use **Node 24** and Python 3 (for reproducible data preprocessing).

```bash
npm ci
npm test                  # Run all automated unit, invalidation, adapter & cross-dataset tests
npm run dev               # Development server
npm run build             # TypeScript check + production PWA build (with lazy dataset chunks)
npm run preview           # Serve production build locally for offline testing
node scripts/baseline.mjs # Reproduce canonical cross-dataset benchmarks and timings
```

For offline verification, run `npm run build` and `npm run preview`, open the preview URL on `localhost` or HTTPS, wait for **`Offline ready (cached)`** in the header, disable the network, and reload. Offline operation requires one successful online load to populate the service-worker precache.

## Field workflow

1. **Overview (`#overview`)**: Map-first Araihazar historical screening overview plus the **Validated International Dataset Registry** (9 datasets across Bangladesh, Pakistan, India, the United States, and global 1 km² synthesis, lazily loaded on demand).
2. **Well explorer (`#map`)**: Switch between **Araihazar (6,595 · Lab)**, **Northern Punjab, Pakistan (20,575 · Field kit)**, **Mandari Village (236 · Lab)**, **Bangladesh National BGS (3,534 · Regional)**, **California GAMA & DDW (16,669 · Untreated public-supply & monitoring)**, **USGS WQX 3.0 (1,997 · Monitoring)**, **Eawag Global Synthesis (56,190 · 1 km² pixels)**, and **Local imports (Pending-measurement screening only; `DEMO-` excluded; clearly distinguished from operational intervention eligibility)**. Only scientifically applicable modes are enabled per dataset.
3. **Import data (`#ingest`)**: Ingest CSV, GeoJSON Point FeatureCollections, manual entries, English PNG/JPEG lab sheets, or single-page PDFs (all processed locally on device). Requires a stable dataset/organization namespace (`requireNamespace: true`) to prevent cross-survey ID collisions, preserves optional `sample_event_id` to distinguish independent replicate samples from duplicate imports, and lets users set country/region, source type (`drinking_well` vs `monitoring_well`), and location precision. Approving commits a human-reviewed transcription as **`pending_review`** — it does not authenticate laboratory provenance.
4. **Replay & validation (`#replay`)**:
   - **India CGWB 2024**: Precomputed aggregate seasonal transitions across 2,007 uniquely matched monitoring stations (individual records not redistributed; load CSV locally for row-level replay).
   - **Fictional household plan suspension**: Isolated `DEMO-` namespace demonstrating operational invalidation. Recording `85 µg/L` suspends 3 active plans, preserves prior evidence and status history, keeps replacement candidates **`pending`** (`access_verified: false`), and queues deterministic verification tasks. Changing global threshold, radius, or freshness policy automatically reevaluates active plans.
   - **Field-kit reliability vs lab assay (`HydroShare Dataset 1`, n = 943)**: Confusion matrices, sensitivity/specificity/FNR/FPR/PPV/NPV, and conditional laboratory exceedance probabilities with Wilson 95% confidence intervals.
5. **Field cards (`#cards`)**: Generate A4 (2-up) or A5 (1-up) printable cards in English plus bundled Bengali (`বাংলা`) and Hindi (`हिन्दी`) draft packs using local OFL fonts. Optional browser translation uses a locally installed Translator model only when available; all non-English and generated translations are explicitly labeled **`Draft · Unreviewed translation`**.

## Unified international dataset registry & reproducibility

All nine datasets share one normalized schema and metadata registry (`src/data/registry.ts`). Heavy datasets (`pk_2724.json`, `bgs_national.json`, `bgs_mandari.json`, `ca_gama.json`, `usgs_wqp.json`, `eawag_global.json`) are dynamically code-split and lazy-loaded on demand while remaining precached for offline PWA use.

| Dataset | Coverage | Retained records | Method | License / Attribution | Supported modes |
|---|---|---:|---|---|---|
| Araihazar (`Dataset2.csv`) | Bangladesh | 6,595 | Historical lab | CC BY 4.0 (Jameel 2021, HydroShare) | Map, spatial optimization, village summary |
| Northern Punjab (`2724-3` xlsx) | Pakistan | 20,575 | Historical field kit (ITS Econo Quick) | CC-BY-SA-4.0 (Mushtaq et al. 2022, EarthChem) | Map, spatial optimization |
| Mandari Village | Bangladesh | 236 | Historical lab (+ Arsenator) | BGS/DPHE WC/00/19 acknowledgement | Map, spatial optimization |
| BGS National Survey | Bangladesh | 3,534 (61 districts) | Historical lab (`1,105 < DL`) | BGS/DPHE WC/00/19 acknowledgement | Map, district summary (**local optimization disabled**) |
| California GAMA & DDW | United States (CA) | 16,669 wells (109,103 tests) | Lab (untreated Municipal/Domestic/Monitoring; censoring preserved) | No Restrictions on Public Use (CA SWRCB) | Map, county summary, temporal crossings (**local switching disabled**) |
| USGS WQX 3.0 (NWIS) | United States (CA, NV, ME) | 1,997 wells (2,899 tests) | Lab (monitoring/observation wells) | U.S. Gov Public Domain (17 U.S.C. § 105) | Map, county summary, temporal crossings (**local switching disabled**) |
| Eawag Global Synthesis | Global | 56,190 `1 km²` pixels | 1 km² pixel-averaged compilation | CC0 1.0 Public Domain (Podgorski & Berg 2020) | Map, macro-region summary (**NOT individual wells; switching disabled**) |
| Araihazar Paired (`Dataset1.csv`) | Bangladesh | 943 pairs | Paired field kit & lab | CC BY 4.0 (Jameel 2021, HydroShare) | Field-kit reliability / calibration |
| CGWB 2024 Monitoring | India | 2,007 pairs | Institutional monitoring stations | Aggregate bundled; CSV loaded locally | Temporal monsoon replay |

### Preprocessing scripts

```bash
python3 scripts/preprocess_data.py path/to/Dataset2.csv
python3 scripts/preprocess_pakistan.py path/to/2724-3_ECL_Mushtaq_Well_individual_Dataset_v2.xlsx
python3 scripts/preprocess_hydroshare_paired.py path/to/Dataset1.csv
python3 scripts/preprocess_bgs.py path/to/bgs_national.csv path/to/bgs_mandari.csv
python3 scripts/preprocess_ca_gama.py path/to/ca_gama_ddw_2010_2019_as.csv path/to/ca_gama_program_as.csv
python3 scripts/preprocess_usgs_wqp.py path/to/wqp_us_2018_2025.csv
python3 scripts/preprocess_eawag.py path/to/eawag/data.zip
python3 scripts/india_summary.py path/to/CGWB_Groundwater_Quality_2024_Cleaned.csv
```

### Dataset reconciliation & exclusion notes

1. **Araihazar Lab (`Dataset2.csv`, HydroShare [DOI 10.4211/hs.8e1373d87419447c945625af13f0a2ea](https://doi.org/10.4211/hs.8e1373d87419447c945625af13f0a2ea), CC BY 4.0)**:
   - 6,605 raw rows → 10 excluded (missing coordinates) → **6,595** retained (`<= 10`: 1,735; `> 10–50`: 1,407; `> 50`: 3,453). Two valid geolocated wells with blank/`N.A` installation `Year` (`8450`, `8393`) are retained because `Year` is installation year, not collection date. 32 exact coordinate pairs are shared by 66 wells. Units: `ppb` interpreted 1:1 as `µg/L` for dilute water. Individual test dates unavailable (2000–01 survey context).
2. **Northern Punjab, Pakistan (`2724-3_ECL_Mushtaq_Well_individual_Dataset_v2.xlsx`, EarthChem [DOI 10.26022/IEDA/112724](https://doi.org/10.26022/IEDA/112724), CC-BY-SA-4.0)**:
   - 20,578 aligned data rows across `'2 Sampling Features'` (rows 8..20585) and `'Data '` (rows 10..20587) with **0 positional sample-name mismatches** → 3 excluded (missing coordinates: `KM-90`, `SC-101`, `T5kj30`) → **20,575** retained geolocated well-test records (`<= 10`: 16,170; `> 10`: 4,405; `> 50`: 2,023; recorded `0 µg/L`: 14,314).
   - Joined strictly positionally with stable namespaced IDs `PK-R00001`..`PK-R20578` (never by sample name alone: 17,835 distinct collector names with **983** recurring at differing coordinates; **19,672** distinct exact coordinate pairs with 818 shared pairs). Not claimed as 20,575 unique physical wells.
   - Arsenic measured via **ITS Arsenic Econo Quick** categorical color-chart bins (`0, 10, 20, 25, 50, 100, 200, 300, 400, 500, 1,000 µg/L`), NOT continuous lab measurements. Recorded `0 µg/L` does NOT prove absence of arsenic. Collection dates absent. Secondary analytes preserved: depth (ft), EC (µS/cm), pH, NO₃, Fe, SO₄, F.
3. **BGS/DPHE National Hydrochemical Survey ([BGS download](https://www.bgs.ac.uk/groundwater/download/dphe-bgs-national-hydrochemical-survey/), Technical Report WC/00/19)**:
   - **3,534** boreholes across **61 districts** (`1998-03-06` to `1999-12-08`; `<= 10`: 2,047; `> 10`: 1,487; `> 50`: 881; **1,105** censored `< DL`).
   - **Negative spatial applicability finding**: Median nearest-neighbor distance is **2,956.8 m** (only 267 / 3,534 [7.6%] have any neighbor within 100 m; 385 [10.9%] within 200 m). Neighborhood well-switching optimization (50–200 m) is therefore **disabled** for this dataset; national mapping and 61-district summaries are provided instead.
4. **BGS/DPHE Mandari Village Survey ([BGS download](https://www.bgs.ac.uk/groundwater/download/bangladesh-village-survey/), Technical Report WC/00/19)**:
   - **236** boreholes in Mandari, Lakshmipur (1999; median nearest-neighbor spacing **75.6 m**; lab `> 10`: 211 [89.4%]; `> 50`: 166 [70.3%]; `<= 10`: 25 [10.6%, all censored `< DL`]). Paired Arsenator values also preserved.
5. **HydroShare Paired Field-Kit vs Lab (`Dataset1.csv`, CC BY 4.0)**:
   - 944 raw rows → 1 blank/invalid excluded → **943** valid paired measurements (lab min `0.0 ppb`, 41 at `0.1 ppb`).
6. **India CGWB 2024 ([CGWB](https://cgwb.gov.in/en/ground-water-quality) / [processed CSV](https://github.com/josharu/Ground-Water-Analysis-in-India/blob/main/data/processed/CGWB_Groundwater_Quality_2024_Cleaned.csv))**:
   - 15,185 raw rows → exact trimmed `(State, Station, Latitude, Longitude)` with 1 Pre-Monsoon and 1 Post-Monsoon numeric `As_ppb` (42 ambiguous groups excluded) → **2,007** matched monitoring stations. At 10 µg/L: **13 upward**, **53 downward** (**66 total**); at 50 µg/L: **6 upward**, **19 downward** (**25 total**). 516 pre- and 760 post-monsoon entries report `0.0 ppb` (likely below detection limit). Monitoring stations only — not household drinking wells.
7. **California GAMA & DDW Public-Supply Wells ([Data.CA.gov](https://data.ca.gov/dataset/ground-water-water-quality-results), "No Restrictions on Public Use")**:
   - 109,628 raw rows (`ddw2010-2019` + `gama.csv`) → 525 deduplicated, 0 invalid, 0 blank-unit excluded → **109,103 retained lab tests across 16,669 wells** (`14,175` Municipal, `2,073` Domestic, `222` Monitoring, `181` Irrigation/Industrial, `18` Water Supply Other; dates `2002-01-07` to `2024-11-21`). Note: the `ddw2020-present` CKAN datastore resource returned 0 rows at query time.
   - **Threshold-aware censoring**: Original qualifiers (`=`: 74,095; `<`: 34,864; `ND`: 143; `S`: 1), units, and reporting limits are preserved without zero substitution. Non-detects with missing/zero limit or `DL > threshold` (e.g. `< 12 µg/L` at 10 µg/L) are classified as **`indeterminate`** (**131** observations at 10 µg/L; **128** at 50 µg/L; **92** wells with indeterminate latest reading) and excluded from exceedance denominators and threshold crossings. Latest determinate exceedance: **1,218 / 16,577 (7.3%)** > 10 µg/L and **142 / 16,577 (0.9%)** > 50 µg/L.
   - **Temporal findings**: **11,161** multi-date wells (`10,956` Municipal). Across determinate consecutive tests, **902** wells (**895** Municipal) crossed the `10 µg/L` US EPA MCL (`160` net upward / `178` net downward first→latest for Municipal); **183** (`181` Municipal) crossed `50 µg/L`. Annual determinate raw-water Municipal exceedance persisted at **12.4%–15.4%** (`599–673` wells/year) across 2010–2019.
   - Scope note: Results reflect **untreated ambient groundwater** (public systems may treat or blend before tap delivery); local handpump switching optimization is disabled.
8. **USGS/EPA Water Quality Portal — WQX 3.0 ([waterqualitydata.us](https://www.waterqualitydata.us/), US Federal Public Domain)**:
   - Queried via WQX 3.0 (`providers=NWIS`, `characteristicName=Arsenic`, `siteType=Well`, `CA/NV/ME`, `2018-01-01` to `2025-12-31`): 3,102 raw rows → **197** excluded (non-groundwater: Produced water, Artificial, Surface water) + **6** excluded (`Systematic Contamination`) + **0** blank-unit excluded → **2,899 strict groundwater lab results across 1,997 NWIS monitoring wells** (`256` Not Detected with preserved `Censoring Level` limits 0.1–6.5 µg/L, `0` indeterminate at 10/50 µg/L; `585` Provisional). Same-day status (`Accepted` vs `Provisional`), qualifier, and unit are attributed strictly from the selected winning observation.
   - **Temporal & spatial findings**: **396** multi-date wells; **6** crossed `10 µg/L` (`1` net upward / `2` net downward first→latest) and **5** crossed `50 µg/L`. Latest determinate exceedance: **291 / 1,997 (14.6%)** > 10 µg/L. Median spacing is **1,904 m** and sites are NWIS monitoring/observation wells (not household drinking wells) → local switching optimization disabled.
9. **Eawag Global Groundwater Arsenic Synthesis ([DOI 10.25678/0001ZT](https://doi.org/10.25678/0001ZT), Podgorski & Berg 2020, *Science*, CC0 1.0 Public Domain)**:
   - **56,190** `1 km²` pixel-averaged global groundwater arsenic synthesis points (`10,737` [19.1%] > 10 µg/L; `3,653` [6.5%] > 50 µg/L; South Asia 31.8%, South America 29.5%, East/SE Asia 26.5%, Africa 15.1%, North/Central America 9.2%, Europe 5.2%).
   - Strictly classified as **1 km² spatial pixel averages (NOT individual wells)** with local switching optimization disabled.

## Cross-dataset empirical validation

**Spatial optimization definition**: Historical potential geographic coverage of distinct measured high-arsenic well records by selected lower-arsenic candidate records (`<= 10 µg/L`), using straight-line Haversine distance (`R = 6,371,000 m`), 3D Cartesian spatial grid indexing, deterministic ascending `source_id` tie-breaking, and exact analytical expected random coverage without replacement (`Σ_i [1 - C(N - d_i, k) / C(N, k)]`).

| Dataset (Method) | Demand cutoff | Radius | Budget `k` | Greedy | Density | Analytical random | Avg runtime (Node 24) |
|---|---|---:|---:|---:|---:|---:|---:|
| Araihazar (Lab, n=6,595) | `> 10 µg/L` | 50 m | 20 | 249 | 158 | 49.2 | ~25 ms |
| Araihazar (Lab, n=6,595) | `> 10 µg/L` | **100 m** | **20** | **641** | **339** | **162.5** | ~22 ms |
| Araihazar (Lab, n=6,595) | `> 10 µg/L` | 200 m | 20 | 1,477 | 700 | 458.6 | ~26 ms |
| Araihazar (Lab, n=6,595) | `> 50 µg/L` | **100 m** | **20** | **497** | **313** | **91.0** | ~16 ms |
| Northern Punjab (Kit, n=20,575) | `> 10 µg/L` | 50 m | 20 | 527 | 260 | 33.4 | ~118 ms |
| Northern Punjab (Kit, n=20,575) | `> 10 µg/L` | **100 m** | **20** | **1,195** | **519** | **98.2** | ~107 ms |
| Northern Punjab (Kit, n=20,575) | `> 10 µg/L` | 200 m | 20 | 1,956 | 195 | 212.4 | ~126 ms |
| Northern Punjab (Kit, n=20,575) | `> 50 µg/L` | **100 m** | **20** | **722** | **208** | **31.3** | ~100 ms |
| Northern Punjab (Kit, n=20,575) | `> 50 µg/L` | 100 m | 50 | 1,159 | 328 | 76.0 | ~111 ms |
| Mandari Village (Lab, n=236) | `> 10 µg/L` | 100 m | 20 | 27 | 27 | 21.6 | ~0.4 ms |
| Mandari Village (Lab, n=236) | `> 10 µg/L` | 200 m | 5 | 48 | 42 | 21.6 | ~0.4 ms |
| Mandari Village (Lab, n=236) | `> 50 µg/L` | 200 m | 20 | 65 | 65 | 54.6 | ~0.5 ms |
| BGS National (Lab, n=3,534) | *N/A* | *N/A* | *N/A* | *Disabled* | *Disabled* | *Disabled* | Median spacing 2,957 m |

*Notes*: Earlier planning brief numbers (`6,593` wells; `502 / 315 / 91.5`) were not reproduced under canonical 6,595-well retention and exact Haversine geometry. In Northern Punjab at 200 m (`k=20`), naive density ranking performs worse than random (`195` vs `212.4`) because top-density candidates pile into one single hotspot cluster, whereas greedy spreads coverage to `1,956`. In Mandari Village, 89.4% of boreholes exceed 10 µg/L and only 25 candidates exist, so coverage is inherently constrained and greedy matches density at `k=20`. These figures measure historical straight-line coverage only — they do **not** establish households served, people saved, walking distance, current accessibility, or current water safety.

### Field-kit reliability validation (`HydroShare Dataset 1`, n = 943)

| Threshold (Strict `kit > T`) | TP | FN | FP | TN | Sensitivity (95% CI) | Specificity (95% CI) | FNR | FPR | PPV | NPV |
|---|---:|---:|---:|---:|---|---|---|---|---|---|
| `> 10 µg/L` | 716 | 21 | 22 | 184 | 97.2% [95.7%, 98.1%] | 89.3% [84.4%, 92.8%] | 2.8% | 10.7% | 97.0% | 89.8% |
| `> 50 µg/L` | 421 | 29 | 74 | 419 | 93.6% [90.9%, 95.5%] | 85.0% [81.6%, 87.9%] | 6.4% | 15.0% | 85.1% | 93.5% |

Key conditional laboratory exceedance rates (Wilson 95% CIs):
- `Kit = 0 µg/L` (`n = 143`): **4.2%** (`6/143`, CI `[1.9%, 8.9%]`) exceeded `10 µg/L` in lab; **0.0%** exceeded `50 µg/L`.
- `Kit = 10 µg/L` (`n = 62`): **24.2%** (`15/62`, CI `[15.2%, 36.2%]`) exceeded `10 µg/L` in lab.
- `Kit = 25 µg/L` (`n = 108`): **85.2%** (`92/108`, CI `[77.3%, 90.7%]`) exceeded `10 µg/L` in lab.
- `Kit = 50 µg/L` (`n = 135`): **19.3%** (`26/135`, CI `[13.5%, 26.7%]`) exceeded `50 µg/L` in lab.

**Transferability warning**: These empirical rates characterize the Araihazar paired study only and must **not** be automatically transferred to Pakistan EarthChem 2724 (`ITS Arsenic Econo Quick`) or other kits without instrument- and site-specific paired laboratory validation.

## Evidence authority, freshness, and invalidation rules

- **Authority hierarchy** (verified): `lab` (4) > `institutional` (3) > `field_kit` (2) > `user_entry` (1) > `pending_review` (0).
- **Conflict resolution policy**: Pending low results and newer lower-authority low results never clear higher-authority verified exceedances. Furthermore, a lower-authority elevated reading occurring on or after an authoritative verified low reading (for example, verified `lab = 5 µg/L` → verified `field_kit = 100 µg/L` → verified `field_kit = 5 µg/L`) remains an **unresolved elevated conflict** and cannot be silently erased by a subsequent lower-authority low reading; only a strictly newer verified measurement of equal or higher authority than the top verified tier (e.g., a newer verified `lab` result) resolves it. Equal-authority same-date ties resolve conservatively (higher concentration wins) and flag conflict.
- **Freshness policy**: Default **365 days** (configurable `180 / 365 / 730` days; explicitly a demonstration policy assumption, not a universal retesting interval). Unknown, historical, seasonal-only, invalid, expired, and future dates cannot authorize plans; future dates are rejected on ingest and quarantined by the engine. Startup and lifecycle (`visibilitychange`, `focus`, periodic check) freshness reassessment automatically suspends active plans whose evidence has expired.
- **Invalidation & transactional settings**: Pure `planBatch` and `planReevaluation` functions execute inside single atomic Dexie transactions. Settings changes use `updateSettingsTransactionally()`, committing settings (`db.appState`), plan updates, and tasks together so displayed policy settings can never diverge from stored plans if a transaction fails. Missing/approximate/non-demo-synthetic demand coordinates suspend plans (`unresolved_location`). Suspended plans never silently reactivate. Replacement candidates stay `pending` (`access_verified: false`).

## Local storage, governance limitations, licenses, and AI disclosure

- **Real-world operational workflow intentionally outside this prototype**: Aquifer does **not** implement authenticated user roles, laboratory chain-of-custody verification, legal well-sharing consent capture, creation of real household switching plans, or supervisory approval workflows to promote `pending` replacement candidates to `active`. Those governance and safety-certification steps require an institutional field system outside this offline browser prototype.
- **Local browser storage only**: Aquifer stores operational imports, demo plans, persisted settings, and tasks in IndexedDB within one browser profile/origin. It does **not** provide multi-user sync, cross-device notifications, shared institutional audit logs, authentication, or encrypted shared storage. Use **Backup JSON** in `#replay` for local backups and avoid real sensitive household data.
- **Third-party assets**: `tesseract.js` & `tesseract.js-core` (Apache 2.0, `public/ocr/LICENSE.md`), `@tesseract.js-data/eng` (Apache 2.0), Noto Sans Latin/Bengali/Devanagari + Manrope + Newsreader fonts (SIL OFL, `public/fonts/*-LICENSE`).
- **AI disclosure**: AI coding assistants (OpenAI Codex during initial development; Google Antigravity during corrective integration, dataset expansion, testing, and hardening) assisted with implementation, verification, draft translations, and documentation. Tesseract runs locally for English OCR; optional browser translation uses an installed local model. No generative AI model selects wells, assigns permissions, sets thresholds, or approves plans.
