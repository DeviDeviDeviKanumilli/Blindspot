import type {
  DatasetDescriptor,
  LoadedDataset,
  MapDatasetId,
  WellMeta,
} from "./registry.ts";
import {
  classifyAtThreshold,
  hasCoordinates,
  isDemoSource,
  isHistoricalSource,
  latest,
  type ThresholdClassification,
} from "../engine/spatial.ts";
import type { Batch, Measurement, Settings, WaterSource } from "../types/aquifer.ts";

export type AtlasEvidenceType =
  | "lab"
  | "field_kit"
  | "monitoring"
  | "pixel_synthesis"
  | "local";

export type AtlasRegionGroup =
  | "global_synthesis"
  | "south_asia"
  | "southeast_asia"
  | "north_america"
  | "europe_multi";

export interface AtlasDatasetEntry {
  /** Canonical dataset ID in MAP_DATASETS. Never includes gems-* duplicate subsets. */
  id: MapDatasetId;
  descriptor: DatasetDescriptor;
  evidenceType: Exclude<AtlasEvidenceType, "local">;
  regionGroup: AtlasRegionGroup;
  /** Progressive loading tier: 1 = immediate core wave, 2 = secondary large wave, 3 = global synthesis. */
  loadWave: 1 | 2 | 3;
  /** True for the 18 French ADES regional partitions. */
  isAdesPartition?: boolean;
  /** True for the canonical parent archive of gems-* country subsets. */
  isGemstatParent?: boolean;
  /** Approximate geographic center [lat, lng, zoom] for quick fly-to from the layer browser. */
  focus: [number, number, number];
}

export interface AtlasObservation {
  /** Composite atlas identity: `${canonicalDatasetId}::${sourceId}` */
  atlasId: string;
  canonicalDatasetId: MapDatasetId | "local";
  /** Target dataset ID when opening the individual survey view (e.g., gems-italy or fr-occitanie). */
  surveyDatasetId: MapDatasetId | "local";
  sourceId: string;
  externalId?: string;
  evidenceType: AtlasEvidenceType;
  isPairedCalibration: boolean;
  isAggregatePixel: boolean;
  lat: number;
  lng: number;
  country: string;
  place: string;
  /** Normalized concentration in µg/L (NaN for censored non-detects). */
  normalizedUgL: number;
  /** Original reported numeric value before unit normalization (if finite). */
  originalValue: number;
  originalUnit: string;
  qualifier?: string;
  censored: boolean;
  detectionLimitUgL: number | null;
  classification: ThresholdClassification;
  displayValue: string;
  originalReadingDisplay?: string;
  collectionDate: string;
  method: Measurement["method"];
  methodLabel: string;
  datasetShortName: string;
  datasetName: string;
  citation: string;
  provenanceUrl: string;
  license: string;
  locationPrecision: string;
  wellType?: string;
  sampleName?: string;
  secondary?: string;
  sampleDatesCount?: number;
  supportsPlanner: boolean;
  /** GEMStat country label for parent-archive country filtering. */
  gemstatCountry?: string;
}

export interface AtlasCameraState {
  lat: number;
  lng: number;
  zoom: number;
}

export interface AtlasPersistedState {
  camera: AtlasCameraState;
  enabledDatasets: Set<MapDatasetId>;
  enabledGemstatCountries: Set<string>;
  enabledEvidenceTypes: Set<AtlasEvidenceType>;
  includeLocal: boolean;
  selectedAtlasId: string | null;
  baseStyle: "Terrain" | "Streets" | "Offline";
}

export const REGION_GROUP_LABELS: Record<AtlasRegionGroup, string> = {
  global_synthesis: "Global pixel synthesis",
  south_asia: "South Asia",
  southeast_asia: "Southeast Asia",
  north_america: "North America",
  europe_multi: "Europe & multi-country",
};

export const EVIDENCE_TYPE_LABELS: Record<AtlasEvidenceType, string> = {
  lab: "Lab survey",
  field_kit: "Field kit",
  monitoring: "Monitoring",
  pixel_synthesis: "1 km² grid",
  local: "Local import",
};

