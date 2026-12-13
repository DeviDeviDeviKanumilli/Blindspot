# Aquifer

[Live app](https://aquifer-field.vercel.app) · [Submission draft](SUBMISSION.md)

An offline fieldwork prototype for reviewing groundwater arsenic measurements and prioritizing follow-up testing. Historical and fictional data cannot establish current drinking-water safety. The app does not issue drinking-water recommendations.

## Run

Use Node 24. A recent Chrome build is recommended for offline PDF extraction. Run `npm ci`, then `npm run dev`. For offline testing use `npm run build` and `npm run preview`. Open the preview on localhost or HTTPS, wait for Cached and refresh offline. Data stays in this browser profile and origin. Clearing site data removes local records. Use non-sensitive test data.

Run `node --test tests/*.mjs` for import, distance, coverage and pairing checks.

## Walkthrough

Open dashboard starts the Araihazar survey. Survey data links directly to Bangladesh (`#overview`), California (`#map/us`) and India (`#replay/india`). The Aquifer wordmark returns home. Open the dashboard and wait for Cached before disconnecting.

1. Import data accepts CSV, GeoJSON points, manual entry, English PNG/JPEG lab sheets or a single-page PDF. Check the extracted fields and units. Approval commits readings to IndexedDB for review. It does not verify a lab result. One source per batch. Reuse an ID in later batches for history. DEMO- is reserved.
2. Well explorer offers historical and imported points on an offline coordinate grid. Click points to inspect them. Black outlines mark verification priorities. The CSV ranks inspections. Coverage counts distinct locations, not people. Unknown permission is never treated as confirmed access.
3. Replay compares the bundled aggregate India transitions or reads the full linked CSV locally. Load demo plans and record 85 µg/L to see three suspensions and proposed replacements. These fictional records persist locally. The simulator uses a one-year freshness assumption for proposals. The approval workflow for real household access and plan creation is outside this prototype.
4. Field cards filters records and plans. Use Print / Save PDF with the chosen paper size. Browser headers and footers should be disabled. Bengali, Hindi and browser-generated translations require native review. Local language drafting needs a browser with a compatible installed Translator model.

## Data and reproducibility

- M. Y. Jameel (2021), [Groundwater arsenic measurements from Araihazar, Bangladesh](https://doi.org/10.4211/hs.8e1373d87419447c945625af13f0a2ea), HydroShare, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Run `python3 scripts/overview_data.py Dataset2.csv`. Of 6,605 records, 10 lack coordinates. The bundled derivative retains ID, village, latitude, longitude and arsenic in ppb, interpreted as µg/L for this demonstration. No current access or collection dates inferred.
- With 20 inspections, 100 m Haversine radius and candidates at or below 10 µg/L, coverage above 10 is 641 greedy, 365 density and 162.5 expected random. Restricting demand to above 50 gives 497, 314 and 91.0. Greedy resolves ties in file order. Random uses uniform sampling without replacement. The planning brief’s 6,593 and 502/315/91.5 were not reproduced.
- [Processed India CGWB 2024 CSV](https://github.com/josharu/Ground-Water-Analysis-in-India/blob/main/data/processed/CGWB_Groundwater_Quality_2024_Cleaned.csv). Run `python3 scripts/india_summary.py path/to/file.csv`. The overview uses aggregate transitions. Station replay uses paired measurements attributed to CGWB. The mirror’s redistribution terms have not been independently verified. Matching requires one pre/post pair per state, station name and exact coordinate strings, with arsenic in both. At 10 µg/L, 13 cross upward and 53 downward among 2,007 pairs. The processed file has not been reconciled to original agency records.
- Local assets include Tesseract.js and tesseract.js-core (Apache 2.0), English trained data from @tesseract.js-data/eng 4.0.0_best_int, and Noto Sans Latin, Bengali and Devanagari via Fontsource (OFL). License files accompany the assets.

Run `node scripts/baseline.mjs` for a separate geographic check. Among 3,453 historical readings above 50 µg/L, 1,096 (31.7%), 1,929 (55.9%) and 2,830 (82.0%) have a source at or below 10 µg/L within 50, 100 and 200 meters respectively. All distances are straight-line. Labels use average coordinates grouped by village spelling, not administrative boundaries. The overview ranks village names by the number above the selected threshold. The [original survey](https://doi.org/10.1016/j.scitotenv.2013.12.049) took place in 2000–01. This is study context only. Collection dates for individual measurements are not established by the file.

## Verification and limitations

Higher-authority evidence takes precedence over newer, lower-authority reductions. Conflicting increases can still trigger review. Equal-authority ties on the same day retain the higher observation. Pending readings cannot authorize a switch. The one-year age flag is a demonstration assumption. Completing a queue item does not certify a result. OCR confidence is reported only for matching text tokens, and uncertain fields require review. Confirm the source document before accepting any value. The fixed English warning refers to arsenic readings, since a manual entry is not necessarily a laboratory result.

The application has no server-side accounts, synchronization, audit service or encrypted shared storage. Keep real personal and sensitive data out of this demonstration. The site is a static deployment of the production build. Rebuild with `npm run build` and deploy the contents of dist to the existing aquifer-field project. Do not include local test files.

## AI and asset disclosure

OpenAI Codex assisted with design, implementation, test execution, draft language content and documentation. The demo uses macOS synthetic narration. Tesseract runs locally on English text. Optional browser translation requires a locally installed model. No AI model selects wells, assigns permissions or approves a plan. Manrope and Newsreader font files are distributed with their OFL licenses.

### Street map and station replay

Rebuild the split batches with `python3 scripts/preprocess_data.py --bangladesh-csv Dataset2.csv --india-csv path/to/india.csv`. The street map historical screen requires a year marker (6,593 wells) and compares >50 against ≤10 µg/L. The overview includes all 6,595 geolocated wells and uses the selected threshold. Neither screen establishes current access or water quality.

The coordinate grid works offline. Enabling street tiles sends map area requests to OpenStreetMap. Device location requires permission. Station replay compares seasonal readings without changing local field records.

### California monitoring records

[USGS via the Water Quality Portal](https://www.waterqualitydata.us/beta/) supplies 486 observations at 423 California monitoring wells. Download the WQX 3.0 fullPhysChem CSV from the query URL in `src/data/california.json`, then run `python3 scripts/california.py path/to/results.csv`. Upstream records may be revised.

The selection includes routine groundwater samples from 2022–23 with accepted, numeric, unqualified filtered arsenic concentrations in µg/L. Censored and provisional results are excluded. The register uses the latest included result per station, with the higher value on a tie. Export matching histories includes all retained observations for the filtered stations. The subset cannot establish statewide prevalence or household access.
