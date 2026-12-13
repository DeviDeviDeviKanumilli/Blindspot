# Aquifer work divisions

The integrated website is on `main`. The original branch assignments follow. Clone the repo, switch to your branch below, then run `npm ci` and `npm run dev` using Node 22.12+ or 24. Append the view hash to the URL Vite prints. Each screen has its own default export and receives the same threshold and radius settings.

## Dev B · Website shell, intake and print

`git switch feat/ingest-ai-and-cards`

- **Start at #ingest** in `src/views/IngestView.tsx`. Build file selection, column mapping, editable OCR review and the explicit Approve & Lock gate. Own `src/engine/validation.ts` and `src/ai/ocrExtractor.ts`. Reject invalid coordinates, negative values and missing units.
- **#cards** in `src/views/CardStudioView.tsx`. Build the household carousel and A4/A5 preview against local fixtures. Add print, PDF and CSV export, safety footer and reviewed English, Bengali and Hindi packs. Own `src/ai/languageDrafter.ts`, `src/data/lang_packs/` and `public/fonts/`. Keep drafts separate from reviewed text.
- Own `src/App.tsx`, `src/components/AppShell.tsx` and `src/style.css`. Add the dataset switcher, demo loader, suspended count and verified cache status. Online currently indicates connectivity only.

## Dev A · Map, replay and engine

`git switch feat/core-engine-and-data`

- **Start at #map** in `src/views/MapOptimizerView.tsx`. Use synthetic points to build the map, inspection drawer and budget comparison. Own `src/engine/spatial.ts` and `src/engine/greedyCoverage.ts`. Test access restrictions and compare greedy, density and random coverage.
- **#replay** in `src/views/InvalidationReplayView.tsx`. Show before/after readings, suspended plans and follow-up tasks. Implement `applyBatch` in `src/engine/invalidation.ts`. Append history, suspend affected plans, recalculate alternatives and queue tasks atomically.
- Own `scripts/preprocess_data.py` and only top-level `src/data/*.json`. Verify survey provenance and reproduce the expected 6,593 Bangladesh sources and 2,007 India pairs with 66 crossings and 13 upward before reporting results.

## Independent testing and merge

Keep fixtures and tests beside each view with its own filename prefix. Use scoped styles. Leave `src/types/aquifer.ts`, `src/db/aquiferDb.ts`, build config and dependency files shared. Coordinate changes through a separate main PR.

For intake tests pass an async spy as `onApprove` and assert it receives a Batch only after review. Test rejection too. The integrated engine now saves approved batches. Keep fictional plans explicitly labelled and separate from live data. For cards mock suspended and pending plans without waiting for replay.

Run `npm run build` on each branch and open separate PRs to main. At integration, test approval through applyBatch into Dexie, then confirm replay updates the shell counter and card queue. Check mobile layout and reload the production preview offline. Never treat the starter views as field recommendations.

## Final integration checklist

- [x] Open the dashboard from the illustrated landing page. Use Survey data for direct access to any of the three regions.
- [x] Integrate the USGS California monitoring subset from the Water Quality Portal WQX 3.0 profile. Check station IDs, units, dates, exports and offline selection separately from the Bangladesh survey and India replay.

California GAMA and USGS Public-Supply Well Trends remain possible additional sources. The California extract does not represent the entire United States.
