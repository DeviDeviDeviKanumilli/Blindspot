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