const DATASET_FOCUS: Partial<Record<MapDatasetId, [number, number, number]>> = {
  "bd-araihazar": [23.79, 90.64, 12],
  "bd-araihazar-kit": [23.81, 90.65, 11],
  "bd-hs-paired": [23.79, 90.64, 12],
  "bd-bgs-mandari": [22.94, 90.9, 13],
  "bd-bgs-national": [23.75, 90.35, 7],
  "bd-bgs-special": [23.65, 89.8, 7],
  "bd-bgs-bwdb": [23.8, 90.3, 7],
  "pk-punjab-2724": [31.55, 74.15, 8],
  "kh-wellmap-2010": [12.35, 105.0, 7],
  "vn-rrd-2011": [20.85, 105.95, 8],
  "us-ca-gama": [36.8, -119.8, 6],
  "us-usgs-wqp": [39.2, -98.5, 4],
  "mx-comarca-lagunera": [25.62, -103.42, 9],
  "global-gemstat-gw": [38.0, -25.0, 3],
  "global-eawag-2020": [20.0, 15.0, 2],
};

export function evidenceTypeForDescriptor(
  descriptor: DatasetDescriptor,
): Exclude<AtlasEvidenceType, "local"> {
  if (
    descriptor.category === "global_pixel_synthesis" ||
    descriptor.method === "pixel_synthesis"
  ) {
    return "pixel_synthesis";
  }
  if (
    descriptor.category === "historical_field_kit" ||
    descriptor.method === "field_kit"
  ) {
    return "field_kit";
  }
  if (
    descriptor.category === "regional_monitoring" ||
    descriptor.category === "public_supply_monitoring"
  ) {
    return "monitoring";
  }
  return "lab";
}

export function regionGroupForDescriptor(
  descriptor: DatasetDescriptor,
): AtlasRegionGroup {
  if (descriptor.id === "global-eawag-2020") return "global_synthesis";
  if (descriptor.country === "Bangladesh" || descriptor.country === "Pakistan") {
    return "south_asia";
  }
  if (descriptor.country === "Cambodia" || descriptor.country === "Vietnam") {
    return "southeast_asia";
  }
  if (descriptor.country === "United States" || descriptor.country === "Mexico") {
    return "north_america";
  }
  return "europe_multi";
}

export function loadWaveForId(id: MapDatasetId): 1 | 2 | 3 {
  if (id === "global-eawag-2020") return 3;
  if (
    id === "us-ca-gama" ||
    id === "pk-punjab-2724" ||
    id === "kh-wellmap-2010" ||
    id === "bd-araihazar-kit"
  ) {
    return 2;
  }
  return 1;
}

/**
 * Reconciles MAP_DATASETS into canonical atlas entries:
 * - Excludes `gems-*` country subsets because `global-gemstat-gw` is their canonical parent archive.
 * - Preserves all `fr-*` ADES regional partitions as disjoint geographic identities.
 */
export function buildCanonicalAtlasCatalog(
  mapDatasets: readonly (DatasetDescriptor & { id: MapDatasetId })[],
  adesMetaById: ReadonlyMap<
    string,
    { id: MapDatasetId; name: string; count: number; lat: number; lon: number }
  >,
): AtlasDatasetEntry[] {
  return mapDatasets
    .filter((d) => !d.id.startsWith("gems-"))
    .map((descriptor) => {
      const ades = adesMetaById.get(descriptor.id);
      const focus: [number, number, number] = ades
        ? [ades.lat, ades.lon, ades.count < 100 ? 9 : 8]
        : (DATASET_FOCUS[descriptor.id] ?? [20, 10, 3]);
      return {
        id: descriptor.id,
        descriptor,
        evidenceType: evidenceTypeForDescriptor(descriptor),
        regionGroup: regionGroupForDescriptor(descriptor),
        loadWave: loadWaveForId(descriptor.id),
        isAdesPartition: descriptor.id.startsWith("fr-"),
        isGemstatParent: descriptor.id === "global-gemstat-gw",
        focus,
      };
    });
}

export function makeCompositeAtlasId(
  canonicalDatasetId: MapDatasetId | "local",
  sourceId: string,
): string {
  return `${canonicalDatasetId}::${sourceId}`;
}

export function isAtlasHash(hash: string): boolean {
  return hash === "#map/atlas" || hash.startsWith("#map/atlas/");
}

