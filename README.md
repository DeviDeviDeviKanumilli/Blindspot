# Aquifer

Aquifer is an offline fieldwork prototype for groundwater-testing teams. It helps teams prioritize sources for retesting, preserve measurement history with explicit rules for which evidence takes precedence, and flag intervention plans for reassessment when new evidence arrives.

[Live app](https://aquifer-field.vercel.app) · [Submission brief](SUBMISSION.md)

> Historical measurements, field-kit screening bins, unverified uploads, and fictional demonstrations cannot establish current drinking-water safety. Aquifer does not issue drinking-water recommendations.

![Illustrated river valley cutaway showing a hand-pump well and a roofed stone well with a bucket, both reaching the aquifer below.](docs/media/aquifer-landscape.png)

[Why Aquifer exists](#why-aquifer-exists-a-groundwater-crisis-that-outlasted-the-headlines) · [Quick start](#quick-start) · [Field workflow](#field-workflow) · [Datasets](#unified-international-dataset-registry-and-reproducibility) · [Validation](#cross-dataset-empirical-validation) · [Evidence rules](#evidence-authority-freshness-and-invalidation-rules) · [Storage and licenses](#local-storage-governance-limitations-licenses-and-ai-disclosure) · [References](#references-and-data-sources)

## Why Aquifer exists: a groundwater crisis that outlasted the headlines

During the late twentieth century, Bangladesh expanded its use of tube wells to reduce reliance on surface water contaminated with disease-causing microorganisms. By the 1990s, widespread naturally occurring arsenic contamination had emerged as a major public-health crisis. Decades later, the emergency has outlasted the initial wave of public attention. A 2023 randomized study reported that mass testing and information campaigns had received relatively little attention in recent years, despite continued exposure [1–3].

**An estimated 140 million people in at least 70 countries have consumed drinking water with arsenic concentrations above the WHO provisional guideline of 10 µg/L.** Independent global modeling estimates that 94–220 million people are potentially exposed to elevated groundwater arsenic [1, 4].

Chronic arsenic exposure can cause arsenic poisoning, skin lesions, and cancer, and is associated with cardiovascular disease and developmental harm [1]. Despite the magnitude of this crisis, it no longer receives the widespread attention that accompanied its initial discovery in Bangladesh. The disappearance of a crisis from the headlines does not mean that the underlying problem has been resolved.

### An overlooked opportunity for intervention

The problem is not always a complete absence of alternative water sources. Arsenic concentrations can vary substantially between neighboring wells, meaning that communities exposed to elevated arsenic concentrations may already have access to potentially safer groundwater sources nearby.

Research in Bangladesh and the Punjab plains demonstrates the potential of targeted testing, communication, and switching to lower-arsenic sources [3, 5–8]. A randomized controlled trial published in *PNAS Nexus* in 2023 found that a low-cost informational intervention reduced drinking-water arsenic exposure in Bangladesh [3].

However, identifying suitable alternatives requires more than displaying historical measurements on a map. Field teams must determine which sources should be prioritized for testing, account for measurement uncertainty, preserve historical evidence, and reassess previously identified alternatives when new measurements become available.

### What makes Aquifer different

Aquifer focuses on two decisions that arise when testing resources are limited: which potential lower-arsenic wells should be retested first, and which field-kit measurements should receive laboratory confirmation.

Existing tools address related problems. [Nolkup](https://doi.org/10.1021/acs.est.5c06441) makes Bangladesh's national groundwater test data accessible through anonymized village-level views and highlights mitigation options. [iArsenic](https://iarsenic.com/) estimates arsenic risk from well depth, location, and platform staining. The Nolkup research also identifies optimization of deep-well allocation as an opportunity for further development. Aquifer is complementary to these efforts: it implements and benchmarks retesting and laboratory-confirmation prioritization using historical measurements, rather than predicting the safety of an untested well or optimizing the installation of new wells.

- **Unified Global Atlas:** Explore over 200,000 mapped records and aggregated observations, with 16 core datasets supporting the platform's mapping and seasonal analyses, plus associated regional views. The atlas supports interactive geographic overlays, searchable layers, spatial clustering, and overlapping-observation inspection.
- **Mathematical optimization:** Prioritize candidate wells for retesting using budget-constrained maximum coverage. Across 38 benchmark configurations solved exactly with HiGHS, the greedy algorithm achieved 98–100% of optimal historical geographic coverage where the optimum was nonzero.
- **Statistical analysis:** Analyze 943 paired field-kit and laboratory measurements, including sensitivity, specificity, false-positive and false-negative rates, and conditional exceedance probabilities with Wilson 95% confidence intervals.
- **Laboratory-confirmation ranking:** Prioritize measurements for verification. In retrospective five-fold cross-validation at 10 µg/L, selecting 20% of observations captured an expected 73.9% of classification errors (3.70 times random selection); geographic block holdout yielded 68.4%.
- **Temporal analysis:** Investigate seasonal changes, historical threshold crossings, and measurement histories across monitoring networks.
- **Community-led data collection:** Import CSV, GeoJSON, supported photographs and single-page PDFs, or enter measurements manually. On-device OCR and human-reviewed transcription preserve provenance and verification status. Imports remain local to the browser and are not synchronized across users.
- **Dynamic evidence management:** Preserve measurement histories, flag conflicting or stale observations, and demonstrate how new evidence can suspend fictional intervention plans and generate follow-up verification tasks.
- **Field-ready exports:** Generate inspection priorities and printable multilingual field cards with QR links for eligible historical records.
- **Offline functionality:** Use cached datasets, mathematical and statistical tools, on-device OCR, and fieldwork features without connectivity after initial caching. External basemap tiles are not guaranteed offline.

See [RESULTS.md](RESULTS.md) for reproducible experiments, baseline comparisons, and scientific limitations.

The intended long-term outcome is reduced arsenic exposure through independently verified, accessible alternative water sources. Current laboratory confirmation, other chemical and microbial hazards, accessibility, and consent must be assessed before any real-world switching recommendation.

Aquifer is a fieldwork prototype and has not yet demonstrated reductions in human exposure, arsenic poisoning, or disease. Its empirical validation measures historical geographic coverage, measurement reliability, and testing prioritization rather than realized public-health outcomes.

## Quick start

Use **Node 24**. Data preprocessing also requires **Python 3**.

```bash
npm ci
npm run dev
```

### Build and verify

```bash
npm test
npm run build
node scripts/check-release.mjs
```

The test suite covers unit behavior, invalidation, adapters, and cross-dataset cases. The build runs the TypeScript check and produces the PWA with lazy dataset chunks. The release script checks that the built files match the Workbox precache. The GitHub verification workflow runs the same three checks with Node 24 and Python 3.12.

Run `node scripts/baseline.mjs` to reproduce the canonical cross-dataset benchmarks and timings.

### Check offline mode

1. Run `npm run build` and `npm run preview`. Open the preview while online on `localhost` or HTTPS.
2. In **Workspace settings**, wait for **`Offline ready (app, OCR & datasets cached)`**.
3. Disconnect from the network and reload.

Online, Terrain uses OpenFreeMap and Streets uses OpenStreetMap. The coordinate grid remains available offline and when the tile provider is unavailable.

## Field workflow

```mermaid
flowchart TD
    datasets["Bundled datasets"] --> map["Explore map"]
    imports["Import and approve transcription"] --> pending["Local imports · pending review"]
    pending --> map
    map --> review["Field review"]
    map -->|Select wells or use Plan inspections| cards["Export or print field cards"]
    classDef source fill:#e6eef9,stroke:#5a79a2,color:#203b59
    classDef action fill:#e0f2eb,stroke:#438773,color:#154b3c
    class datasets,imports,pending source
    class map,review,cards action
```

### Explore (`#map` and `#map/atlas`)

Explore opens on the interactive globe (`#map`), showing the geographical footprint of available groundwater datasets. From the globe, open an individual country or survey, or launch the **Unified Global Atlas (`#map/atlas`)** to browse all canonical international datasets on one map with progressive spatial clustering, geometry-distinguished evidence types (laboratory surveys, field-kit screening, monitoring stations, and isolated 1 km² Eawag synthesis cells), searchable layer toggles, overlapping-observation inspection, and built-in offline coastline fallback when tile providers are unavailable.

Set the **arsenic threshold** to **10 or 50 µg/L** in the atlas/map controls or **Workspace settings → Arsenic threshold**. Fresh workspaces start at **10 µg/L** and retain the selected value across reloads.

### Choose a dataset

The registry covers **16 core datasets** (15 named map datasets plus India CGWB 2024 seasonal review) along with **18 French ADES regional partitions** (`9,733` stations, 2024) and **16 country views** of the canonical UNEP GEMStat groundwater archive:

- **Bangladesh:** Araihazar lab (6,595), Araihazar field-kit readings (46,976), Mandari Village (236), BGS National Survey (3,534), BGS Special Study Areas (270 mapped wells), BWDB monitoring network (113), and Araihazar paired field-kit/lab (943 pairs).
- **Other map datasets:** Northern Punjab, Pakistan (20,575 records), Cambodia WellMap (41,957), Vietnam Red River Delta (512), Comarca Lagunera, Mexico (116), California GAMA & DDW (16,669 wells / 109,103 tests), national USGS/NWIS WQX 3.0 (**6,300 wells / 11,096 measurements** across 49 states + DC), and France ADES (9,733 stations across 18 `fr-*` regional partitions).
- **Multi-country and global:** UNEP GEMStat (3,216 groundwater stations / 30,671 tests across 16 countries; `gems-*` country views filter this canonical archive without double-counting) and Eawag Global Synthesis (56,190 1 km² pixels).

Counts describe retained records, observations, stations, or pixels as labeled; they do not always represent unique physical wells. Local imports are listed separately as opt-in pending-measurement screening; `DEMO-` records are excluded. India CGWB (2,007 paired stations) supports seasonal review rather than well-level map view. Only scientifically applicable modes are enabled per dataset.

### Import (`#ingest`)

The intake form starts empty. Fictional `SAMPLE-` rows are kept out of operational intake. Enter readings manually or import CSV, GeoJSON Point FeatureCollections, English PNG/JPEG lab sheets, or single-page PDFs. All processing happens on the device.

Use a stable dataset or organization namespace (`requireNamespace: true`) to avoid ID collisions across surveys. CSV and GeoJSON imports preserve optional `sample_event_id` values through parsing, editing, and storage so independent replicate samples can be distinguished from duplicate imports. Set the country or region, source type (`drinking_well` or `monitoring_well`), and location precision during intake.

Approving a transcription records the human-reviewed result as **`pending_review`**. Laboratory provenance still needs verification.

#### Import a local CSV or GeoJSON

1. Open **Import**, click **Choose file**, and select a CSV or a GeoJSON Point `FeatureCollection`. Files are parsed in the browser; review the rows and correct any flagged values.
2. Enter a **Dataset / org namespace** and select **Approve transcription**. Use the same namespace for later readings from the same survey. Aquifer stores the reviewed readings in this browser as `pending_review`.
3. Open **Explore**, click the current dataset button to open **Datasets**, and choose **Local imports** (**Stored on this device**) to inspect the imported readings.
4. Imports stay in the same browser profile across reloads. To work offline, visit while online, open **Settings**, and wait for **`Offline ready (app, OCR & datasets cached)`**. Then disconnect and reload. Clearing the site's browser storage removes local imports.

### Review and validation

Field review (`#replay`) includes the survey map, verification queue and kit calibration. Dashboard (`#replay/overview`) compares four monitoring networks and contains monsoon replay, the isolated plan demonstration and evidence notes.

- **India CGWB 2024**: `#replay/overview` shows precomputed aggregate transitions from `src/data/transitions.json` for 2,007 matched monitoring stations; the aggregate contains no station-level rows. Its CSV input parses a processed CSV locally in the browser for row-level replay and export. The separate `#replay/india` view loads six bundled season files—`src/data/india-pre-01.json` through `india-pre-03.json` and `src/data/india-post-01.json` through `india-post-03.json`—and replays the 2,007 paired stations. These are monitoring stations, not household wells.
- **Fictional household plan suspension**: Isolated `DEMO-` namespace demonstrating operational invalidation. Recording `85 µg/L` suspends 3 active plans, preserves prior evidence and status history, keeps replacement candidates **`pending`** (`access_verified: false`), and queues deterministic verification tasks. Changing global threshold, radius, or freshness policy automatically reevaluates active plans.
- **Field-kit reliability vs lab assay (`HydroShare Dataset 1`, n = 943)**: Confusion matrices, sensitivity/specificity/FNR/FPR/PPV/NPV, and conditional laboratory exceedance probabilities with Wilson 95% confidence intervals.

### Field cards (`#cards`)

Start with Araihazar or select one of 14 eligible datasets. Eawag pixels are excluded. In Explore, open a well, check multiple search results, toggle individual points with **Select for cards**, or send the current candidate list from **Plan inspections**. Candidate lists replace the active dataset selection. Other datasets retain their own selection in this browser tab. Local records, operational plans and fictional samples have separate sources. Historical records require current verification.

- Filter by place, ID, verification, date, classification and numeric range. Censored results are excluded from numeric ranges. Select all filtered adds matches to the selection. CSV includes the full selection. Use the batch selector for PDF and print jobs over 100 records. Only historical cards on HTTPS include QR links.
- Generate A4 or US Letter (2-up) or A5 (1-up) printable cards in English plus bundled Bengali (`বাংলা`) and Hindi (`हिन्दी`) draft packs using local OFL fonts. Optional browser translation uses a locally installed Translator model only when available; all non-English and generated translations are explicitly labeled **`Draft · Unreviewed translation`**.

![Illustrated workflow showing wells selected in Explore, the selection opened in Field cards, and a printable PDF prepared.](docs/media/field-cards.gif)

## Unified international dataset registry and reproducibility

The datasets share one normalized schema and metadata registry (`src/data/registry.ts`). Larger map datasets load on demand and are precached for offline PWA use.

| Dataset | Coverage | Retained records | Method | License / Attribution | Supported modes |
|---|---|---:|---|---|---|
| Araihazar (`Dataset2.csv`) | Bangladesh | 6,595 | Historical lab | CC BY 4.0 (Jameel 2021, HydroShare) | Map, spatial optimization, village summary |
| Northern Punjab (`2724-3` xlsx) | Pakistan | 20,575 | Historical field kit (ITS Econo Quick) | CC-BY-SA-4.0 (Mushtaq et al. 2022, EarthChem) | Map, spatial optimization |
| Mandari Village | Bangladesh | 236 | Historical lab (`DL=30 µg/L`) + Arsenator | BGS/DPHE WC/00/19 acknowledgement | Map, spatial optimization (`50 µg/L` valid; `0` at `10 µg/L`) |
| BGS National Survey | Bangladesh | 3,534 (61 districts) | Historical lab (`1,105 < DL`) | BGS/DPHE WC/00/19 acknowledgement | Map, district summary (**local optimization disabled**) |
| BGS Special Study Areas | Bangladesh | 270 mapped wells and one river sample retained in the source CSV | Historical lab (92 well samples below detection limits) | BGS/DPHE WC/00/19 acknowledgement | Map and district summary |
| BWDB Water-Quality Monitoring Network | Bangladesh | 113 boreholes | Historical lab (18 below detection limits) | BGS/DPHE WC/00/19 acknowledgement | Map and district summary |
| Cambodia WellMap (2010) | Cambodia | 41,957 (24 provinces) | Mixed UNICEF kits + RDI DWQI (`3,335` centroids flagged) | CC-BY-4.0 (Open Development Cambodia) | Map, province summary (**local switching disabled**) |
| Vietnam Red River Delta | Vietnam | 512 (16 provinces) | Historical ICP-MS lab (Winkel et al. 2011) | PNAS / Eawag Open Research | Map, province summary (**local switching disabled**) |
| Comarca Lagunera | Mexico | 116 (Coahuila/Durango) | Lab As + Fluoride monitoring design (`αw` weights) | CC BY 4.0 (Zenodo `23424291`) | Map, water-use summary (**local switching disabled**) |
| UNEP GEMStat GFQA v3 | 16 Countries (MX + Europe) | 3,216 stations (30,671 tests) | Groundwater lab monitoring (`17,310 < DL`, `mg/l` preserved) | CC BY 4.0 (Zenodo `18459694`) | Map, country summary, temporal crossings (**local switching disabled**) |
| California GAMA & DDW | United States (CA) | 16,669 wells (109,103 tests) | Lab (untreated Municipal/Domestic/Monitoring; censoring preserved) | No Restrictions on Public Use (CA SWRCB) | Map, county summary, temporal crossings (**local switching disabled**) |
| USGS WQX 3.0 (NWIS) | United States (49 states and D.C., no qualifying Alaska results) | 6,300 wells (11,096 eligible measurements) | Lab (USGS/NWIS monitoring and observation wells) | U.S. Federal Public Domain (17 U.S.C. § 105) | Map, county summary, temporal crossings (**local switching disabled**) |
| Eawag Global Synthesis | Global | 56,190 `1 km²` pixels | 1 km² pixel-averaged compilation | CC0 1.0 Public Domain (Podgorski & Berg 2020) | Map, macro-region summary (**NOT individual wells; switching disabled**) |
| Araihazar Paired (`Dataset1.csv`) | Bangladesh | 943 pairs | Paired field kit & lab | CC BY 4.0 (Jameel 2021, HydroShare) | Map with field-kit categories and laboratory values, field-kit reliability in Replay |
| Araihazar extended field-kit survey | Bangladesh | 46,976 readings | Historical field-kit categories | CC BY 4.0 ([Knappett et al. 2024, HydroShare](https://doi.org/10.4211/hs.48e779d1aeac49609e3077625092e31b)) | Map and union summary |
| France ADES Groundwater (18 regions) | France (18 `fr-*` regions) | 9,733 stations (2024) | National monitoring lab (`< DL` preserved) | Licence Ouverte 2.0 (Eaufrance / BRGM Hub'Eau) | Map, commune summary (**local switching disabled**) |
| CGWB 2024 Monitoring | India | 2,007 paired stations | Institutional monitoring stations | CGWB 2024 source and processed mirror; specific reuse terms unverified | Temporal replay (`#replay`, `#replay/india`) |

### Preprocessing scripts

```bash
python3 scripts/preprocess_data.py path/to/Dataset2.csv
python3 scripts/preprocess_pakistan.py path/to/2724-3_ECL_Mushtaq_Well_individual_Dataset_v2.xlsx
python3 scripts/preprocess_hydroshare_paired.py path/to/Dataset1.csv
python3 scripts/preprocess_araihazar_kit.py path/to/Well_Water_Arsenic_Concentration.xlsx
python3 scripts/preprocess_bgs_additional.py path/to/special-study-areas.csv path/to/bwdb-monitoring.csv
python3 scripts/preprocess_bgs.py path/to/bgs_national.csv path/to/bgs_mandari.csv
python3 scripts/preprocess_ca_gama.py path/to/ca_gama_ddw_2010_2019_as.csv path/to/ca_gama_program_as.csv
python3 scripts/preprocess_usgs_wqp.py path/to/wqp_us_2018_2025.csv
python3 scripts/preprocess_eawag.py path/to/eawag/data.zip
python3 scripts/preprocess_gemstat.py path/to/GFQA_v3.zip
python3 scripts/preprocess_cambodia.py path/to/well-location-cambodia.geojson
python3 scripts/preprocess_vietnam.py path/to/database_rrd_vietnam.xls
python3 scripts/preprocess_mexico_lagunera.py path/to/Dataset_WRENG7711_revised.xlsx
python3 scripts/india_summary.py path/to/CGWB_Groundwater_Quality_2024_Cleaned.csv
python3 scripts/run_validation_experiments.py --dataset1 path/to/Dataset1.csv
```

### Dataset reconciliation & exclusion notes

#### Araihazar Lab (`Dataset2.csv`, HydroShare [DOI 10.4211/hs.8e1373d87419447c945625af13f0a2ea](https://doi.org/10.4211/hs.8e1373d87419447c945625af13f0a2ea), CC BY 4.0)

- 6,605 raw rows → 10 excluded (missing coordinates) → **6,595** retained (`<= 10`: 1,735; `> 10–50`: 1,407; `> 50`: 3,453). Two valid geolocated wells with blank/`N.A` installation `Year` (`8450`, `8393`) are retained because `Year` is installation year, not collection date. 32 exact coordinate pairs are shared by 66 wells. Units: `ppb` interpreted 1:1 as `µg/L` for dilute water. Individual test dates unavailable (2000–01 survey context).

#### Northern Punjab, Pakistan (`2724-3_ECL_Mushtaq_Well_individual_Dataset_v2.xlsx`, EarthChem [DOI 10.26022/IEDA/112724](https://doi.org/10.26022/IEDA/112724), CC-BY-SA-4.0)

- 20,578 aligned data rows across `'2 Sampling Features'` (rows 8..20585) and `'Data '` (rows 10..20587) with **0 positional sample-name mismatches** → 3 excluded (missing coordinates: `KM-90`, `SC-101`, `T5kj30`) → **20,575** retained geolocated well-test records (`<= 10`: 16,170; `> 10`: 4,405; `> 50`: 2,023; recorded `0 µg/L`: 14,314).
- Joined strictly positionally with stable namespaced IDs `PK-R00001`..`PK-R20578` (never by sample name alone: 17,835 distinct collector names with **983** recurring at differing coordinates; **19,672** distinct exact coordinate pairs with 818 shared pairs). Not claimed as 20,575 unique physical wells.
- Arsenic measured via **ITS Arsenic Econo Quick** categorical color-chart bins (`0, 10, 20, 25, 50, 100, 200, 300, 400, 500, 1,000 µg/L`), NOT continuous lab measurements. Recorded `0 µg/L` does NOT prove absence of arsenic. Collection dates absent. Secondary analytes preserved: depth (ft), EC (µS/cm), pH, NO₃, Fe, SO₄, F.

#### BGS/DPHE National Hydrochemical Survey ([BGS download](https://www.bgs.ac.uk/groundwater/download/dphe-bgs-national-hydrochemical-survey/), Technical Report WC/00/19)

- **3,534** boreholes across **61 districts** (`1998-03-04` to `1999-12-15`; `<= 10`: 2,047; `> 10`: 1,487 [42.1%]; `> 50`: 881 [24.9%]; **1,105** censored below laboratory detection limits — `994` `< 0.5 µg/L`, `111` `< 6 µg/L`, preserved with `<` qualifier and detection limit without zero substitution).
- **Negative spatial applicability finding**: Median nearest-neighbor distance is **2,956.8 m** (only 267 / 3,534 [7.6%] have any neighbor within 100 m; 385 [10.9%] within 200 m). Neighborhood well-switching optimization (50–200 m) is therefore **disabled** for this dataset; national mapping and 61-district summaries are provided instead.

#### BGS/DPHE Mandari Village Survey ([BGS download](https://www.bgs.ac.uk/groundwater/download/bangladesh-village-survey/), Technical Report WC/00/19)

- **236** boreholes in Mandari, Lakshmipur (1999; median nearest-neighbor spacing **75.6 m**). Paired Arsenator values also preserved.
- **Detection-limit censoring finding**: The ICP-AES laboratory detection limit in Mandari is **30 µg/L** (`25` records `< 30 µg/L`, `211` detected `30–700 µg/L`, **0** determinate `<= 10 µg/L`). Preserving detection limits without zero substitution reveals **0** determinate candidates at the `10 µg/L` WHO guideline (`25` indeterminate), while providing **70** determinate candidates `<= 50 µg/L` (`25` `< 30` + `45` detected `40–50`) against **166** demand wells `> 50 µg/L` at the Bangladesh national standard.

#### HydroShare Paired Field-Kit vs Lab (`Dataset1.csv`, CC BY 4.0)

- 944 raw rows → 1 blank/invalid excluded → **943** valid paired measurements (lab min `0.0 ppb`, 41 at `0.1 ppb`).

#### India CGWB 2024 ([CGWB](https://cgwb.gov.in/en/ground-water-quality) / [processed CSV](https://github.com/josharu/Ground-Water-Analysis-in-India/blob/main/data/processed/CGWB_Groundwater_Quality_2024_Cleaned.csv))

- 15,185 raw rows → exact trimmed `(State, Station, Latitude, Longitude)` with 1 Pre-Monsoon and 1 Post-Monsoon numeric `As_ppb` (42 ambiguous groups excluded) → **2,007** matched monitoring stations. At 10 µg/L: **13 upward**, **53 downward** (**66 total**); at 50 µg/L: **6 upward**, **19 downward** (**25 total**). 516 pre- and 760 post-monsoon entries report `0.0 ppb` (likely below detection limit). Monitoring stations only — not household drinking wells.

#### California GAMA & DDW Public-Supply Wells ([Data.CA.gov](https://data.ca.gov/dataset/ground-water-water-quality-results), "No Restrictions on Public Use")

- 109,628 raw rows (`ddw2010-2019` + `gama.csv`) → 525 deduplicated, 0 invalid, 0 blank-unit excluded → **109,103 retained lab tests across 16,669 wells** (`14,175` Municipal, `2,073` Domestic, `222` Monitoring, `181` Irrigation/Industrial, `18` Water Supply Other; dates `2002-01-07` to `2024-11-21`). Note: the `ddw2020-present` CKAN datastore resource returned 0 rows at query time.
- **Threshold-aware censoring & unit preservation**: Original measured values/limits, original units, and qualifiers (`=`: 74,095; `<`: 34,864; `ND`: 143; `S`: 1) are preserved separately from normalized `µg/L` values/detection limits without zero substitution. Non-detects with missing/zero limit or `DL > threshold` (e.g. `< 12 µg/L` at 10 µg/L) are classified as **`indeterminate`** (**131** observations at 10 µg/L; **128** at 50 µg/L; **92** wells with indeterminate latest reading) and excluded from exceedance denominators and threshold crossings. Latest determinate exceedance: **1,218 / 16,577 (7.3%)** > 10 µg/L and **142 / 16,577 (0.9%)** > 50 µg/L.
- **Temporal findings**: **11,161** multi-date wells (`10,956` Municipal). Counting transitions between consecutive determinate observations (excluding indeterminate non-detects), **902** wells (**895** Municipal) crossed the `10 µg/L` US EPA MCL (`160` net upward / `178` net downward first→latest for Municipal); **183** (`181` Municipal) crossed `50 µg/L`. Annual determinate raw-water Municipal exceedance persisted at **12.4%–15.4%** (`599–673` wells/year) across 2010–2019.
- Scope note: Results reflect **untreated ambient groundwater** (public systems may treat or blend before tap delivery); local handpump switching optimization is disabled.

#### USGS/EPA Water Quality Portal — WQX 3.0, NWIS national query ([waterqualitydata.us](https://www.waterqualitydata.us/), U.S. Federal Public Domain)

- Query: `countrycode=US`, `providers=NWIS`, `characteristicName=Arsenic`, `siteType=Well`, `2018-01-01` through `2025-12-31`. Of **11,422 raw rows**, **290** non-groundwater and **36** `Systematic Contamination` results were excluded; there were **0** unit, coordinate, or numeric-value exclusions. The resulting **11,096 eligible measurements** cover **6,300 sites across 49 states and DC** (no qualifying Alaska results). All **1,997** sites from the earlier 3-state (CA/NV/ME) experimental snapshot recorded in `src/data/validation_experiments.json` remain inside this national extract; the national query adds **4,303** sites.
- **Selection and censoring:** 1,186 site-date groups contained duplicates; removing 1,386 extra rows left **9,710 resolved site-date observations**. The eligible measurements include **8,820 Accepted** and **2,276 Provisional** results, of which **2,827** are non-detects. Original values, units, qualifiers, detection limits, and result status are retained. Seventeen measurements are indeterminate at 10 µg/L and 13 at 50 µg/L.
- **Temporal and spatial findings:** **1,136** sites have multiple dates. Consecutive determinate observations include **31** threshold crossings at 10 µg/L and **8** at 50 µg/L; first-to-latest status crossed upward/downward **8/11** times at 10 and **4/3** times at 50. Latest determinate results exceed 10 µg/L at **596 / 6,288 (9.5%)** sites (12 indeterminate), and exceed 50 µg/L at **101 / 6,290** sites (10 indeterminate). Median nearest-site spacing is **3,136 m**. These are NWIS monitoring/observation wells, not verified household drinking wells, so local household switching optimization is disabled.

#### Eawag Global Groundwater Arsenic Synthesis ([DOI 10.25678/0001ZT](https://doi.org/10.25678/0001ZT), Podgorski & Berg 2020, *Science*, CC0 1.0 Public Domain)

- **56,190** `1 km²` pixel-averaged global groundwater arsenic synthesis points (`10,737` [19.1%] > 10 µg/L; `3,653` [6.5%] > 50 µg/L; South Asia 31.8%, South America 29.5%, East/SE Asia 26.5%, Africa 15.1%, North/Central America 9.2%, Europe 5.2%).
- Strictly classified as **1 km² spatial pixel averages (NOT individual wells)** with local switching optimization disabled.

## Cross-dataset empirical validation

Full multi-baseline spatial optimality (`OPT` via HiGHS MILP, `NMS(2R)`, `NMS(R)`, farthest-point, naive density, analytical random), duplicate-coordinate sensitivity, and held-out laboratory-confirmation prioritization results are documented in **[`RESULTS.md`](RESULTS.md)** and reproduced via `python3 scripts/run_validation_experiments.py`.

**Spatial optimization definition**: Historical potential geographic coverage of distinct measured high-arsenic well records by selected lower-arsenic candidate records (`<= T_cand`), using straight-line Haversine distance (`R = 6,371,000 m`), 3D Cartesian spatial grid indexing, deterministic ascending `source_id` tie-breaking, and exact analytical expected random coverage without replacement (`Σ_i [1 - C(N - d_i, k) / C(N, k)]`). Across all 38 tested configurations, greedy reaches **98.0%–100.0% of the exact HiGHS MILP global optimum (`OPT`)**.

| Dataset (Method) | Demand cutoff | Radius | Budget `k` | Exact `OPT` | Greedy | `NMS(2R)` | Farthest-Pt | Naive Density | Analytical random |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Araihazar (Lab, n=6,595) | `> 10 µg/L` | 50 m | 20 | 250 | 249 | 249 | 81 | 158 | 49.2 |
| Araihazar (Lab, n=6,595) | `> 10 µg/L` | **100 m** | **20** | **641** | **641** | **640** | **230** | **339** | **162.5** |
| Araihazar (Lab, n=6,595) | `> 10 µg/L` | 200 m | 50 | 2,802 | 2,765 | 2,649 | 1,527 | 1,192 | 966.4 |
| Araihazar (Lab, n=6,595) | `> 50 µg/L` | **100 m** | **20** | **499** | **497** | **488** | **208** | **313** | **91.0** |
| Northern Punjab (Kit, n=20,575) | `> 10 µg/L` | **100 m** | **20** | **1,195** | **1,195** | **1,195** | **239** | **519** | **98.2** |
| Northern Punjab (Kit, n=20,575) | `> 10 µg/L` | 200 m | 20 | 1,956 | 1,956 | 1,956 | 428 | 195 | 212.4 |
| Northern Punjab (Kit, n=20,575) | `> 50 µg/L` | **100 m** | **20** | **725** | **722** | **718** | **119** | **208** | **31.3** |
| Northern Punjab (Kit, n=20,575) | `> 50 µg/L` | 100 m | 50 | 1,179 | 1,159 | 1,093 | 240 | 328 | 76.0 |
| Mandari Village (Lab, n=236; DL=30) | `> 10 µg/L` (cand `<= 10`) | 100 m | 20 | 0 | 0 | 0 | 0 | 0 | 0.0 |
| Mandari Village (Lab, n=236; DL=30) | `> 50 µg/L` (cand `<= 50`) | **100 m** | **20** | **47** | **47** | **44** | **39** | **43** | **19.2** |
| Mandari Village (Lab, n=236; DL=30) | `> 50 µg/L` (cand `<= 50`) | **200 m** | **20** | **101** | **99** | **80** | **83** | **74** | **57.3** |
| BGS National (Lab, n=3,534) | *N/A* | *N/A* | *N/A* | *Disabled* | *Disabled* | *Disabled* | *Disabled* | *Disabled* | Median 2,957 m |

*Notes*: `NMS(2R)` is a strong baseline at small budgets (`k=5–20`) in wide areas, whereas greedy separates cleanly at larger budgets (`k=50`) and compact villages (`Mandari 200 m, k=20`: `99` vs `80`). Under strict exact-coordinate deduplication (`6,595→6,561` in Araihazar; `20,575→19,672` in Punjab; `236→226` in Mandari), greedy remains at **99.6%–100.0% of exact `OPT`** (`1,131 / 1,133` in Punjab; `641 / 641` in Araihazar). See [`RESULTS.md`](RESULTS.md) for all 38 configurations and held-out lab-confirmation prioritization (`2.2×–5.0×` lift over random and `>2×` lift over symmetric `|kit - 50|` heuristics on 5-fold CV and 4-quadrant spatial block holdout). These figures measure historical straight-line coverage only — they do **not** establish households served, people saved, walking distance, current accessibility, or current water safety.

### Field-kit reliability validation (`HydroShare Dataset 1`, n = 943)

| Threshold (Strict `kit > T`) | TP | FN | FP | TN | Sensitivity (95% CI) | Specificity (95% CI) | FNR | FPR | PPV | NPV |
|---|---:|---:|---:|---:|---|---|---|---|---|---|
| `> 10 µg/L` | 716 | 21 | 22 | 184 | 97.2% [95.7%, 98.1%] | 89.3% [84.4%, 92.8%] | 2.8% | 10.7% | 97.0% | 89.8% |
| `> 50 µg/L` | 421 | 29 | 74 | 419 | 93.6% [90.9%, 95.5%] | 85.0% [81.6%, 87.9%] | 6.4% | 15.0% | 85.1% | 93.5% |

Conditional laboratory exceedance rates use Wilson 95% confidence intervals.

- `Kit = 0 µg/L` (`n = 143`): **4.2%** (`6/143`, CI `[1.9%, 8.9%]`) exceeded `10 µg/L` in lab; **0.0%** exceeded `50 µg/L`.
- `Kit = 10 µg/L` (`n = 62`): **24.2%** (`15/62`, CI `[15.2%, 36.2%]`) exceeded `10 µg/L` in lab.
- `Kit = 25 µg/L` (`n = 108`): **85.2%** (`92/108`, CI `[77.3%, 90.7%]`) exceeded `10 µg/L` in lab.
- `Kit = 50 µg/L` (`n = 135`): **19.3%** (`26/135`, CI `[13.5%, 26.7%]`) exceeded `50 µg/L` in lab.

**Transferability warning**: These empirical rates characterize the Araihazar paired study only and must **not** be automatically transferred to Pakistan EarthChem 2724 (`ITS Arsenic Econo Quick`) or other kits without instrument- and site-specific paired laboratory validation.

## Evidence authority, freshness, and invalidation rules

```mermaid
flowchart TD
    reading["New reading"] --> resolve["Resolve evidence by authority and date"]
    resolve --> reevaluate["Reevaluate affected active plans"]
    policy["Policy changes"] --> reevaluate
    reevaluate --> decision{"Plan still valid?"}
    decision -->|Yes| active["Plan remains active"]
    decision -->|No| suspended["Suspend the plan"]
    suspended --> tasks["Queue verification tasks"]
    suspended --> candidates["Replacements stay pending"]
    classDef source fill:#e6eef9,stroke:#5a79a2,color:#203b59
    classDef action fill:#e0f2eb,stroke:#438773,color:#154b3c
    classDef suspendedPlan fill:#fceada,stroke:#b27955,color:#633a25
    class reading,policy source
    class resolve,reevaluate,decision,active action
    class suspended,tasks,candidates suspendedPlan
```

- **Authority hierarchy** (verified): `lab` (4) > `institutional` (3) > `field_kit` (2) > `user_entry` (1) > `pending_review` (0).
- **Conflict resolution policy**: Pending low results and newer lower-authority low results never clear higher-authority verified exceedances. Furthermore, a lower-authority elevated reading occurring on or after an authoritative verified low reading (for example, verified `lab = 5 µg/L` → verified `field_kit = 100 µg/L` → verified `field_kit = 5 µg/L`) remains an **unresolved elevated conflict** and cannot be silently erased by a subsequent lower-authority low reading; only a strictly newer verified measurement of equal or higher authority than the top verified tier (e.g., a newer verified `lab` result) resolves it. Equal-authority same-date ties resolve conservatively (higher concentration wins) and flag conflict.
- **Freshness policy**: Default **365 days** (configurable `180 / 365 / 730` days; explicitly a demonstration policy assumption, not a universal retesting interval). Unknown, historical, seasonal-only, invalid, expired, and future dates cannot authorize plans; future dates are rejected on ingest and quarantined by the engine. Startup and lifecycle (`visibilitychange`, `focus`, periodic check) freshness reassessment is serialized on the same async queue as settings updates so background checks never race with transactional settings changes.
- **Invalidation, transactional settings & offline cache readiness**: Pure `planBatch` and `planReevaluation` functions execute inside single atomic Dexie transactions. Settings changes use `updateSettingsTransactionally()`, committing settings (`db.appState`), plan updates, and tasks together so displayed policy settings can never diverge from stored plans if a transaction fails. The offline audit checks the active service worker's Workbox precache for the current shell, OCR assets, bundled fonts, PDF.js and its worker, lazy map data, village and California support data, and all six India season files. Workbox also precaches the supporting downloads in `public/datasets`. Missing/approximate/non-demo-synthetic demand coordinates suspend plans (`unresolved_location`). Suspended plans never silently reactivate. Replacement candidates stay `pending` (`access_verified: false`).

### Fictional plan replay

![In the fictional DEMO namespace, an 85 µg/L result suspends three active plans. Earlier evidence stays in the history, replacement candidates stay pending, and verification tasks enter the queue.](docs/media/plan-replay.gif)

## Local storage, governance limitations, licenses, and AI disclosure

- **Real-world operational workflow intentionally outside this prototype**: Aquifer does **not** implement authenticated user roles, laboratory chain-of-custody verification, legal well-sharing consent capture, creation of real household switching plans, or supervisory approval workflows to promote `pending` replacement candidates to `active`. Those governance and safety-certification steps require an institutional field system outside this offline browser prototype.
- **Local browser storage only**: Aquifer stores operational imports, demo plans, persisted settings, and tasks in IndexedDB within one browser profile/origin. It does **not** provide multi-user sync, cross-device notifications, shared institutional audit logs, authentication, or encrypted shared storage. Use **Backup JSON** in `#replay` for local backups and avoid real sensitive household data.
- **Software & third-party licenses**: Aquifer source code is licensed under the **MIT License** ([`LICENSE`](LICENSE)). Third-party assets retain their respective licenses: `tesseract.js` & `tesseract.js-core` (Apache 2.0, `public/ocr/LICENSE.md`), `@tesseract.js-data/eng` (Apache 2.0), Noto Sans Latin/Bengali/Devanagari + Manrope + Newsreader fonts (SIL OFL, `public/fonts/*-LICENSE`), and bundled datasets (CC BY 4.0, CC-BY-SA-4.0, CC0 1.0, US Public Domain, CA SWRCB Open Data, BGS/DPHE WC/00/19).
- **AI disclosure**: AI coding assistants (OpenAI Codex during initial development; Google Antigravity during corrective integration, dataset expansion, testing, and hardening) assisted with implementation, verification, draft translations, and documentation. Tesseract runs locally for English OCR; optional browser translation uses an installed local model. No generative AI model selects wells, assigns permissions, sets thresholds, or approves plans.

## References and data sources

### Public-health context and peer-reviewed research

1. World Health Organization (2022). **Arsenic.**
   - Global estimate of 140 million people across at least 70 countries exposed to drinking-water arsenic above the WHO provisional guideline.
   - Health consequences of chronic arsenic exposure and the provisional drinking-water guideline of 10 µg/L.
   - https://www.who.int/news-room/fact-sheets/detail/arsenic

2. Kinniburgh, D. G., & Smedley, P. L. (Eds.). (2001). **Arsenic contamination of groundwater in Bangladesh.** British Geological Survey and Department of Public Health Engineering. British Geological Survey Technical Report WC/00/19.
   - Historical background of the Bangladesh groundwater arsenic crisis.
   - National Hydrochemical Survey, Mandari Village Survey, Special Study Areas, and BWDB monitoring datasets.
   - https://www.bgs.ac.uk/groundwater/quality/groundwater-and-health/arsenic-contamination-of-groundwater/bangladesh-reports/

3. **Low-cost informational intervention reduced drinking water arsenic exposure in Bangladesh.** (2023). *PNAS Nexus*, 2(3), pgac284.
   - Randomized controlled trial investigating informational interventions to reduce arsenic exposure.
   - Supports the rationale for communicating well-test results and identifying lower-arsenic alternatives.
   - Discusses the declining attention given to mass testing and information campaigns.
   - https://doi.org/10.1093/pnasnexus/pgac284

4. Podgorski, J., & Berg, M. (2020). **Global threat of arsenic in groundwater.** *Science*, 368, 845–850.
   - Global groundwater arsenic modeling and estimated potential human exposure of 94–220 million people.
   - Scientific context for the Eawag global groundwater arsenic synthesis.
   - https://doi.org/10.1126/science.aba1510

5. van Geen, A., et al. (2003). **Spatial variability of arsenic in 6000 tube wells in a 25 km² area of Bangladesh.** *Water Resources Research*, 39.
   - Documents substantial spatial variability in groundwater arsenic concentrations.
   - Supports the scientific rationale for investigating nearby alternative wells.
   - https://doi.org/10.1029/2002WR001617

6. van Geen, A., et al. (2014). **Comparison of two blanket surveys of arsenic in tubewells conducted 12 years apart in a 25 km² area of Bangladesh.** *Science of the Total Environment*, 488–489, 484–492.
   - Historical groundwater surveys and changes in the distribution of tested wells over time.
   - https://doi.org/10.1016/j.scitotenv.2013.12.049

7. **Well-Switching to Reduce Arsenic Exposure in Bangladesh: Making the Most of Inaccurate Field Kit Measurements.** (2021). *GeoHealth*.
   - Research on well-switching, field-kit measurement limitations, and geographic opportunities for arsenic mitigation.
   - Relevant to Aquifer's field-kit reliability analysis and laboratory-confirmation prioritization.
   - https://doi.org/10.1029/2021GH000464

8. **Field testing of over 30,000 wells for arsenic across 400 villages of the Punjab plains of Pakistan and India: Implications for prioritizing mitigation.** (2019).
   - Large-scale arsenic field testing across Pakistan and India.
   - Relevant to geographic prioritization and the feasibility of identifying alternative water sources.
   - https://pubmed.ncbi.nlm.nih.gov/30841408/

9. Winkel, L. H. E., et al. (2011). **Arsenic pollution of groundwater in Vietnam exacerbated by deep aquifer exploitation for more than a century.** *Proceedings of the National Academy of Sciences*, 108, 1246–1251.
   - Groundwater arsenic contamination in Vietnam's Red River Delta.
   - https://doi.org/10.1073/pnas.1011915108

10. United States Environmental Protection Agency. **National Primary Drinking Water Regulations.**
    - United States arsenic maximum contaminant level of 0.010 mg/L (10 µg/L).
    - https://www.epa.gov/ground-water-and-drinking-water/national-primary-drinking-water-regulations

11. UNICEF and World Health Organization. **Arsenic Primer.**
    - Arsenic exposure, mitigation strategies, and the importance of considering both chemical and microbial drinking-water hazards.
    - https://www.who.int/docs/default-source/food-safety/arsenic/unicef-who-arsenic-primer.pdf


### Primary datasets and institutional data sources

12. Jameel, M. Y. (2021). **Groundwater arsenic measurements from Araihazar, Bangladesh.** HydroShare.
    - Source identified for `Dataset1.csv` and `Dataset2.csv`.
    - Used for Araihazar historical laboratory measurements, paired field-kit/laboratory analysis, spatial optimization, and laboratory-confirmation prioritization.
    - License: CC BY 4.0.
    - https://doi.org/10.4211/hs.8e1373d87419447c945625af13f0a2ea

13. Knappett, P., et al. (2024). **Mass fluxes of dissolved arsenic discharging to the Meghna River are sufficient to account for the mass of arsenic in riverbank sediments – Data.** HydroShare.
    - Source identified in Aquifer for the extended Araihazar field-kit survey.
    - License: CC BY 4.0.
    - Dataset: https://doi.org/10.4211/hs.48e779d1aeac49609e3077625092e31b
    - Associated research: https://doi.org/10.1016/j.jconhyd.2022.104068

14. Open Development Cambodia. **Well locations in Cambodia (2010).**
    - Source for the Cambodia WellMap dataset.
    - License: CC BY 4.0.
    - https://data.opendevelopmentmekong.net/dataset/well-locations-in-cambodia-2010
    - Original WellMap platform: https://cambodiawellmap.com/worldbank/maps

15. Heinle, M., Lisniak, D., & Saile, P. (2026). **UNEP GEMS/Water Global Freshwater Quality Archive, Version 3.** Zenodo.
    - Source for the GEMStat groundwater monitoring dataset.
    - Source archive: `GFQA_v3.zip`.
    - License: CC BY 4.0.
    - https://doi.org/10.5281/zenodo.18459694

16. California State Water Resources Control Board. **Ground Water – Water Quality Results.**
    - Groundwater Ambient Monitoring and Assessment (GAMA) and Division of Drinking Water (DDW) records.
    - Used for untreated groundwater arsenic measurements, historical exceedance analysis, and temporal threshold crossings.
    - https://publish.data.ca.gov/dataset/ground-water-water-quality-results

17. United States Geological Survey and United States Environmental Protection Agency. **Water Quality Portal and National Water Information System.**
    - Source for the national United States arsenic monitoring dataset.
    - Query parameters, filtering criteria, duplicate resolution, and temporal analysis are documented in the dataset reconciliation section.
    - https://waterqualitydata.us/
    - WQX 3.0: https://waterqualitydata.us/beta/

18. Central Ground Water Board, Government of India (2024). **Ground Water Quality Data and Annual Ground Water Quality Report 2024.**
    - Institutional source for groundwater monitoring and seasonal groundwater-quality analysis.
    - https://cgwb.gov.in/en/ground-water-quality
    - https://cgwb.gov.in/cgwbpnm/publication-detail/1331
    - Processed CSV mirror identified in Aquifer:
      https://github.com/josharu/Ground-Water-Analysis-in-India/blob/main/data/processed/CGWB_Groundwater_Quality_2024_Cleaned.csv
    - Specific reuse terms for the processed mirror remain unverified.


### Additional dataset identifiers pending independent verification

The following identifiers are retained from the existing project documentation. Their exact landing pages or source files could not be independently retrieved during the citation audit. They should not be interpreted as independently verified dataset citations.

- **Northern Punjab, Pakistan — EarthChem**
  - Dataset identifier: `2724-3`.
  - Source file: `2724-3_ECL_Mushtaq_Well_individual_Dataset_v2.xlsx`.
  - Reported attribution: Mushtaq et al. (2022).
  - Reported license: CC BY-SA 4.0.
  - https://doi.org/10.26022/IEDA/112724
  - Related published research: Reference [8].

- **Eawag Global Groundwater Arsenic Synthesis**
  - Reported attribution: Podgorski and Berg (2020).
  - Reported license: CC0 1.0.
  - https://doi.org/10.25678/0001ZT
  - Associated peer-reviewed publication: Reference [4].

- **Comarca Lagunera, Mexico**
  - Reported Zenodo record: `23424291`.
  - Source file: `Dataset_WRENG7711_revised.xlsx`.
  - Reported license: CC BY 4.0.
  - https://zenodo.org/records/23424291

- **Vietnam Red River Delta**
  - Source file identified in Aquifer: `database_rrd_vietnam.xls`.
  - Associated peer-reviewed publication: Reference [9].
  - The exact spreadsheet and its redistribution terms were not independently inspected during this citation audit.

- **India CGWB 2024 processed dataset**
  - Associated institutional sources: Reference [18].
  - The exact processed CSV was not independently inspected during this citation audit.


### Statistical methods and computational reproducibility

19. Wilson, E. B. (1927). **Probable inference, the law of succession, and statistical inference.** *Journal of the American Statistical Association*, 22(158), 209–212.
    - Original reference for the Wilson score interval.
    - Relevant to Aquifer's 95% confidence intervals for conditional laboratory exceedance probabilities, sensitivity, and specificity.
    - https://doi.org/10.2307/2276774

20. **HiGHS and SciPy mixed-integer linear programming documentation.**
    - Computational optimization resources relevant to Aquifer's exact maximum-coverage benchmarks.
    - HiGHS: https://ergo-code.github.io/HiGHS/stable/
    - SciPy MILP: https://docs.scipy.org/doc/scipy/reference/generated/scipy.optimize.milp.html

21. **Aquifer — Original computational experiments and reproducibility materials.**
    - [Full experimental results](RESULTS.md)
    - [Validation experiments](scripts/run_validation_experiments.py)
    - [Dataset registry](src/data/registry.ts)
    - [Baseline benchmarks](scripts/baseline.mjs)
    - [Release verification](scripts/check-release.mjs)
    - Dataset preprocessing scripts listed in the preprocessing section.

    The following results are original project-reported computational findings rather than results taken directly from external research publications:

    - Dataset reconciliation, filtering, and retained-record counts.
    - Duplicate-coordinate and duplicate-measurement analysis.
    - Historical threshold exceedance rates.
    - Temporal threshold crossings.
    - Field-kit confusion matrices and conditional laboratory exceedance probabilities.
    - Spatial optimization benchmarks and comparisons against exact MILP solutions.
    - Comparisons against NMS, farthest-point, naive-density, and analytical random baselines.
    - Held-out laboratory-confirmation prioritization.
    - Fictional intervention-plan invalidation experiments.

    These results are documented in the repository's reproducibility materials. They were not independently rerun during the citation audit.

    Historical geographic coverage must not be interpreted as the number of households served, people protected, cases of arsenic poisoning prevented, or demonstrated improvements in human health.


### Software and technical resources

- **Node.js**
  - https://nodejs.org/

- **Python**
  - https://www.python.org/

- **TypeScript**
  - https://www.typescriptlang.org/

- **OpenStreetMap**
  - Map data and attribution requirements.
  - https://www.openstreetmap.org/copyright

- **OpenFreeMap**
  - Online map infrastructure.
  - https://openfreemap.org/

- **Tesseract.js**
  - Local optical character recognition.
  - https://github.com/naptha/tesseract.js

- **Tesseract.js language data**
  - https://github.com/naptha/tesseract.js-data

- **Workbox**
  - Service-worker precaching and offline application infrastructure.
  - https://developer.chrome.com/docs/workbox/

- **Dexie.js**
  - IndexedDB abstraction and transactional local storage.
  - https://dexie.org/

- **IndexedDB**
  - Browser-based structured data storage.
  - https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API

- **PDF.js**
  - Browser-based PDF processing.
  - https://mozilla.github.io/pdf.js/

- **GeoJSON — RFC 7946**
  - Geographic data interchange format used for supported Point FeatureCollection imports.
  - https://www.rfc-editor.org/rfc/rfc7946

- **Noto Fonts**
  - https://fonts.google.com/noto

- **Manrope**
  - https://fonts.google.com/specimen/Manrope

- **Newsreader**
  - https://fonts.google.com/specimen/Newsreader


### Licensing and attribution

Aquifer's source-code license does not supersede the licenses or redistribution requirements of third-party datasets, software, fonts, or mapping resources.

- **MIT License**
  - Aquifer source code: [LICENSE](LICENSE)
  - https://opensource.org/license/mit

- **Creative Commons Attribution 4.0 International (CC BY 4.0)**
  - https://creativecommons.org/licenses/by/4.0/

- **Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0)**
  - https://creativecommons.org/licenses/by-sa/4.0/

- **Creative Commons Zero 1.0 Universal (CC0 1.0)**
  - https://creativecommons.org/publicdomain/zero/1.0/

- **Apache License 2.0**
  - https://www.apache.org/licenses/LICENSE-2.0

- **SIL Open Font License**
  - https://openfontlicense.org/

- **United States government works — 17 U.S.C. § 105**
  - https://www.law.cornell.edu/uscode/text/17/105

- **British Geological Survey and Department of Public Health Engineering**
  - Technical Report WC/00/19 and associated dataset acknowledgement requirements.
  - See Reference [2].

- **California State Water Resources Control Board**
  - Dataset-specific public-use terms.
  - See Reference [16].

Individual dataset records and bundled license files should be consulted for the applicable attribution and redistribution requirements. Unverified reuse terms are not treated as unrestricted permission.


### Scientific interpretation and limitations

Aquifer's public-health motivation is supported by published research on groundwater arsenic contamination, spatial variability, informational interventions, and well-switching.

The following distinctions apply throughout this documentation:

- The WHO estimate of 140 million people describes global arsenic exposure, not Aquifer's potential or demonstrated user reach.
- The WHO provisional guideline of 10 µg/L is an arsenic concentration guideline, not a comprehensive certification of drinking-water safety.
- The 50 µg/L threshold is used for historical and regional comparisons and does not imply compliance with the WHO provisional guideline.
- Historical lower-arsenic measurements identify candidates for further investigation, not currently verified safe water sources.
- Geographic coverage measures spatial proximity, not walking distance, legal access, household consent, or actual adoption.
- Field-kit readings are screening measurements and may disagree with laboratory assays.
- Aquifer's freshness intervals and evidence-authority hierarchy are explicitly defined prototype policies, not universally established scientific or regulatory requirements.
- Fictional demonstrations do not represent real households or verified intervention outcomes.
- Published evidence that well-switching can reduce arsenic exposure does not independently establish that Aquifer itself reduces exposure.

Aquifer's intended contribution is to help field teams convert existing groundwater evidence into prioritized testing and verification activities, maintain measurement histories, and identify opportunities for reducing chronic arsenic exposure through independently confirmed alternative water sources.
