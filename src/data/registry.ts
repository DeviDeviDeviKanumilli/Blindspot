import type { Batch, Measurement, WaterSource } from "../types/aquifer.ts";
import regions from "./hubeau_meta.json";
import bdMeta from "./bd_meta.json";
import bdKitMeta from "./bd_araihazar_kit_meta.json";
import pkMeta from "./pk_2724_meta.json";
import bgsNatMeta from "./bgs_national_meta.json";
import bgsMandariMeta from "./bgs_mandari_meta.json";
import bgsSpecialMeta from "./bgs_special_meta.json";
import bgsBwdbMeta from "./bgs_bwdb_meta.json";
import hsPaired from "./hs_paired_validation.json";
import indiaMeta from "./transitions.json";
import usgsMeta from "./usgs_wqp_meta.json";
import caGamaMeta from "./ca_gama_meta.json";
import eawagMeta from "./eawag_global_meta.json";
import gemstatMeta from "./gemstat_gw_meta.json";
import khMeta from "./kh_wellmap_meta.json";
import vnMeta from "./vn_rrd_meta.json";
import mxMeta from "./mx_lagunera_meta.json";

export type DatasetCategory =
  | "historical_lab"
  | "historical_field_kit"
  | "regional_monitoring"
  | "public_supply_monitoring"
  | "global_pixel_synthesis"
  | "paired_calibration";

export type AnalysisMode =
  | "map"
  | "spatial_optimization"
  | "regional_summary"
  | "temporal_replay"
  | "kit_calibration";

export type MapDatasetId =
  | `fr-${string}`
  | `gems-${string}`
  | "bd-araihazar"
  | "bd-araihazar-kit"
  | "bd-hs-paired"
  | "pk-punjab-2724"
  | "bd-bgs-mandari"
  | "bd-bgs-national"
  | "bd-bgs-special"
  | "bd-bgs-bwdb"
  | "kh-wellmap-2010"
  | "vn-rrd-2011"
  | "mx-comarca-lagunera"
  | "global-gemstat-gw"
  | "us-ca-gama"
  | "us-usgs-wqp"
  | "global-eawag-2020";

export type RegistryDatasetId =
  | MapDatasetId
  | "in-cgwb-2024";

export interface TemporalSummary {
  multiDateWells: number;
  totalMeasurements: number;
  crossings10: {
    first_to_last_up: number;
    first_to_last_down: number;
    any_consecutive: number;
  };
  crossings50: {
    first_to_last_up: number;
    first_to_last_down: number;
    any_consecutive: number;
  };
  annualTrends?: Array<{
    year: number;
    municipal_wells_tested: number;
    above_10: number;
    above_50: number;
    pct_above_10: number;
  }>;
}

export interface DatasetDescriptor {
  id: RegistryDatasetId;
  name: string;
  shortName: string;
  country: string;
  region: string;
  category: DatasetCategory;
  categoryLabel: string;
  provenanceUrl: string;
  citation: string;
  license: string;
  licenseUrl?: string;
  recordCount: number;
  method:
    | "lab"
    | "field_kit"
    | "paired_kit_and_lab"
    | "monitoring_aggregate"
    | "pixel_synthesis";
  instrument: string;
  availableAnalytes: string[];
  collectionDatePrecision: string;
  geographicPrecision: string;
  limitations: string[];
  supportedModes: AnalysisMode[];
  disabledOptimizationReason?: string;
  regionLabel?: string;
  temporalSummary?: TemporalSummary;
}

export interface WellMeta {
  place: string;
  censored?: boolean;
  depth?: string;
  secondary?: string;
  wellType?: string;
  collectionDate?: string;
  sampleName?: string;
  sampleDatesCount?: number;
  firstValue?: number;
  crossed10?: boolean;
  statusNote?: string;
}

export interface LoadedDataset {
  descriptor: DatasetDescriptor;
  batch: Batch;
  metaById: Map<string, WellMeta>;
  loadMs: number;
}