export function formatReadingDisplay(
  reading: Pick<
    Measurement,
    "normalized_ug_l" | "censored" | "detection_limit_ug_l" | "qualifier"
  >,
  classification: ThresholdClassification,
): string {
  const dl = reading.detection_limit_ug_l;
  if (reading.censored) {
    if (dl != null && dl > 0) {
      return classification === "indeterminate"
        ? `< ${dl} µg/L (indeterminate)`
        : `< ${dl} µg/L`;
    }
    return `${reading.qualifier || "ND"} (no DL · indeterminate)`;
  }
  if (!Number.isFinite(reading.normalized_ug_l)) {
    return "Indeterminate";
  }
  const rounded =
    Math.abs(reading.normalized_ug_l) >= 100
      ? Math.round(reading.normalized_ug_l * 10) / 10
      : Math.round(reading.normalized_ug_l * 100) / 100;
  return `${rounded} µg/L`;
}

function formatOriginalReading(reading: Measurement): string | undefined {
  if (!reading.original_unit || !Number.isFinite(reading.value)) return undefined;
  if (/^[µμu]g\/l$/i.test(reading.original_unit.trim())) return undefined;
  const qual = reading.censored ? `${reading.qualifier || "<"} ` : "";
  return `${qual}${reading.value} ${reading.original_unit}`;
}

function methodLabelFor(
  descriptor: DatasetDescriptor | undefined,
  reading: Measurement,
  evidenceType: AtlasEvidenceType,
): string {
  if (evidenceType === "pixel_synthesis") return "1 km² pixel-averaged synthesis";
  if (descriptor?.category === "paired_calibration") {
    return "Paired laboratory & field-kit validation";
  }
  if (evidenceType === "field_kit" || reading.method === "field_kit") {
    return "Field-kit screening";
  }
  if (evidenceType === "monitoring") {
    return reading.method === "lab"
      ? "Monitoring station (lab assay)"
      : "Monitoring station";
  }
  if (reading.method === "lab") return "Laboratory assay";
  if (reading.method === "institutional") return "Institutional record";
  if (reading.method === "user_entry") return "Local user entry";
  return descriptor?.instrument || reading.method;
}

/**
 * Projects a LoadedDataset into read-only AtlasObservations using Aquifer's
 * existing `latest()` evidence selection and `classifyAtThreshold()` rules.
 */
export function buildDatasetObservations(
  loaded: LoadedDataset,
  threshold: Settings["threshold"],
  knownDatasetIds?: ReadonlySet<string>,
): AtlasObservation[] {
  const canonicalId = loaded.descriptor.id;
  if (canonicalId.startsWith("gems-")) {
    throw new Error(
      `GEMStat country subset '${canonicalId}' must be filtered through canonical parent 'global-gemstat-gw'`,
    );
  }
  const evidenceType = evidenceTypeForDescriptor(loaded.descriptor);
  const isPairedCalibration = loaded.descriptor.category === "paired_calibration";
  const isAggregatePixel = evidenceType === "pixel_synthesis";
  const supportsPlanner = loaded.descriptor.supportedModes.includes(
    "spatial_optimization",
  );

  const effectiveBySource = latest(loaded.batch.measurements, threshold);
  const observations: AtlasObservation[] = [];

  for (const source of loaded.batch.sources) {
    if (!hasCoordinates(source)) continue;
    const reading = effectiveBySource.get(source.source_id);
    if (!reading) continue;

    const meta: WellMeta | undefined = loaded.metaById.get(source.source_id);
    const classification = classifyAtThreshold(reading, threshold);
    const displayValue = formatReadingDisplay(reading, classification);

    let surveyDatasetId: MapDatasetId = canonicalId;
    let gemstatCountry: string | undefined;
    if (canonicalId === "global-gemstat-gw" && source.country) {
      gemstatCountry = source.country;
      const candidate = `gems-${source.country.toLowerCase()}` as MapDatasetId;
      if (!knownDatasetIds || knownDatasetIds.has(candidate)) {
        surveyDatasetId = candidate;
      }
    }

    observations.push({
      atlasId: makeCompositeAtlasId(canonicalId, source.source_id),
      canonicalDatasetId: canonicalId,
      surveyDatasetId,
      sourceId: source.source_id,
      externalId: source.external_id,
      evidenceType,
      isPairedCalibration,
      isAggregatePixel,
      lat: source.latitude,
      lng: source.longitude,
      country: source.country,
      place: meta?.place || source.country || loaded.descriptor.region,
      normalizedUgL: reading.censored ? Number.NaN : reading.normalized_ug_l,
      originalValue: reading.value,
      originalUnit: reading.original_unit,
      qualifier: reading.qualifier,
      censored: reading.censored === true,
      detectionLimitUgL: reading.detection_limit_ug_l ?? null,
      classification,
      displayValue,
      originalReadingDisplay: formatOriginalReading(reading),
      collectionDate: meta?.collectionDate || reading.collection_date || "",
      method: reading.method,
      methodLabel: methodLabelFor(loaded.descriptor, reading, evidenceType),
      datasetShortName: loaded.descriptor.shortName,
      datasetName: loaded.descriptor.name,
      citation: loaded.descriptor.citation,
      provenanceUrl: loaded.descriptor.provenanceUrl,
      license: loaded.descriptor.license,
      locationPrecision: source.location_precision,
      wellType: meta?.wellType,
      sampleName: meta?.sampleName,
      secondary: meta?.secondary,
      sampleDatesCount: meta?.sampleDatesCount,
      supportsPlanner,
      gemstatCountry,
    });
  }

  return observations;
}

