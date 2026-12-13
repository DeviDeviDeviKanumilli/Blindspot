# Aquifer

[Live app](https://aquifer-field.vercel.app) · [Submission brief](SUBMISSION.md)

**Aquifer** is an offline fieldwork prototype that helps groundwater-testing teams prioritize candidate sources for reverification, preserve measurement history, and identify intervention plans requiring reassessment when new evidence arrives.

Historical measurements, unverified uploads, and fictional demonstrations cannot establish current drinking-water safety. Aquifer does not issue drinking-water recommendations.

## Quick start

Use **Node 24** and Python 3 (for reproducible data preprocessing).

```bash
npm ci
npm test                 # Run automated unit & engine acceptance tests
npm run dev              # Development server
npm run build            # TypeScript check + production PWA build
npm run preview          # Serve production build locally for offline testing
node scripts/baseline.mjs # Reproduce canonical Araihazar geographic benchmarks
```

For offline verification, run `npm run build` and `npm run preview`, open the preview URL on `localhost` or HTTPS, wait for **`Offline ready (cached)`** in the header, disable the network, and reload. Offline operation is only available after the first successful online load populates the service-worker cache.

## Field workflow

1. **Overview & Well explorer (`#overview`, `#map`)**: Explore 6,595 geolocated historical survey records from Araihazar, Bangladesh (clearly marked as historical) or locally imported operational records (with fictional `DEMO-` records excluded). Set arsenic threshold (`10` or `50 µg/L`), straight-line search radius (`50`, `100`, or `200 m`), freshness policy (`180`, `365`, or `730` days), and inspection budget (`5`–`100` sites).
2. **Import data (`#ingest`)**: Ingest CSV, GeoJSON Point FeatureCollections, manual entries, English PNG/JPEG lab sheets, or single-page PDFs (all processed locally on device). Set an optional dataset/organization namespace, country/region, source type (`drinking_well` vs `monitoring_well`), and location precision to prevent cross-survey ID collisions. Approving commits a human-reviewed transcription as **`pending_review`** — it does not authenticate laboratory provenance.
3. **Replay & invalidation (`#replay`)**:
   - **India CGWB 2024**: Displays precomputed aggregate seasonal transitions across 2,007 uniquely matched monitoring stations (not household drinking wells). Supply the linked processed CSV locally to run row-level replay and export station review tasks.
   - **Fictional household plan suspension**: Isolated `DEMO-` namespace demonstrating operational invalidation. Recording an elevated test (e.g. `85 µg/L`) suspends all dependent active plans, preserves prior evidence and status history, keeps replacement candidates **`pending`** (`access_verified: false`), and queues deterministic verification tasks. Changing global threshold, radius, or freshness policy automatically reevaluates active plans.
4. **Field cards (`#cards`)**: Generate A4 (2-up) or A5 (1-up) printable cards in English plus bundled Bengali (`বাংলা`) and Hindi (`हिन्दी`) draft packs using local OFL fonts. Optional on-device drafting uses the browser `Translator` API only if a compatible local model is installed; all non-English and browser-generated translations are explicitly labeled **`Draft · Unreviewed translation`** and require native-speaker review.

## Canonical datasets, exclusions, and reproducibility

### 1. Bangladesh — Araihazar historical survey

- **Source**: M. Y. Jameel (2021), [*Groundwater arsenic measurements from Araihazar, Bangladesh*](https://doi.org/10.4211/hs.8e1373d87419447c945625af13f0a2ea) (`Dataset2.csv`), HydroShare, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- **Reproduce**: `python3 scripts/preprocess_data.py path/to/Dataset2.csv` (generates `src/data/bd.json`, `src/data/villages.json`, and `src/data/bd_meta.json`).
- **Record reconciliation**:
  - Raw rows: **6,605**
  - Excluded (missing/invalid coordinates): **10**
  - Excluded (invalid/negative arsenic): **0**
  - Excluded (missing/duplicate `Well_ID`): **0**
  - **Canonical retained wells**: **6,595** (`<= 10 µg/L`: 1,735; `> 10–50 µg/L`: 1,407; `> 50 µg/L`: 3,453; total `> 10 µg/L`: 4,860).
  - Note on 6,593 vs 6,595: Two valid geolocated wells (`Well_ID` `8450` at 12 ppb and `8393` at 215 ppb) have blank/`N.A` values in the `Year` column. Because `Year` records well installation year rather than sample collection date, both valid geolocated wells are retained.
  - Coordinate note: 32 exact `(Latitude, Longitude)` pairs are shared by 66 distinct `Well_ID`s (retained as distinct records).
  - Units & dates: Reported in `ppb` and interpreted 1:1 as `µg/L` for dilute groundwater screening. Individual sample collection dates are not established by `Dataset2.csv` (original field study context: 2000–01, [DOI 10.1016/j.scitotenv.2013.12.049](https://doi.org/10.1016/j.scitotenv.2013.12.049)). No current access or operating status is inferred.

### 2. Canonical optimization benchmarks

**Exact definition**: Historical potential geographic coverage of distinct measured high-arsenic well locations by selected historical lower-arsenic candidate wells (`<= 10 µg/L`), using straight-line Haversine distance (`R = 6,371,000 m`), a 3D Cartesian spatial grid index, deterministic ascending `source_id` tie-breaking, and exact analytical expected random coverage under uniform sampling without replacement (`Σ_i [1 - C(N - d_i, k) / C(N, k)]`).

Reproduce the full table with `node scripts/baseline.mjs`:

| Demand cutoff | Radius | Budget `k` | Greedy coverage | Density ranking | Analytical random mean |
|---|---:|---:|---:|---:|---:|
| `> 10 µg/L` (4,860 wells) | 50 m | 20 | 249 | 158 | 49.2 |
| `> 10 µg/L` | **100 m** | **20** | **641** | **339** | **162.5** |
| `> 10 µg/L` | 100 m | 50 | 1,302 | 681 | 377.2 |
| `> 10 µg/L` | 200 m | 20 | 1,477 | 700 | 458.6 |
| `> 50 µg/L` (3,453 wells) | 50 m | 20 | 202 | 155 | 26.3 |
| `> 50 µg/L` | **100 m** | **20** | **497** | **313** | **91.0** |
| `> 50 µg/L` | 100 m | 50 | 944 | 510 | 213.1 |
| `> 50 µg/L` | 200 m | 20 | 1,147 | 463 | 273.9 |

Nearest-well geographic baseline (`> 50 µg/L` wells with at least one `<= 10 µg/L` historical well within straight-line radius): **1,096 / 3,453 (31.7%)** at 50 m, **1,929 (55.9%)** at 100 m, and **2,830 (82.0%)** at 200 m.

Earlier planning figures (`6,593` wells; `502 / 315 / 91.5`) were not reproduced under canonical 6,595-well retention and exact Haversine geometry. These figures measure historical straight-line well-location coverage only — they do **not** establish households served, people saved, actual walking distance, current accessibility, current water safety, actual well switching, or a novel algorithm.

### 3. India — CGWB 2024 seasonal monitoring replay

- **Official agency source**: [Central Ground Water Board (CGWB), India](https://cgwb.gov.in/en/ground-water-quality)
- **Processed CSV mirror**: [`CGWB_Groundwater_Quality_2024_Cleaned.csv`](https://github.com/josharu/Ground-Water-Analysis-in-India/blob/main/data/processed/CGWB_Groundwater_Quality_2024_Cleaned.csv)
- **Redistribution policy**: Individual monitoring-station records are **not** bundled because data-specific redistribution rights for the third-party processed derivative have not been independently verified. Only precomputed aggregate statistics (`src/data/transitions.json`) are bundled; users can load the CSV locally in `#replay` for row-level replay.
- **Reproduce**: `python3 scripts/india_summary.py path/to/CGWB_Groundwater_Quality_2024_Cleaned.csv`
- **Verified results** (15,185 raw rows → exact trimmed `(State, Station, Latitude, Longitude)` with exactly 1 `Pre-Monsoon` and 1 `Post-Monsoon` valid non-negative `As_ppb`; 42 ambiguous duplicate groups and 713 missing-identity rows excluded):
  - **2,007** uniquely matched monitoring stations.
  - At **10 µg/L**: 85 above pre-monsoon → 45 above post-monsoon (**13 upward**, **53 downward**, **66 total** crossings).
  - At **50 µg/L**: 28 above pre-monsoon → 15 above post-monsoon (**6 upward**, **19 downward**, **25 total** crossings).
  - Zero-value note: **516** pre-monsoon and **760** post-monsoon records report `0.0 ppb` (likely below detection limit / censoring convention; preserved as reported without imputation).
  - Scope note: These are institutional groundwater monitoring stations, not verified household drinking-water wells.

## Evidence authority, freshness, and invalidation rules

- **Authority hierarchy** (verified readings): `lab` (4) > `institutional` (3) > `field_kit` (2) > `user_entry` (1) > `pending_review` (0).
- **Conservative invariants**:
  - Pending low results and newer, lower-authority low results **never** clear a higher-authority verified exceedance.
  - Newer (or undated) credible elevated readings (verified lower-authority or `pending_review`) flag a conflict, suspend dependent active plans, and generate review tasks while preserving verification labels.
  - Equal-authority, same-date conflicting observations resolve conservatively (higher concentration wins) and flag conflict when disagreeing across the active threshold.
  - Resolution is deterministic and strictly invariant to input row order.
  - All historical measurements are preserved (append-only; superseded evidence is never deleted).
- **Freshness policy**: Default **365 days** (configurable to `180`, `365`, or `730` days). This is a **demonstration policy assumption**, not a universally established scientific retesting interval. Unknown dates, historical survey records, seasonal-only labels (`2024 pre-monsoon`), invalid calendar dates, expired tests, and future-dated records cannot authorize operational plans; future-dated inputs are rejected on ingestion and quarantined by the evidence engine.
- **Invalidation & routing**:
  - Plan updates run via pure functions (`planBatch`, `planReevaluation`) committed atomically in a single IndexedDB transaction.
  - Missing, approximate, obfuscated, village-centroid, or non-demo synthetic demand coordinates cannot validate routing; affected plans are suspended with `geographical_status: "unresolved"` and an `unresolved_location` task.
  - Previously suspended plans never reactivate silently.
  - Replacement candidates remain **`pending`** with `access_verified: false` until verified by a fieldworker; if none exist within `radius`, a `no_alternative` task is created.
  - Completing a verification task tracks follow-up only and never certifies drinking-water safety.

## Architecture and known limitations

- **Local browser storage only**: Aquifer stores operational imports, demo scenarios, plans, and tasks in local IndexedDB within one browser profile/origin. It does **not** provide multi-user synchronization, cross-device household notifications, shared institutional audit logs, authentication, or encrypted shared storage. Use the **Backup JSON** export in `#replay` for local backups, and do not enter real sensitive personal or household data into this public prototype.
- **Offline OCR & translation**: Local OCR bundles English trained data only (`@tesseract.js-data/eng`), supports PNG, JPEG, and single-page PDFs (up to 15 MB), and requires human review of every field. Optional browser translation requires a locally installed browser Translator model; fixed English/Bengali/Hindi packs remain available offline. Bengali and Hindi strings require native-speaker review before field distribution.

## Third-party assets and AI disclosure

- **Bundled local assets**: `tesseract.js` and `tesseract.js-core` (Apache 2.0, `public/ocr/LICENSE.md`), English trained data (`@tesseract.js-data/eng`, Apache 2.0), and Noto Sans Latin, Bengali, Devanagari, Manrope, and Newsreader fonts (SIL OFL, `public/fonts/*-LICENSE`).
- **AI disclosure**: AI coding assistants (OpenAI Codex during initial development; Google Antigravity during corrective integration, testing, and hardening) assisted with implementation, verification, draft translations, and documentation. Tesseract runs locally for English OCR; optional browser translation uses an installed local model. No generative AI model selects wells, sets thresholds, assigns permissions, or approves intervention plans.

## Deployment

The app is a static build of `dist/`. Run `npm ci && npm test && npm run build` and deploy `dist/` to the static host (documented deployment: `https://aquifer-field.vercel.app`). Never include raw third-party station CSVs or sensitive test data in `dist/`.