export const DATASET_REGISTRY: readonly DatasetDescriptor[] = [
  {
    id: "bd-araihazar",
    name: "Araihazar, Bangladesh (HydroShare Dataset 2)",
    shortName: "Araihazar, Bangladesh",
    country: "Bangladesh",
    region: "Araihazar Upazila, Narayanganj",
    category: "historical_lab",
    categoryLabel: "Historical laboratory survey",
    provenanceUrl: bdMeta.doi,
    citation: bdMeta.citation,
    license: bdMeta.license,
    licenseUrl: bdMeta.license_url,
    recordCount: bdMeta.retained_wells,
    method: "lab",
    instrument: "Laboratory arsenic assay (reported in ppb, 1:1 µg/L)",
    availableAnalytes: ["Arsenic (ppb)"],
    collectionDatePrecision:
      "Unavailable per well (2000–01 survey context; Year column is installation year)",
    geographicPrecision: "Reported GPS coordinates (32 shared coordinate pairs across 66 wells)",
    limitations: [
      "Historical survey only; individual sample collection dates unavailable.",
      "Ownership, sharing permission, and current operational status are unknown.",
      "Straight-line proximity does not establish walking distance or safe water access.",
    ],
    supportedModes: ["map", "spatial_optimization", "regional_summary"],
  },
  {
    id: "bd-araihazar-kit",
    name: "Araihazar Extended Field-Kit Survey",
    shortName: "Araihazar Field Kits (Bangladesh)",
    country: "Bangladesh",
    region: "Araihazar and surrounding survey unions",
    category: "historical_field_kit",
    categoryLabel: "Historical field-kit categories",
    provenanceUrl: bdKitMeta.source_url,
    citation: bdKitMeta.citation,
    license: bdKitMeta.license,
    licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
    recordCount: bdKitMeta.retained_observations,
    method: "field_kit",
    instrument: "Historical field-kit categories as published in As_Result",
    availableAnalytes: ["Arsenic field-kit category", "Depth (reported m)"],
    collectionDatePrecision: "Individual collection dates unavailable",
    geographicPrecision: "Reported survey coordinates",
    limitations: [
      "Reported field-kit categories are screening observations. Categories 0 and 999 have no explicit quantitative interpretation in this workbook and remain indeterminate.",
      "Repeated IDs and coordinates are possible. Counts describe recorded observations.",
    ],
    supportedModes: ["map", "regional_summary"],
    disabledOptimizationReason: "Historical category-only evidence is for survey review.",
    regionLabel: "Union",
  },
  {
    id: "pk-punjab-2724",
    name: "Northern Punjab, Pakistan (EarthChem 2724)",
    shortName: "Northern Punjab, Pakistan",
    country: "Pakistan",
    region: "Northern Punjab / Ravi floodplain & doabs (215 villages)",
    category: "historical_field_kit",
    categoryLabel: "Historical field-kit screening survey",
    provenanceUrl: pkMeta.doi,
    citation: pkMeta.citation,
    license: pkMeta.license,
    licenseUrl: pkMeta.license_url,
    recordCount: pkMeta.retained_records,
    method: "field_kit",
    instrument: pkMeta.instrument,
    availableAnalytes: [
      "Arsenic (field kit µg/L bins)",
      "Depth (ft)",
      "EC (µS/cm)",
      "pH",
      "NO₃ (mg/L)",
      "Fe (mg/L)",
      "SO₄ (mg/L)",
      "Fluoride (mg/L)",
    ],
    collectionDatePrecision: "Absent in source workbook (unknown)",
    geographicPrecision:
      "GPS per record (20,575 records; 19,672 distinct coord pairs; 983 repeated collector IDs with differing coords — joined positionally)",
    limitations: [
      "Categorical field-kit screening bins (0, 10, 20, 25, 50, 100, 200, 300, 400, 500, 1,000 µg/L) — NOT continuous laboratory measurements.",
      "Recorded 0 µg/L (14,314 records) reflects visual kit bin 0 and does NOT prove absence of arsenic.",
      "20,575 geolocated well-test records (19,672 distinct coordinates); do not interpret as 20,575 verified unique physical wells.",
      "Collection dates and access permissions are unknown; do not transfer Bangladesh kit calibration directly without Pakistan paired lab validation.",
    ],
    supportedModes: ["map", "spatial_optimization"],
  },
  {
    id: "bd-bgs-mandari",
    name: "Mandari Village, Lakshmipur (BGS/DPHE)",
    shortName: "Mandari Village, Bangladesh",
    country: "Bangladesh",
    region: "Mandari Village, Lakshmipur District",
    category: "historical_lab",
    categoryLabel: "Historical village laboratory survey",
    provenanceUrl: bgsMandariMeta.source_url,
    citation: bgsMandariMeta.citation,
    license: bgsMandariMeta.license,
    recordCount: bgsMandariMeta.retained_boreholes,
    method: "lab",
    instrument: "BGS/DPHE laboratory assay (µg/L; paired Arsenator also recorded)",
    availableAnalytes: ["Arsenic lab (µg/L)", "Arsenic Arsenator (µg/L)", "Depth (m)"],
    collectionDatePrecision: `Exact sample dates (${bgsMandariMeta.date_range.join(" to ")})`,
    geographicPrecision: "Village borehole GPS (median 75.6 m nearest-neighbor spacing)",
    limitations: [
      "Historical 1999 survey — unsuitable for current drinking-water decisions.",
      "ICP-AES laboratory detection limit is 30 µg/L (25 boreholes recorded as '<30 µg/L' are indeterminate at the 10 µg/L WHO guideline, leaving 0 determinate <=10 µg/L candidates; switching optimization is valid at the 50 µg/L Bangladesh national standard with 70 determinate <=50 µg/L candidates vs 166 >50 µg/L).",
    ],
    supportedModes: ["map", "spatial_optimization"],
  },
  {
    id: "bd-bgs-national",
    name: "Bangladesh National Hydrochemical Survey (BGS/DPHE)",
    shortName: "Bangladesh National (BGS)",
    country: "Bangladesh",
    region: "61 Districts nationwide",
    category: "regional_monitoring",
    categoryLabel: "Historical national reconnaissance survey",
    provenanceUrl: bgsNatMeta.source_url,
    citation: bgsNatMeta.citation,
    license: bgsNatMeta.license,
    recordCount: bgsNatMeta.retained_boreholes,
    method: "lab",
    instrument: "BGS/DPHE ICP-AES / AFS laboratory assay (µg/L; 1,105 censored < DL)",
    availableAnalytes: ["Arsenic (µg/L)", "Iron (mg/L)", "Manganese (mg/L)", "Depth (m)"],
    collectionDatePrecision: `Exact sample dates (${bgsNatMeta.date_range.join(" to ")})`,
    geographicPrecision:
      "National reconnaissance boreholes (median 2,957 m nearest-neighbor spacing; only 7.6% within 100 m)",
    limitations: [
      "Neighborhood-level switching optimization (50–200 m) is DISABLED: reconnaissance spacing (~3 km median) cannot support local well-switching claims.",
      "1,105 of 3,534 boreholes are censored below laboratory detection limits (994 '<0.5 µg/L', 111 '<6 µg/L'); detection limits and '<' qualifiers are preserved without zero substitution.",
      "Historical 1998–99 survey — for national/district-scale analysis only.",
    ],
    supportedModes: ["map", "regional_summary"],
    disabledOptimizationReason: bgsNatMeta.spatial_density_assessment.reason,
    regionLabel: "District",
  },
  {
    id: "bd-bgs-special",
    name: "Bangladesh Special Study Areas (BGS/DPHE)",
    shortName: "Bangladesh Special Study Areas",
    country: "Bangladesh",
    region: "Chapai Nawabganj, Faridpur and Lakshmipur",
    category: "regional_monitoring",
    categoryLabel: "Historical boreholes and dug wells",
    provenanceUrl: bgsSpecialMeta.source_url,
    citation: bgsSpecialMeta.citation,
    license: bgsSpecialMeta.license,
    recordCount: bgsSpecialMeta.retained_boreholes,
    method: "lab",
    instrument: "BGS/DPHE laboratory chemistry, including qualified arsenic results",
    availableAnalytes: ["Arsenic (µg/L)", "Iron (mg/L)", "Manganese (mg/L)", "Depth (m)"],
    collectionDatePrecision: "Sample dates as reported",
    geographicPrecision: "Published study sample coordinates",
    limitations: [
      bgsSpecialMeta.survey_note,
      bgsSpecialMeta.censoring_policy,
    ],
    supportedModes: ["map", "regional_summary"],
    disabledOptimizationReason: "Sampling design does not establish household access or local alternatives.",
    regionLabel: "District",
  },
  {
    id: "bd-bgs-bwdb",
    name: "Bangladesh BWDB Water-Quality Monitoring Network (BGS/DPHE)",
    shortName: "Bangladesh BWDB Monitoring",
    country: "Bangladesh",
    region: "Bangladesh water-quality monitoring network",
    category: "regional_monitoring",
    categoryLabel: "Historical monitoring boreholes",
    provenanceUrl: bgsBwdbMeta.source_url,
    citation: bgsBwdbMeta.citation,
    license: bgsBwdbMeta.license,
    recordCount: bgsBwdbMeta.retained_boreholes,
    method: "lab",
    instrument: "BGS/DPHE laboratory chemistry, including qualified arsenic results",
    availableAnalytes: ["Arsenic (µg/L)", "Iron (mg/L)", "Manganese (mg/L)", "Depth (m)"],
    collectionDatePrecision: "Sample dates as reported",
    geographicPrecision: "Published monitoring station coordinates",
    limitations: [bgsBwdbMeta.survey_note, bgsBwdbMeta.censoring_policy],
    supportedModes: ["map", "regional_summary"],
    disabledOptimizationReason: "Monitoring boreholes are historical research locations.",
    regionLabel: "District",
  },
  {
    id: "us-ca-gama",
    name: "California GAMA & DDW Public-Supply Wells (SWRCB)",
    shortName: "California GAMA & DDW (US)",
    country: "United States",
    region: "California statewide (58 counties; untreated raw groundwater)",
    category: "public_supply_monitoring",
    categoryLabel: "Untreated public-supply & GAMA monitoring wells",
    provenanceUrl: caGamaMeta.source_url,
    citation: caGamaMeta.citation,
    license: caGamaMeta.license,
    recordCount: caGamaMeta.retained_wells,
    method: "lab",
    instrument: caGamaMeta.instrument,
    availableAnalytes: [
      `Arsenic (µg/L; ${caGamaMeta.retained_measurements.toLocaleString()} lab tests across ${caGamaMeta.retained_wells.toLocaleString()} wells; ${caGamaMeta.non_detect_measurements.toLocaleString()} non-detects, ${caGamaMeta.indeterminate_observations["10"]} indeterminate at 10 µg/L)`,
    ],
    collectionDatePrecision: `Exact sample dates (${caGamaMeta.date_range.join(" to ")})`,
    geographicPrecision:
      `Statewide public-supply & monitoring well coordinates (${caGamaMeta.wells_by_category.Municipal.toLocaleString()} Municipal, ${caGamaMeta.wells_by_category.Domestic.toLocaleString()} Domestic, ${caGamaMeta.wells_by_category.Monitoring} Monitoring, ${caGamaMeta.wells_by_category["Irrigation / Industrial"]} Irrigation, ${caGamaMeta.wells_by_category["Water Supply, Other"]} Other)`,
    limitations: [
      caGamaMeta.untreated_water_note,
      caGamaMeta.censoring_policy,
      caGamaMeta.disabled_optimization_reason,
      `DDW datastore covers 2010–2019 (${caGamaMeta.measurements_by_resource.DDW_2010_2019.toLocaleString()} retained measurements) and GAMA program covers 2002–2024 (${caGamaMeta.measurements_by_resource.GAMA_2002_2024.toLocaleString()} measurements); the 2020–present DDW CKAN datastore table was empty at query time.`,
    ],
    supportedModes: ["map", "regional_summary", "temporal_replay"],
    disabledOptimizationReason: caGamaMeta.disabled_optimization_reason,
    regionLabel: "County",
    temporalSummary: {
      multiDateWells: caGamaMeta.multi_date_wells,
      totalMeasurements: caGamaMeta.retained_measurements,
      crossings10: caGamaMeta.temporal_crossings_all_wells["10"],
      crossings50: caGamaMeta.temporal_crossings_all_wells["50"],
      annualTrends: caGamaMeta.annual_municipal_trends_2010_2019,
    },
  },
  {
    id: "us-usgs-wqp",
    name: usgsMeta.title,
    shortName: "USGS WQX 3.0 (US)",
    country: "United States",
    region: `NWIS groundwater wells in ${usgsMeta.geographic_coverage} (2018–2025)`,
    category: "regional_monitoring",
    categoryLabel: "USGS NWIS groundwater monitoring wells (WQX 3.0)",
    provenanceUrl: usgsMeta.source_url,
    citation: usgsMeta.citation,
    license: usgsMeta.license,
    recordCount: usgsMeta.retained_wells,
    method: "lab",
    instrument: usgsMeta.instrument,
    availableAnalytes: [
      `Arsenic (µg/L), ${usgsMeta.retained_measurements.toLocaleString()} groundwater results from ${usgsMeta.retained_wells.toLocaleString()} wells, including ${usgsMeta.non_detect_measurements.toLocaleString()} non-detects`,
    ],
    collectionDatePrecision: `Exact sample dates (${usgsMeta.date_range.join(" to ")})`,
    geographicPrecision:
      "USGS NWIS well coordinates, using standardized portal coordinates when available",
    limitations: [
      usgsMeta.spatial_density_assessment.reason,
      usgsMeta.coverage_note,
      "USGS NWIS wells are monitoring/observation/mixed wells — NOT verified household drinking-water wells.",
      `Includes ${usgsMeta.provisional_measurements.toLocaleString()} provisional USGS measurements with status retained per record.`,
    ],
    supportedModes: ["map", "regional_summary", "temporal_replay"],
    disabledOptimizationReason: usgsMeta.spatial_density_assessment.reason,
    regionLabel: "County, State",
    temporalSummary: {
      multiDateWells: usgsMeta.multi_date_wells,
      totalMeasurements: usgsMeta.retained_measurements,
      crossings10: usgsMeta.temporal_crossings["10"],
      crossings50: usgsMeta.temporal_crossings["50"],
    },
  },
  {
    id: "global-eawag-2020",
    name: "Eawag Global Groundwater Arsenic Synthesis (1 km² Pixels)",
    shortName: "Eawag Global (1 km² pixels)",
    country: "Global",
    region: "Worldwide 1 km² pixel-averaged synthesis (Podgorski & Berg 2020)",
    category: "global_pixel_synthesis",
    categoryLabel: "Aggregated 1 km² global pixel synthesis (NOT individual wells)",
    provenanceUrl: eawagMeta.doi,
    citation: eawagMeta.citation,
    license: eawagMeta.license,
    licenseUrl: eawagMeta.license_url,
    recordCount: eawagMeta.retained_pixels,
    method: "pixel_synthesis",
    instrument: "1 km² spatially averaged multi-study compilation (ppb)",
    availableAnalytes: ["1 km² Pixel-Averaged Arsenic (ppb)"],
    collectionDatePrecision: "Multi-decade global compilation (no per-pixel test date)",
    geographicPrecision: "1 km² grid-cell centroids (NOT individual well locations)",
    limitations: [
      eawagMeta.aggregation_warning,
      "Macro-region counts use bounding-box geographic groupings for summary display only.",
    ],
    supportedModes: ["map", "regional_summary"],
    disabledOptimizationReason: eawagMeta.aggregation_warning,
    regionLabel: "Macro-region",
  },
  {
    id: "bd-hs-paired",
    name: "Araihazar Paired Field-Kit vs Lab (HydroShare Dataset 1)",
    shortName: "Araihazar Kit vs Lab",
    country: "Bangladesh",
    region: "Araihazar Upazila",
    category: "paired_calibration",
    categoryLabel: "Paired analytical validation dataset",
    provenanceUrl: hsPaired.doi,
    citation: hsPaired.citation,
    license: hsPaired.license,
    licenseUrl: hsPaired.license_url,
    recordCount: hsPaired.valid_pairs,
    method: "paired_kit_and_lab",
    instrument: "Field test kit categories paired with laboratory ICP-MS/assay (ppb)",
    availableAnalytes: ["Field-kit As category (ppb)", "Laboratory As (ppb)"],
    collectionDatePrecision: "Historical paired study cohort (no per-sample dates)",
    geographicPrecision: `${hsPaired.geolocated_pairs} of ${hsPaired.valid_pairs} pairs geolocated`,
    limitations: [
      hsPaired.transferability_warning,
      hsPaired.lab_detection_note,
    ],
    supportedModes: ["map", "kit_calibration"],
    disabledOptimizationReason:
      "Paired measurements are a historical calibration study.",
  },
  {
    id: "kh-wellmap-2010",
    name: "Cambodia National WellMap — Arsenic Subset (MRD / UNICEF / RDI)",
    shortName: "Cambodia WellMap (2010)",
    country: "Cambodia",
    region: "24 Provinces nationwide (Mekong & Tonle Sap basins)",
    category: "historical_field_kit",
    categoryLabel: "Historical national well archive (mixed kit/DWQI)",
    provenanceUrl: khMeta.source_url,
    citation: khMeta.citation,
    license: khMeta.license,
    recordCount: khMeta.retained_records,
    method: "field_kit",
    instrument: khMeta.instrument,
    availableAnalytes: [
      `Arsenic (µg/L; ${khMeta.retained_records.toLocaleString()} valid geolocated records of ${khMeta.raw_geojson_features.toLocaleString()} WellMap features)`,
    ],
    collectionDatePrecision: "Historical test dates recorded per entry (2006–2010 archive)",
    geographicPrecision: `${khMeta.well_level_database_coords.toLocaleString()} well-level DATABASE coords + ${khMeta.village_centroid_phum_coords.toLocaleString()} PHUM COORD village centroids (UTM 48N → WGS84)`,
    limitations: [
      khMeta.censoring_note,
      khMeta.disabled_optimization_reason,
      "3,335 records have village-centroid ('PHUM COORD') precision and must never be treated as individual well GPS coordinates.",
    ],
    supportedModes: ["map", "regional_summary"],
    disabledOptimizationReason: khMeta.disabled_optimization_reason,
    regionLabel: "Province",
  },
  {
    id: "vn-rrd-2011",
    name: "Vietnam Red River Delta Survey (Winkel et al. 2011, PNAS / Eawag)",
    shortName: "Vietnam Red River Delta",
    country: "Vietnam",
    region: "16 Red River Delta Provinces",
    category: "historical_lab",
    categoryLabel: "Historical regional laboratory survey",
    provenanceUrl: vnMeta.doi,
    citation: vnMeta.citation,
    license: vnMeta.license,
    recordCount: vnMeta.retained_wells,
    method: "lab",
    instrument: vnMeta.instrument,
    availableAnalytes: ["Arsenic (µg/L)", "Depth (m)", "Iron (mg/L)", "Manganese (mg/L)", "pH"],
    collectionDatePrecision: `Survey dates (${vnMeta.date_range.join(" to ")}; mix of exact dates and month-year labels)`,
    geographicPrecision: "GPS per well (512 wells; median 3,201 m nearest-neighbor spacing; 0 within 200 m)",
    limitations: [
      vnMeta.spatial_density_assessment.reason,
      "Historical 2005–2007 survey; unsuitable for current household drinking-water decisions.",
    ],
    supportedModes: ["map", "regional_summary"],
    disabledOptimizationReason: vnMeta.spatial_density_assessment.reason,
    regionLabel: "Province",
  },
  {
    id: "mx-comarca-lagunera",
    name: "Comarca Lagunera, Mexico — Arsenic & Fluoride Network (Zenodo 23424291)",
    shortName: "Comarca Lagunera, Mexico",
    country: "Mexico",
    region: "Comarca Lagunera aquifer (Coahuila / Durango)",
    category: "regional_monitoring",
    categoryLabel: "Aquifer monitoring-network design survey",
    provenanceUrl: mxMeta.doi,
    citation: mxMeta.citation,
    license: mxMeta.license,
    recordCount: mxMeta.retained_wells,
    method: "lab",
    instrument: mxMeta.instrument,
    availableAnalytes: ["Arsenic (µg/L)", "Fluoride (mg/L)", "Water use", "Multicriteria priority weight (αw)"],
    collectionDatePrecision: "Aquifer monitoring snapshot (no individual collection dates in Zenodo workbook)",
    geographicPrecision: "UTM WGS84 Zone 13N converted to WGS84 (median 1,541 m spacing; 21 wells within 50 m of GEMStat Mexico stations — kept distinct by namespace)",
    limitations: [
      mxMeta.methodology_comparison_note,
      `58 public-supply and 58 agricultural wells (97.4% > 10 µg/L; 35.3% > 50 µg/L; ${mxMeta.threshold_counts_ug_l.fluoride_above_1_5_mg_l} with Fluoride > 1.5 mg/L).`,
    ],
    supportedModes: ["map", "regional_summary"],
    disabledOptimizationReason: mxMeta.methodology_comparison_note,
    regionLabel: "Water use",
  },
  {
    id: "global-gemstat-gw",
    name: "UNEP GEMS/Water GFQA v3 — Groundwater Arsenic (16 Countries)",
    shortName: "UNEP GEMStat (16 Countries)",
    country: "16 Countries (Mexico & Europe)",
    region: "16 countries with open groundwater arsenic records (1990–2023)",
    category: "regional_monitoring",
    categoryLabel: "Multi-country groundwater monitoring stations",
    provenanceUrl: gemstatMeta.doi,
    citation: gemstatMeta.citation,
    license: gemstatMeta.license,
    recordCount: gemstatMeta.retained_groundwater_stations,
    method: "lab",
    instrument: gemstatMeta.instrument,
    availableAnalytes: [
      `Arsenic (As-Tot / As-Dis in mg/l normalized to µg/L; ${gemstatMeta.retained_groundwater_measurements.toLocaleString()} tests across ${gemstatMeta.retained_groundwater_stations.toLocaleString()} stations; ${gemstatMeta.non_detect_measurements.toLocaleString()} censored non-detects)`,
    ],
    collectionDatePrecision: `Exact sample dates (${gemstatMeta.date_range.join(" to ")})`,
    geographicPrecision: "National groundwater monitoring station coordinates (strictly filtered from 492,999 all-water-type rows to 30,671 groundwater rows across 16 countries — NOT the 42-country surface-water footprint)",
    limitations: [
      gemstatMeta.censoring_policy,
      gemstatMeta.disabled_optimization_reason,
      "Analysis Method Code is '0' (unspecified) across all 30,671 open groundwater records; 21 Mexican stations overlap within 50 m of Comarca Lagunera and remain separated by namespace.",
    ],
    supportedModes: ["map", "regional_summary", "temporal_replay"],
    disabledOptimizationReason: gemstatMeta.disabled_optimization_reason,
    regionLabel: "Country",
    temporalSummary: {
      multiDateWells: gemstatMeta.multi_date_stations,
      totalMeasurements: gemstatMeta.retained_groundwater_measurements,
      crossings10: gemstatMeta.temporal_crossings["10"],
      crossings50: gemstatMeta.temporal_crossings["50"],
    },
  },
  {
    id: "in-cgwb-2024",
    name: "India CGWB 2024 Seasonal Monitoring (Aggregate + Local CSV)",
    shortName: "India CGWB 2024",
    country: "India",
    region: "National groundwater monitoring network",
    category: "regional_monitoring",
    categoryLabel: "Seasonal institutional monitoring stations",
    provenanceUrl: indiaMeta.meta.official_url,
    citation: "Central Ground Water Board (CGWB), Ground Water Quality Data 2024 (processed mirror).",
    license: "Aggregate statistics only; supply third-party CSV locally for row-level replay",
    recordCount: indiaMeta.meta.matched_pairs,
    method: "monitoring_aggregate",
    instrument: "CGWB institutional monitoring station reports (pre/post-monsoon)",
    availableAnalytes: ["Arsenic (ppb)", "Fluoride", "Nitrate", "Iron", "Uranium (via local CSV)"],
    collectionDatePrecision: "2024 seasonal labels only (Pre-Monsoon / Post-Monsoon)",
    geographicPrecision: "Monitoring station coordinates (not household drinking wells)",
    limitations: [
      "Institutional monitoring stations only — do not equate with household drinking-water wells.",
      `${indiaMeta.meta.pre_monsoon_zero_count} pre-monsoon and ${indiaMeta.meta.post_monsoon_zero_count} post-monsoon records report 0.0 ppb (likely below detection limit).`,
    ],
    supportedModes: ["temporal_replay"],
  },
  ...regions.map(({id,name,count}): DatasetDescriptor => ({
    id: id as MapDatasetId, name: `ADES groundwater arsenic · ${name}, France (2024)`,
    shortName: name + " · ADES", country: "France", region: name,
    category: "regional_monitoring", categoryLabel: "France · Groundwater monitoring · 2024",
    provenanceUrl: "https://hubeau.eaufrance.fr/page/api-qualite-nappes",
    citation: "Eaufrance / BRGM, ADES via Hub’Eau, groundwater quality, arsenic (1369), 2024. Extracted 2026-12-13.",
    license: "Licence Ouverte 2.0", recordCount: count, method: "lab",
    instrument: "ADES monitoring network, methods vary", availableAnalytes: ["Arsenic (µg/L)"],
    collectionDatePrecision: "Sample date in 2024", geographicPrecision: "Reported BSS station coordinates",
    limitations: ["Latest 2024 sample per station, qualification 1 only. Ambiguous samples excluded. Below-limit results retain reported bounds."],
    supportedModes: ["map","regional_summary"], regionLabel: "Commune",
    disabledOptimizationReason: "Monitoring stations cannot establish access to drinking wells."
  })),
  ...Object.entries(gemstatMeta.stations_by_country).map(([country,count]): DatasetDescriptor => ({
    id: `gems-${country.toLowerCase()}`, name: "GEMStat groundwater · "+country,
    shortName: country+" · GEMStat", country, region: country,
    category: "regional_monitoring", categoryLabel: "GEMStat · Country subset",
    provenanceUrl: gemstatMeta.doi, citation: gemstatMeta.citation, license: gemstatMeta.license,
    recordCount: count, method: "lab", instrument: gemstatMeta.instrument,
    availableAnalytes: ["Arsenic (µg/L)"], collectionDatePrecision: "Latest station sample date",
    geographicPrecision: "GEMStat monitoring station coordinates",
    limitations: ["Included in the 16-country GEMStat archive.", gemstatMeta.censoring_policy],
    supportedModes: ["map","regional_summary"], regionLabel: "Country",
    disabledOptimizationReason: gemstatMeta.disabled_optimization_reason
  })),
];

