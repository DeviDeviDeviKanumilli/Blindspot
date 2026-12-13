# Supporting source tables

## Bangladesh Special Study Areas

`bgs-special-study-areas.csv` preserves the published chemistry columns for 271 historical samples from Chapai Nawabganj, Faridpur and Lakshmipur. The Aquifer map plots the 270 well samples, uses total arsenic and preserves reported detection limits.

Citation and acknowledgement: BGS and DPHE (2001). *Arsenic contamination of groundwater in Bangladesh*. D. G. Kinniburgh and P. L. Smedley (eds). British Geological Survey Technical Report WC/00/19. [BGS reports and data](https://www.bgs.ac.uk/groundwater/quality/groundwater-and-health/arsenic-contamination-of-groundwater/bangladesh-reports/).

## BWDB Water Quality Monitoring Network

`bgs-bwdb-monitoring.csv` is the BGS source CSV for 113 boreholes in the Bangladesh Water Development Board (BWDB) water-quality monitoring network. Samples were collected mainly in May–July 1998; 11 north-east sites were sampled in 1999. The map uses the reported arsenic column and retains left-censored readings and their detection limits. These are historical monitoring stations, not a representative sample of household drinking-water wells or evidence of current water quality.

BGS permits reproduction with acknowledgement; for data-only use, the full report citation may be used instead: BGS and DPHE (2001). *Arsenic contamination of groundwater in Bangladesh*. D. G. Kinniburgh and P. L. Smedley (eds). British Geological Survey Technical Report WC/00/19. [Official BWDB data download](https://www.bgs.ac.uk/groundwater/download/bwdb-water-quality-monitoring-network/) · [BGS reports and data](https://www.bgs.ac.uk/groundwater/quality/groundwater-and-health/arsenic-contamination-of-groundwater/bangladesh-reports/).

## Bangladesh household well switching

`wells-household-switching.csv` is a supporting historical household-level study table. It is not a well-location layer and is not part of the canonical dataset registry.

- **Rows:** 3,020 households; the CSV export contains the five documented fields plus `rownames`, an export row index.
- **Observed switch status in this file:** yes 1,737; no 1,283. These are counts in this teaching dataset, not a population estimate.
- **Fields:** `switch` (yes/no); `arsenic` (hundreds of µg/L in the original well; every value is above 0.5, the study’s historical “safe” cutoff); `distance` (meters to the nearest known safe well); `education` (years of the household head); `association` (community organization participation, yes/no).
- **Geography:** the source documentation names an area of Araihazar upazila but supplies no coordinates. Do not map or spatially join these rows, or infer location, current operation, present-day water quality, or drinking-water safety.
- **Study context:** users of wells labeled unsafe were encouraged to switch; switching was checked after several years. The table is historical observational data and does not by itself establish a causal intervention effect.

### Provenance and rights

This file is copied without transformation from the prepared `Wells.csv` source file. It represents the `Wells` dataset documented in the `carData` R package. CRAN lists `carData` as `GPL (>= 2)` (GPL-2 or GPL-3); this redistributed copy is marked **GPL-3.0-or-later** under that package-level license. The package documentation cites the original Columbia `wells.dat` source but does not state a separate license for the underlying study data. No broader rights are asserted here. Keep this notice with the CSV; the license text is available at [GNU GPL v3](https://www.gnu.org/licenses/gpl-3.0.txt).

- Dataset documentation: [Rdatasets: carData::Wells](https://vincentarelbundock.github.io/Rdatasets/doc/carData/Wells.html)
- Package and declared license: [CRAN carData](https://cran.r-project.org/web/packages/carData/index.html)
- Original source file cited by the dataset documentation: [Gelman & Hill example data](https://sites.stat.columbia.edu/gelman/arm/examples/arsenic/wells.dat)
- Book reference: Gelman, A. and Hill, J. (2007). *Data Analysis Using Regression and Multilevel/Hierarchical Models*. Cambridge University Press.

## United States national WQX 3.0 snapshot

`src/data/usgs_wqp.json` is a compact latest-result-per-site extract from the official [Water Quality Portal WQX 3.0 results API](https://www.waterqualitydata.us/wqx3/Result/search). The pinned snapshot covers arsenic results from NWIS groundwater well sites collected from 2018-01-01 through 2025-12-31. It contains 6,300 retained sites across 49 U.S. states and Washington, D.C.; a separate Alaska state query with the same filters returned no records. This is an NWIS-only provider extract, not all Water Quality Portal providers or all historical WQP measurements.

The exact query is recorded in `src/data/usgs_wqp_meta.json`. To fetch a fresh raw CSV outside the deployable asset directory and regenerate the compact data and metadata:

```powershell
python scripts/fetch_wqp_national.py --output ..\aquifer-raw\wqp-nationwide\wqp-us-nwis-arsenic-2018-2025.csv
python scripts/preprocess_usgs_wqp.py ..\aquifer-raw\wqp-nationwide\wqp-us-nwis-arsenic-2018-2025.csv --output-dir src\data --coverage-note "For this national 2018–2025 NWIS query, a separate Alaska state query (US:02) returned no matching records. This NWIS-only extract is not all WQP providers or all historical WQP records."
```

The pinned raw CSV contained 11,422 rows and has SHA-256 `a4b36aec6d46a23501a90f3b421ceb85325015cb4d4299f7976383ee3b38abf3`. It is intentionally not included in `public/datasets` or the PWA cache. Processing retained 11,096 eligible measurements and 6,300 latest-site tuples, excluded 290 non-groundwater and 36 `Systematic Contamination` rows, and found no invalid units, coordinates, or numeric values. Of eligible measurements, 8,820 were marked Accepted, 2,276 Provisional, and 2,827 non-detect; qualifiers and limits are retained without substituting zero. Same-day resolution dropped 1,386 extra readings from 1,186 duplicate site-date groups. The processed JSON is about 0.76 MB.

The records are monitoring/observation wells and should not be treated as verified household drinking-water wells. Neighborhood switching optimization is disabled. The public-domain status applies to U.S. government records in this extract; consult WQP's [data and disclaimer information](https://www.waterqualitydata.us/dataAccessHelp) for source attribution and limitations.

## Bangladesh Arsenic Risk Reduction Program (ARRP) data availability

ARRP is an important national-scale data source, but no openly downloadable, well-level ARRP file with documented public redistribution rights was identified in the official materials reviewed for this release (as of 2026-12-12). We therefore do not include or recreate ARRP well-level records in this repository. Obtain the data and written reuse terms from DPHE or the research partners before building a public import.

The [January 2026 IGC project report](https://www.theigc.org/sites/default/files/2026-01/Best-Final-Report-January-2026.pdf) reports 6.3 million well tests collected during 2021–2023 across approximately 300 upazilas, with a cleaned analysis set of about 6.0 million wells. It also states that tests were capped at 2,500 per union and roughly one-third of villages were absent; ARRP is therefore not a complete census of drinking-water wells. The [November 2026 working-paper listing](https://www.theigc.org/publications/improving-state-effectiveness-arsenic-risk-mitigation-experimental-evidence-bangladesh) and [November 2026 policy brief](https://www.theigc.org/publications/better-data-not-enough-targeting-arsenic-safe-wells-bangladesh) link publications, not a downloadable well-level dataset. The policy brief describes the project using DPHE test data and machine-learning estimates to produce village-level risk information; those derived outputs are not the underlying point records.

DPHE's current [software directory](https://dphe.gov.bd/pages/static-pages/6922dd01933eb65569e13226) links its arsenic-checking app and Water Quality Testing & Report Management System. These are service links, not an open bulk-download or reuse license. Access to an app or dashboard does not by itself authorize extraction or republication of its well-level records.
