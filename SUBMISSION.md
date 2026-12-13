# Aquifer — Blind Spot Hackathon 2026 Submission

[Live app](https://aquifer-field.vercel.app) · [Technical README](README.md)

## Theme connection ("After the headlines")

Groundwater arsenic contamination in South Asia faded from global headlines decades ago, yet exposure persists because water quality changes over time while testing budgets remain scarce. After a headline survey ends, a field team still faces two everyday operational problems: deciding which candidate wells are worth retesting first, and knowing which household switching plans must be suspended when a newer test shows arsenic has risen.

## What Aquifer is (and is not)

Aquifer is an **offline fieldwork prototype** that helps groundwater-testing teams:
1. Prioritize historical or local candidate wells for reverification using overlap-aware geographic coverage.
2. Preserve append-only measurement history under explicit evidentiary authority and configurable freshness rules.
3. Automatically suspend affected intervention plans, keep proposed replacements strictly pending verification, and generate follow-up tasks when new evidence or policy settings change.

Aquifer does **not** establish current drinking-water safety, prove exposure reductions or households served, provide multi-device cloud synchronization, or claim a newly invented optimization algorithm.

## Verified data and reproducible results

- **Araihazar, Bangladesh (HydroShare, CC BY 4.0, 6,595 geolocated historical wells)**:
  - With 20 inspections, 100 m straight-line Haversine radius, candidates `<= 10 µg/L`, and deterministic `source_id` tie-breaking:
    - Demand `> 10 µg/L` (4,860 wells): **641** greedy vs **339** highest density vs **162.5** analytical expected random.
    - Demand `> 50 µg/L` (3,453 wells): **497** greedy vs **313** highest density vs **91.0** analytical expected random.
  - Multi-radius (`50 / 100 / 200 m`) and multi-budget (`5–100`) benchmarks are reproduced via `node scripts/baseline.mjs`. Historical records display a persistent historical-data warning and cannot authorize operational plans.
- **India CGWB 2024 seasonal monitoring replay (2,007 uniquely matched stations)**:
  - Precomputed aggregate transitions are bundled without redistributing individual station rows; users can load the linked processed CSV locally for row-level replay.
  - At `10 µg/L`: **66** stations crossed the threshold between pre- and post-monsoon (**13 upward**, **53 downward**). At `50 µg/L`: **25** crossed (**6 upward**, **19 downward**). Monitoring stations only — not household drinking wells.
- **Isolated fictional invalidation demo (`DEMO-` namespace)**:
  - Recording `85 µg/L` on a fictional shared well suspends all 3 dependent active household plans, preserves prior evidence, keeps proposed backup candidates `pending` (`access_verified: false`), and queues deterministic verification tasks. Changing the global threshold, radius, or freshness policy automatically reevaluates active plans.
- **Offline PWA, local OCR, and printable field cards**:
  - Works offline after initial service-worker precaching (`Offline ready (cached)` verified against the production build).
  - Supports local CSV, GeoJSON, manual entry, and English PNG/JPEG/single-page PDF OCR with mandatory human review (`pending_review`, never lab-authenticated).
  - Printable A4/A5 cards in English plus unreviewed Bengali (`বাংলা`) and Hindi (`हिन्दी`) draft packs with bundled local fonts and a fixed arsenic-only safety disclaimer.

## AI disclosure

AI coding assistants (OpenAI Codex and Google Antigravity) assisted with implementation, refactoring, automated tests, draft translations, and documentation. Tesseract runs locally for English OCR; optional browser translation uses an installed local browser model when available. No generative AI model ranks wells, modifies thresholds, assigns access permissions, or approves intervention plans. All non-English translations require native-speaker review before field use.

## Pre-submission checklist

- Confirm final deployment at `https://aquifer-field.vercel.app` matches the integrated commit.
- Repository visibility is handled separately by the repository owner.
- Verify the ≤ 2-minute captioned demonstration video link while signed out.
- Submit before December 13, 2026, at 1:00 PM EST.