/**
 * Projects opt-in local browser workspace records into AtlasObservations.
 * Strictly excludes fictional DEMO- records and historical records.
 */
export function buildLocalAtlasObservations(
  workspaceBatch: Pick<Batch, "sources" | "measurements">,
  threshold: Settings["threshold"],
): AtlasObservation[] {
  const realSources: WaterSource[] = workspaceBatch.sources.filter(
    (s) => !isDemoSource(s) && !isHistoricalSource(s) && hasCoordinates(s),
  );
  if (!realSources.length) return [];

  const realIds = new Set(realSources.map((s) => s.source_id));
  const realMeasurements = workspaceBatch.measurements.filter((m) =>
    realIds.has(m.source_id),
  );
  const effectiveBySource = latest(realMeasurements, threshold);

  const observations: AtlasObservation[] = [];
  for (const source of realSources) {
    const reading = effectiveBySource.get(source.source_id);
    if (!reading) continue;
    const classification = classifyAtThreshold(reading, threshold);
    const place = source.namespace
      ? `${source.namespace}${source.country && source.country !== "unknown" ? ` · ${source.country}` : ""}`
      : source.country && source.country !== "unknown"
        ? source.country
        : "Local workspace";

    observations.push({
      atlasId: makeCompositeAtlasId("local", source.source_id),
      canonicalDatasetId: "local",
      surveyDatasetId: "local",
      sourceId: source.source_id,
      externalId: source.external_id,
      evidenceType: "local",
      isPairedCalibration: false,
      isAggregatePixel: false,
      lat: source.latitude,
      lng: source.longitude,
      country: source.country,
      place,
      normalizedUgL: reading.censored ? Number.NaN : reading.normalized_ug_l,
      originalValue: reading.value,
      originalUnit: reading.original_unit,
      qualifier: reading.qualifier,
      censored: reading.censored === true,
      detectionLimitUgL: reading.detection_limit_ug_l ?? null,
      classification,
      displayValue: formatReadingDisplay(reading, classification),
      originalReadingDisplay: formatOriginalReading(reading),
      collectionDate: reading.collection_date || "",
      method: reading.method,
      methodLabel: methodLabelFor(undefined, reading, "local"),
      datasetShortName: "Local imports",
      datasetName: "Local browser imports",
      citation: source.provenance || reading.provenance || "Local device import",
      provenanceUrl: "",
      license: "Local user data",
      locationPrecision: source.location_precision || "Reported coordinates",
      wellType: source.source_type.replaceAll("_", " "),
      secondary: `Status: ${reading.verification_status.replaceAll("_", " ")}`,
      supportsPlanner: true,
    });
  }

  return observations;
}

/**
 * Filters canonical GEMStat parent observations by enabled country set
 * without double-loading or double-counting subset datasets.
 */
export function filterGemstatObservationsByCountry(
  parentObservations: readonly AtlasObservation[],
  enabledCountries: ReadonlySet<string>,
): AtlasObservation[] {
  return parentObservations.filter(
    (o) => !o.gemstatCountry || enabledCountries.has(o.gemstatCountry),
  );
}
