# BGS/DPHE 2001 supporting tables

These files are supporting historical survey tables downloaded from the British Geological Survey (BGS) Bangladesh data inventory. The CSV bytes are preserved as published; they are not registered as a separate application dataset.

| File | Contents | CSV records | Columns | Source file | SHA-256 |
| --- | --- | ---: | ---: | --- | --- |
| `bgs-dphe-2001-nhs-additional-trace-elements-icp-ms.csv` | Additional National Hydrochemical Survey samples analyzed for trace elements by ICP-MS | 25 | 48 | `NatSurvExtendedData.csv` | `7eeee4278dd8505186cbebd630d10182392f91a809d9cfc026054b223657ed6b` |
| `bgs-dphe-2001-nhs-surface-geology-classification.csv` | Surface-geology classifications for National Hydrochemical Survey sample sites | 3,534 | 5 | `NHSGeology.csv` | `3ae1f56a0ec6733ba4d84fb559e4d640a7cd91123ee7a8bd2db670a1b9de1934` |

The ICP-MS CSV retains the BGS preamble and units row: its column header is on line 5 and sample records begin on line 7. The geology table contains sample identifiers and classifications, not coordinates; it is not a standalone map layer.

## Sources

- [BGS Bangladesh reports and data inventory](https://www.bgs.ac.uk/groundwater/quality/groundwater-and-health/arsenic-contamination-of-groundwater/bangladesh-reports/)
- [Additional NHS data for some trace elements in selected samples (by ICP-MS)](https://www.bgs.ac.uk/groundwater/download/additional-nhs-data-for-some-trace-elements/) (BGS download package 4005)
- [Surface geology classification](https://www.bgs.ac.uk/groundwater/download/bangladesh-surface-geology-classification/) (BGS download package 4014)

## Acknowledgement

BGS permits reproduction of material from these pages subject to this acknowledgement:

> This material was produced by the British Geological Survey and the Department of Public Health Engineering (Bangladesh) undertaking a project funded by the UK Department for International Development (DFID). Any views expressed are not necessarily those of DFID.

For reproduced data, BGS also permits substituting this full citation:

> BGS and DPHE. 2001. *Arsenic contamination of groundwater in Bangladesh*. Kinniburgh, D G, and Smedley, P L (editors). British Geological Survey Technical Report WC/00/19. (Nottingham, UK: British Geological Survey.)
