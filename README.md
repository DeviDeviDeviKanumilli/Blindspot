# Aquifer

An offline fieldwork prototype for reviewing groundwater arsenic measurements and prioritizing follow-up testing. Historical and fictional data cannot establish current drinking-water safety. The app does not issue drinking-water recommendations.

## Run

Use Node 24. Run `npm ci`, then `npm run dev`. For offline testing use `npm run build` and `npm run preview`. Open the preview on localhost or HTTPS, wait for Cached and refresh offline. Data stays in this browser profile and origin. Clearing site data removes local records. Use non-sensitive test data.

Run `node --test tests/*.mjs` for import, distance, coverage and pairing checks.

## Walkthrough

1. Import data accepts the CSV template or an English PNG/JPEG lab sheet. Check the extracted fields and units. Approval commits readings to IndexedDB for review. It does not verify a lab result. One source per batch. Reuse an ID in later batches for history. DEMO- is reserved.
2. Map & budget offers historical and imported points on an offline coordinate grid. Click points to inspect them. Black outlines mark verification priorities. The CSV ranks inspections. Coverage counts distinct locations, not people. Unknown permission is never treated as confirmed access.
3. Replay compares the bundled aggregate India transitions or reads the full linked CSV locally. Load demo plans and record 85 µg/L to see three suspensions and proposed replacements. These fictional records persist locally. The simulator uses a one-year freshness assumption for proposals. The approval workflow for real household access and plan creation is outside this prototype.
4. Field cards filters records and plans. Use Print / Save PDF with the chosen paper size. Browser headers and footers should be disabled. Bengali, Hindi and browser-generated translations require native review. Local language drafting needs a browser with a compatible installed Translator model.

## Data and reproducibility

- M. Y. Jameel (2021), [Groundwater arsenic measurements from Araihazar, Bangladesh](https://doi.org/10.4211/hs.8e1373d87419447c945625af13f0a2ea), HydroShare, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Run `python3 scripts/preprocess_data.py Dataset2.csv`. Of 6,605 records, 10 lack coordinates. The bundled derivative retains ID, latitude, longitude and arsenic in ppb, interpreted as µg/L for this demonstration. No current access or collection dates inferred.
- With 20 inspections, 100 m Haversine radius and candidates at or below 10 µg/L, coverage above 10 is 641 greedy, 365 density and 162.5 expected random. Restricting demand to above 50 gives 497, 314 and 91.0. Greedy resolves ties in file order. Random uses uniform sampling without replacement. The planning brief’s 6,593 and 502/315/91.5 were not reproduced.
- [Processed India CGWB 2024 CSV](https://github.com/josharu/Ground-Water-Analysis-in-India/blob/main/data/processed/CGWB_Groundwater_Quality_2024_Cleaned.csv). Run `python3 scripts/india_summary.py path/to/file.csv`. Only aggregate transitions are bundled. Matching requires one pre/post pair per state, station name and exact coordinate strings, with arsenic in both. At 10 µg/L, 13 cross upward and 53 downward among 2,007 pairs. The processed file has not been reconciled to original agency records.
- Local assets include Tesseract.js and tesseract.js-core (Apache 2.0), English trained data from @tesseract.js-data/eng 4.0.0_best_int, and Noto Sans Latin, Bengali and Devanagari via Fontsource (OFL). License files accompany the assets.