export const MAP_DATASETS = DATASET_REGISTRY.filter((d) =>
  d.supportedModes.includes("map"),
) as readonly (DatasetDescriptor & { id: MapDatasetId })[];

export function getDescriptor(id: RegistryDatasetId): DatasetDescriptor {
  const found = DATASET_REGISTRY.find((d) => d.id === id);
  if (!found) throw new Error(`Unknown dataset: ${id}`);
  return found;
}

const cache = new Map<MapDatasetId, LoadedDataset>();

/**
 * Lazily loads and normalizes a map-capable dataset into the shared Aquifer Batch schema.
 * Heavy datasets (Pakistan 20,575; CA GAMA 16,669; Eawag Global 56,190) are dynamically
 * code-split and loaded only when selected.
 */
export async function loadMapDataset(id: MapDatasetId): Promise<LoadedDataset> {
  const cached = cache.get(id);
  if (cached) return cached;

  const started = performance.now();
  const descriptor = getDescriptor(id);
  const sources: WaterSource[] = [];
  const measurements: Measurement[] = [];
  const metaById = new Map<string, WellMeta>();

  if (id.startsWith("gems-")) {
    const parent = await loadMapDataset("global-gemstat-gw");
    for (const station of parent.batch.sources) {
      if (station.country !== descriptor.country) continue;
      sources.push(station);
      metaById.set(station.source_id, parent.metaById.get(station.source_id)!);
    }
    measurements.push(...parent.batch.measurements.filter(m => metaById.has(m.source_id)));
  } else if (id.startsWith("fr-")) {
    const data = (await import("./hubeau.json")).default as unknown as Record<string, [string,number,number,number,number,string,string][]>;
    for (const [sid,latitude,longitude,value,remark,place,date] of data[id]) {
      const source_id = "ADES-"+sid;
      const censored = remark !== 1;
      sources.push({
        source_id, external_id:sid, namespace:"ades-2024", country:"France",
        latitude, longitude, location_precision:descriptor.geographicPrecision,
        source_type:"monitoring_well", ownership:"unknown", sharing_status:"unknown",
        operational_status:"unknown", preferred_language:"fr",
        provenance:descriptor.citation, data_scope:"historical",
      });
      measurements.push({
        measurement_id:source_id+"-"+date, source_id, analyte:"arsenic", value,
        original_unit:"µg/L", normalized_ug_l:censored ? Number.NaN : value,
        collection_date:date, method:"lab", verification_status:"pending_review",
        dataset_id:id, provenance:descriptor.citation, data_scope:"historical",
        qualifier:censored ? "<" : "=", censored, detection_limit_ug_l:censored ? value : null,
      });
      metaById.set(source_id,{ place,censored,wellType:"ADES monitoring station",collectionDate:date,
        secondary:descriptor.region+" · "+date });
    }
  } else if (id === "bd-araihazar") {
    const [rowsMod, villagesMod] = await Promise.all([
      import("./bd.json"),
      import("./villages.json"),
    ]);
    const rows = rowsMod.default as [string, number, number, number][];
    const villages = villagesMod.default as Record<string, string>;
    for (const [wid, lat, lon, val] of rows) {
      const source_id = `BD-${wid}`;
      sources.push({
        source_id,
        external_id: String(wid),
        namespace: "hydroshare-arai-2021",
        country: "Bangladesh",
        latitude: +lat,
        longitude: +lon,
        location_precision: "reported GPS coordinates (historical survey)",
        source_type: "drinking_well",
        ownership: "unknown",
        sharing_status: "unknown",
        operational_status: "unknown",
        preferred_language: "bn",
        provenance: `${descriptor.citation} (${descriptor.license})`,
        data_scope: "historical",
      });
      measurements.push({
        measurement_id: source_id,
        source_id,
        analyte: "arsenic",
        value: +val,
        original_unit: "ppb",
        normalized_ug_l: +val,
        collection_date: "",
        method: "lab",
        verification_status: "pending_review",
        dataset_id: "hydroshare-arai-2021-dataset-2",
        provenance: descriptor.citation,
        data_scope: "historical",
      });
      metaById.set(source_id, {
        place: villages[source_id] || "Unrecorded",
      });
    }
  } else if (id === "bd-hs-paired") {
    const mod = await import("./hs_paired_points.json");
    const rows = mod.default as [number, string, number, number, number, number][];
    for (const [index, sample, lat, lon, kit, lab] of rows) {
      const source_id = `BD-PAIR-R${index}`;
      sources.push({
        source_id,
        external_id: sample,
        namespace: "hydroshare-araihazar-paired",
        country: "Bangladesh",
        latitude: lat,
        longitude: lon,
        location_precision: "reported survey coordinates",
        source_type: "drinking_well",
        ownership: "unknown",
        sharing_status: "unknown",
        operational_status: "unknown",
        preferred_language: "bn",
        provenance: descriptor.citation,
        data_scope: "historical",
      });
      measurements.push({
        measurement_id: `${source_id}-lab`,
        source_id,
        analyte: "arsenic",
        value: lab,
        original_unit: "ppb",
        normalized_ug_l: lab,
        collection_date: "",
        method: "lab",
        verification_status: "pending_review",
        dataset_id: "hydroshare-arai-2021-dataset-1",
        provenance: descriptor.citation,
        data_scope: "historical",
      });
      metaById.set(source_id, {
        place: "Araihazar",
        sampleName: sample,
        secondary: `Paired field-kit category ${kit}`,
      });
    }
  } else if (id === "bd-araihazar-kit") {
    const mod = await import("./bd_araihazar_kit.json");
    const rows = mod.default as [number, number, number, number, string, string, number | null][];
    for (const [index, lat, lon, category, union, village, depthM] of rows) {
      const source_id = `BD-KIT-R${index}`;
      const indeterminate = category === 0 || category === 999;
      sources.push({
        source_id,
        external_id: String(index),
        namespace: "hydroshare-araihazar-kit",
        country: "Bangladesh",
        latitude: lat,
        longitude: lon,
        location_precision: "reported GPS coordinates (historical survey)",
        source_type: "drinking_well",
        ownership: "unknown",
        sharing_status: "unknown",
        operational_status: "unknown",
        preferred_language: "bn",
        provenance: descriptor.citation,
        data_scope: "historical",
      });
      measurements.push({
        measurement_id: `${source_id}-kit`,
        source_id,
        analyte: "arsenic",
        value: category,
        original_unit: "µg/L (reported field-kit category)",
        normalized_ug_l: indeterminate ? Number.NaN : category,
        censored: indeterminate,
        qualifier: indeterminate ? `Kit category ${category}` : undefined,
        collection_date: "",
        method: "field_kit",
        verification_status: "pending_review",
        dataset_id: "hydroshare-araihazar-kit",
        provenance: descriptor.citation,
        data_scope: "historical",
      });
      metaById.set(source_id, {
        place: union || "Unrecorded",
        depth: depthM == null ? undefined : `${depthM} m`,
        secondary: [village, `Reported kit category ${category}`].filter(Boolean).join(" · "),
      });
    }
  } else if (id === "pk-punjab-2724") {
    const mod = await import("./pk_2724.json");
    const rows = mod.default as [
      number,
      string,
      number,
      number,
      number,
      number | null,
      number | null,
      number | null,
      number | null,
    ][];
    for (const [rowIdx, sampleName, lat, lon, asVal, depthFt, ec, ph, fluoride] of rows) {
      const source_id = `PK-R${String(rowIdx).padStart(5, "0")}`;
      sources.push({
        source_id,
        external_id: sampleName,
        namespace: "earthchem-2724",
        country: "Pakistan",
        latitude: +lat,
        longitude: +lon,
        location_precision: "reported GPS coordinates (historical survey)",
        source_type: "drinking_well",
        ownership: "unknown",
        sharing_status: "unknown",
        operational_status: "unknown",
        preferred_language: "ur",
        provenance: `${descriptor.citation} (${descriptor.license})`,
        data_scope: "historical",
      });
      measurements.push({
        measurement_id: `${source_id}-kit`,
        source_id,
        analyte: "arsenic",
        value: +asVal,
        original_unit: "ug/L (ITS Econo Quick kit bin)",
        normalized_ug_l: +asVal,
        collection_date: "",
        method: "field_kit",
        verification_status: "pending_review",
        dataset_id: "earthchem-2724-pakistan-punjab",
        provenance: `${descriptor.instrument} · ${descriptor.citation}`,
        data_scope: "historical",
      });
      const parts: string[] = [];
      if (depthFt != null) parts.push(`Depth ${depthFt} ft`);
      if (ec != null) parts.push(`EC ${ec} µS/cm`);
      if (ph != null) parts.push(`pH ${ph}`);
      if (fluoride != null) parts.push(`F ${fluoride} mg/L`);
      metaById.set(source_id, {
        place: "Punjab, Pakistan",
        sampleName,
        depth: depthFt != null ? `${depthFt} ft` : undefined,
        secondary: parts.join(" · "),
      });
    }
  } else if (id === "bd-bgs-mandari") {
    const mod = await import("./bgs_mandari.json");
    const rows = mod.default as [
      string,
      number,
      number,
      number | null,
      number,
      number | null,
      number | null,
      string,
      string,
      string,
    ][];
    for (const [
      sid,
      lat,
      lon,
      valOrDl,
      isCens,
      asArs,
      depthM,
      wtype,
      dateIso,
      qualifier,
    ] of rows) {
      const source_id = `MND-${sid}`;
      const censored = isCens === 1;
      const numericVal = valOrDl ?? Number.NaN;
      sources.push({
        source_id,
        external_id: sid,
        namespace: "bgs-mandari-1999",
        country: "Bangladesh",
        latitude: +lat,
        longitude: +lon,
        location_precision: "reported GPS coordinates (historical survey)",
        source_type: "drinking_well",
        ownership: "unknown",
        sharing_status: "unknown",
        operational_status: "unknown",
        preferred_language: "bn",
        provenance: descriptor.citation,
        data_scope: "historical",
      });
      measurements.push({
        measurement_id: `${source_id}-lab`,
        source_id,
        analyte: "arsenic",
        value: numericVal,
        original_unit: "ug/L",
        normalized_ug_l: censored ? Number.NaN : numericVal,
        collection_date: dateIso,
        method: "lab",
        verification_status: "pending_review",
        dataset_id: "bgs-dphe-mandari-2001",
        provenance: descriptor.citation,
        data_scope: "historical",
        qualifier: qualifier || (censored ? "<" : "="),
        censored,
        detection_limit_ug_l: censored ? valOrDl : null,
      });
      const parts: string[] = [];
      if (asArs != null) parts.push(`Arsenator ${asArs} µg/L`);
      if (depthM != null) parts.push(`Depth ${depthM} m`);
      metaById.set(source_id, {
        place: "Mandari, Lakshmipur",
        censored,
        depth: depthM != null ? `${depthM} m` : undefined,
        wellType: wtype,
        collectionDate: dateIso,
        secondary: parts.join(" · "),
      });
    }
  } else if (id === "bd-bgs-national" || id === "bd-bgs-special" || id === "bd-bgs-bwdb") {
    const bgs = {
      "bd-bgs-national": {
        load: () => import("./bgs_national.json"),
        prefix: "BGS",
        namespace: "bgs-national-1999",
        precision: "national reconnaissance borehole GPS",
        dataset: bgsNatMeta.dataset_id,
      },
      "bd-bgs-special": {
        load: () => import("./bgs_special.json"),
        prefix: "BGS-SP",
        namespace: "bgs-special-areas",
        precision: "reported special-study coordinates",
        dataset: bgsSpecialMeta.dataset_id,
      },
      "bd-bgs-bwdb": {
        load: () => import("./bgs_bwdb.json"),
        prefix: "BGS-BWDB",
        namespace: "bgs-bwdb-network",
        precision: "reported monitoring station coordinates",
        dataset: bgsBwdbMeta.dataset_id,
      },
    }[id];
    const mod = await bgs.load();
    const rows = mod.default as [
      string,
      number,
      number,
      number | null,
      number,
      string,
      string,
      number | null,
      string,
      number | null,
      number | null,
      string,
    ][];
    for (const [
      sid,
      lat,
      lon,
      valOrDl,
      isCens,
      district,
      wtype,
      depthM,
      dateIso,
      fe,
      mn,
      qualifier,
    ] of rows) {
      const source_id = `${bgs.prefix}-${sid}`;
      const censored = isCens === 1;
      const numericVal = valOrDl ?? Number.NaN;
      sources.push({
        source_id,
        external_id: sid,
        namespace: bgs.namespace,
        country: "Bangladesh",
        latitude: +lat,
        longitude: +lon,
        location_precision: bgs.precision,
        source_type: "monitoring_well",
        ownership: "unknown",
        sharing_status: "unknown",
        operational_status: "unknown",
        preferred_language: "bn",
        provenance: descriptor.citation,
        data_scope: "historical",
      });
      measurements.push({
        measurement_id: `${source_id}-lab`,
        source_id,
        analyte: "arsenic",
        value: numericVal,
        original_unit: "ug/L",
        normalized_ug_l: censored ? Number.NaN : numericVal,
        collection_date: dateIso,
        method: "lab",
        verification_status: "pending_review",
        dataset_id: bgs.dataset,
        provenance: descriptor.citation,
        data_scope: "historical",
        qualifier: qualifier || (censored ? "<" : "="),
        censored,
        detection_limit_ug_l: censored ? valOrDl : null,
      });
      const parts: string[] = [];
      if (depthM != null) parts.push(`Depth ${depthM} m`);
      if (fe != null) parts.push(`Fe ${fe} mg/L`);
      if (mn != null) parts.push(`Mn ${mn} mg/L`);
      metaById.set(source_id, {
        place: district,
        censored,
        depth: depthM != null ? `${depthM} m` : undefined,
        wellType: wtype,
        collectionDate: dateIso,
        secondary: parts.join(" · "),
      });
    }
  } else if (id === "us-ca-gama") {
    const mod = await import("./ca_gama.json");
    const rows = mod.default as [
      string,
      number,
      number,
      number | null,
      number,
      string,
      string,
      string,
      number,
      number | null,
      number,
      string,
      string,
      number | null,
    ][];
    for (const [
      wid,
      lat,
      lon,
      valOrDl,
      isCens,
      county,
      category,
      latestDate,
      sampleDates,
      firstValOrDl,
      crossed10,
      qualifier,
      origUnit,
      origValOrDl,
    ] of rows) {
      const source_id = `CA-${wid}`;
      const isDrinkingSupply =
        category === "Municipal" ||
        category === "Domestic" ||
        category === "Water Supply, Other";
      const censored = isCens === 1;
      const numericNorm = valOrDl ?? Number.NaN;
      const numericOrig = (origValOrDl ?? valOrDl) ?? Number.NaN;
      sources.push({
        source_id,
        external_id: wid,
        namespace: "ca-gama",
        country: "United States",
        latitude: +lat,
        longitude: +lon,
        location_precision: "statewide SWRCB GAMA well coordinates",
        source_type: isDrinkingSupply ? "drinking_well" : "monitoring_well",
        ownership: category === "Municipal" ? "public" : "unknown",
        sharing_status: "unknown",
        operational_status: "unknown",
        preferred_language: "en",
        provenance: descriptor.citation,
        data_scope: "historical",
      });
      measurements.push({
        measurement_id: `${source_id}-${latestDate}`,
        source_id,
        analyte: "arsenic",
        value: numericOrig,
        original_unit: origUnit || "UG/L",
        normalized_ug_l: censored ? Number.NaN : numericNorm,
        collection_date: latestDate,
        method: "lab",
        verification_status: "pending_review",
        dataset_id: "ca-gama-ddw-groundwater-as",
        provenance: descriptor.citation,
        data_scope: "historical",
        qualifier: qualifier || (censored ? "<" : "="),
        censored,
        detection_limit_ug_l: censored ? valOrDl : null,
      });
      const latestDisplay = censored
        ? valOrDl != null
          ? `<${valOrDl} µg/L`
          : `${qualifier || "ND"} (no DL)`
        : `${valOrDl} µg/L`;
      metaById.set(source_id, {
        place: county,
        censored,
        wellType: `${category} (untreated raw well)`,
        collectionDate: latestDate,
        sampleDatesCount: sampleDates,
        firstValue: firstValOrDl ?? undefined,
        crossed10: crossed10 === 1,
        secondary: `${category} · ${sampleDates} sample date(s) · Latest ${latestDisplay} (${qualifier || "="})${crossed10 ? " · Crossed 10 µg/L MCL" : ""}`,
      });
    }
  } else if (id === "us-usgs-wqp") {
    const mod = await import("./usgs_wqp.json");
    const rows = mod.default as [
      string,
      number,
      number,
      number | null,
      number,
      string,
      string,
      number,
      number | null,
      number,
      string,
      string,
      string,
      number | null,
    ][];
    for (const [
      wid,
      lat,
      lon,
      valOrDl,
      isCens,
      countyState,
      latestDate,
      sampleDates,
      firstValOrDl,
      crossed10,
      statusNote,
      qualifier,
      origUnit,
      origValOrDl,
    ] of rows) {
      const source_id = wid;
      const censored = isCens === 1;
      const numericNorm = valOrDl ?? Number.NaN;
      const numericOrig = (origValOrDl ?? valOrDl) ?? Number.NaN;
      sources.push({
        source_id,
        external_id: wid,
        namespace: "usgs-wqx3",
        country: "United States",
        latitude: +lat,
        longitude: +lon,
        location_precision: "USGS NWIS standardized NAD83 coordinates",
        source_type: "monitoring_well",
        ownership: "unknown",
        sharing_status: "unknown",
        operational_status: "unknown",
        preferred_language: "en",
        provenance: descriptor.citation,
        data_scope: "historical",
      });
      measurements.push({
        measurement_id: `${source_id}-${latestDate}`,
        source_id,
        analyte: "arsenic",
        value: numericOrig,
        original_unit: origUnit || "ug/L",
        normalized_ug_l: censored ? Number.NaN : numericNorm,
        collection_date: latestDate,
        method: "lab",
        verification_status: "pending_review",
        dataset_id: "usgs-wqp-wqx3-us-2018-2025",
        provenance: descriptor.citation,
        data_scope: "historical",
        qualifier: qualifier || (censored ? "<" : "="),
        censored,
        detection_limit_ug_l: censored ? valOrDl : null,
      });
      const latestDisplay = censored
        ? valOrDl != null
          ? `<${valOrDl} µg/L`
          : "ND (no DL)"
        : `${valOrDl} µg/L`;
      metaById.set(source_id, {
        place: countyState,
        censored,
        wellType: "USGS NWIS monitoring well",
        collectionDate: latestDate,
        sampleDatesCount: sampleDates,
        firstValue: firstValOrDl ?? undefined,
        crossed10: crossed10 === 1,
        statusNote,
        secondary: `WQX 3.0 (${statusNote}) · ${sampleDates} sample date(s) · Latest ${latestDisplay}${crossed10 ? " · Crossed 10 µg/L" : ""}`,
      });
    }
  } else if (id === "global-eawag-2020") {
    const mod = await import("./eawag_global.json");
    const rows = mod.default as [number, number, number, number, number][];
    const regionNames = eawagMeta.region_names;
    for (const [pixelIdx, lat, lon, asPpb, regIdx] of rows) {
      const source_id = `EAWAG-PX${String(pixelIdx).padStart(5, "0")}`;
      const regionName = regionNames[regIdx] || "Other / Global";
      sources.push({
        source_id,
        external_id: String(pixelIdx),
        namespace: "eawag-2020-1km",
        country: "Global",
        latitude: +lat,
        longitude: +lon,
        location_precision: "1 km² grid-cell centroid (aggregated synthesis)",
        source_type: "monitoring_well",
        ownership: "unknown",
        sharing_status: "unknown",
        operational_status: "unknown",
        preferred_language: "en",
        provenance: descriptor.citation,
        data_scope: "historical",
      });
      measurements.push({
        measurement_id: source_id,
        source_id,
        analyte: "arsenic",
        value: +asPpb,
        original_unit: "ppb (1 km² pixel mean)",
        normalized_ug_l: +asPpb,
        collection_date: "",
        method: "institutional",
        verification_status: "pending_review",
        dataset_id: "eawag-global-arsenic-2020",
        provenance: descriptor.citation,
        data_scope: "historical",
      });
      metaById.set(source_id, {
        place: regionName,
        wellType: "1 km² pixel average (NOT an individual well)",
        secondary: "Aggregated 1 km² multi-study pixel mean (Podgorski & Berg 2020)",
      });
    }
  } else if (id === "kh-wellmap-2010") {
    const mod = await import("./kh_wellmap.json");
    const rows = mod.default as [
      number | string,
      number,
      number,
      number,
      string,
      number,
      number,
      string,
    ][];
    for (const [wdbId, lat, lon, asVal, province, isPhum, isRdi, dt] of rows) {
      const source_id = `KH-${wdbId}`;
      sources.push({
        source_id,
        external_id: String(wdbId),
        namespace: "kh-wellmap-2010",
        country: "Cambodia",
        latitude: +lat,
        longitude: +lon,
        location_precision: isPhum ? "village_centroid" : "database_utm48n",
        source_type: "drinking_well",
        ownership: "unknown",
        sharing_status: "unknown",
        operational_status: "unknown",
        preferred_language: "km",
        provenance: descriptor.citation,
        data_scope: "historical",
      });
      measurements.push({
        measurement_id: `${source_id}-as`,
        source_id,
        analyte: "arsenic",
        value: +asVal,
        original_unit: "ug/L",
        normalized_ug_l: +asVal,
        collection_date: dt || "",
        method: isRdi ? "institutional" : "field_kit",
        verification_status: "pending_review",
        dataset_id: "kh-wellmap-2010",
        provenance: descriptor.citation,
        data_scope: "historical",
      });
      metaById.set(source_id, {
        place: province,
        collectionDate: dt || undefined,
        wellType: isPhum
          ? "Village centroid (PHUM COORD — approximate)"
          : isRdi
            ? "RDI DWQI well record"
            : "UNICEF / WellMap record",
        secondary: `${province} · ${isRdi ? "RDI DWQI" : "UNICEF/WellMap"} · ${isPhum ? "Village centroid" : "Database GPS"}`,
      });
    }
  } else if (id === "vn-rrd-2011") {
    const mod = await import("./vn_rrd.json");
    const rows = mod.default as [
      string,
      number,
      number,
      number,
      number,
      string,
      string,
      string,
      number | null,
      number | null,
      number | null,
      number | null,
      string,
    ][];
    for (const [
      pid,
      lat,
      lon,
      valOrDl,
      isCens,
      province,
      district,
      dt,
      depthM,
      fe,
      mn,
      ph,
      qual,
    ] of rows) {
      const source_id = `VN-${pid}`;
      const censored = isCens === 1;
      sources.push({
        source_id,
        external_id: pid,
        namespace: "vn-rrd-2011",
        country: "Vietnam",
        latitude: +lat,
        longitude: +lon,
        location_precision: "reported GPS coordinates (historical survey)",
        source_type: "drinking_well",
        ownership: "unknown",
        sharing_status: "unknown",
        operational_status: "unknown",
        preferred_language: "vi",
        provenance: descriptor.citation,
        data_scope: "historical",
      });
      measurements.push({
        measurement_id: `${source_id}-lab`,
        source_id,
        analyte: "arsenic",
        value: +valOrDl,
        original_unit: "ug/L",
        normalized_ug_l: censored ? Number.NaN : +valOrDl,
        collection_date: dt || "",
        method: "lab",
        verification_status: "pending_review",
        dataset_id: "vn-rrd-winkel-2011",
        provenance: descriptor.citation,
        data_scope: "historical",
        qualifier: qual || (censored ? "<" : "="),
        censored,
        detection_limit_ug_l: censored ? +valOrDl : null,
      });
      const parts = [district ? `${district}, ${province}` : province];
      if (depthM != null) parts.push(`Depth ${depthM} m`);
      if (fe != null) parts.push(`Fe ${fe} mg/L`);
      if (mn != null) parts.push(`Mn ${mn} mg/L`);
      if (ph != null) parts.push(`pH ${ph}`);
      metaById.set(source_id, {
        place: province,
        censored,
        depth: depthM != null ? `${depthM} m` : undefined,
        collectionDate: dt || undefined,
        secondary: parts.join(" · "),
      });
    }
  } else if (id === "mx-comarca-lagunera") {
    const mod = await import("./mx_lagunera.json");
    const rows = mod.default as [
      string,
      number,
      number,
      number,
      number,
      string,
      string,
      number | null,
      number | null,
      number | null,
    ][];
    for (const [
      wid,
      lat,
      lon,
      asUg,
      fMg,
      waterUse,
      priority,
      alphaNorm,
      asRank,
      asfRank,
    ] of rows) {
      const source_id = `MX-${wid}`;
      sources.push({
        source_id,
        external_id: wid,
        namespace: "mx-comarca-lagunera",
        country: "Mexico",
        latitude: +lat,
        longitude: +lon,
        location_precision: "UTM WGS84 Zone 13N converted to WGS84",
        source_type:
          waterUse === "Public supply" ? "drinking_well" : "monitoring_well",
        ownership: waterUse === "Public supply" ? "public" : "unknown",
        sharing_status: "unknown",
        operational_status: "unknown",
        preferred_language: "es",
        provenance: descriptor.citation,
        data_scope: "historical",
      });
      measurements.push({
        measurement_id: `${source_id}-lab`,
        source_id,
        analyte: "arsenic",
        value: +asUg,
        original_unit: "ug/L",
        normalized_ug_l: +asUg,
        collection_date: "",
        method: "lab",
        verification_status: "pending_review",
        dataset_id: "mx-comarca-lagunera-23424291",
        provenance: descriptor.citation,
        data_scope: "historical",
      });
      metaById.set(source_id, {
        place: waterUse,
        wellType: `${waterUse} well`,
        secondary: `F ${fMg} mg/L · Priority ${priority}${alphaNorm != null ? ` (α=${alphaNorm})` : ""}${asRank != null ? ` · As_Opt #${asRank}` : ""}${asfRank != null ? ` / AsF_Opt #${asfRank}` : ""}`,
      });
    }
  } else if (id === "global-gemstat-gw") {
    const mod = await import("./gemstat_gw.json");
    const rows = mod.default as [
      string,
      number,
      number,
      number | null,
      number,
      string,
      string,
      number,
      number,
      string,
      string,
      string,
      number | null,
    ][];
    for (const [
      sid,
      lat,
      lon,
      valOrDl,
      isCens,
      country,
      latestDate,
      datesN,
      crossed10,
      param,
      qualifier,
      origUnit,
      origVal,
    ] of rows) {
      const source_id = `GEMS-${sid}`;
      const censored = isCens === 1;
      const numericNorm = valOrDl ?? Number.NaN;
      const numericOrig = (origVal ?? valOrDl) ?? Number.NaN;
      sources.push({
        source_id,
        external_id: sid,
        namespace: "unep-gemstat-v3",
        country,
        latitude: +lat,
        longitude: +lon,
        location_precision: "GEMStat national groundwater station coordinates",
        source_type: "monitoring_well",
        ownership: "unknown",
        sharing_status: "unknown",
        operational_status: "unknown",
        preferred_language: "en",
        provenance: descriptor.citation,
        data_scope: "historical",
      });
      measurements.push({
        measurement_id: `${source_id}-${latestDate}`,
        source_id,
        analyte: "arsenic",
        value: numericOrig,
        original_unit: origUnit || "mg/l",
        normalized_ug_l: censored ? Number.NaN : numericNorm,
        collection_date: latestDate,
        method: "lab",
        verification_status: "pending_review",
        dataset_id: "unep-gemstat-gfqa-v3-gw",
        provenance: descriptor.citation,
        data_scope: "historical",
        qualifier: qualifier || (censored ? "<" : "="),
        censored,
        detection_limit_ug_l: censored ? valOrDl : null,
      });
      metaById.set(source_id, {
        place: country,
        censored,
        wellType: `Groundwater station (${param})`,
        collectionDate: latestDate,
        sampleDatesCount: datesN,
        crossed10: crossed10 === 1,
        secondary: `${country} · ${param} · ${datesN} sample date(s)${crossed10 ? " · Crossed 10 µg/L" : ""}`,
      });
    }
  }

  const loaded: LoadedDataset = {
    descriptor,
    batch: { sources, measurements },
    metaById,
    loadMs: performance.now() - started,
  };
  cache.set(id, loaded);
  return loaded;
}

export {
  hsPaired,
  pkMeta,
  bgsNatMeta,
  bgsMandariMeta,
  bdMeta,
  usgsMeta,
  caGamaMeta,
  eawagMeta,
  gemstatMeta,
  khMeta,
  vnMeta,
  mxMeta,
};
