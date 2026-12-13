import {
  MAP_DATASETS,
  gemstatMeta,
  getDescriptor,
  loadMapDataset,
  type DatasetDescriptor,
  type MapDatasetId,
} from "./registry.ts";
import hubeauRegions from "./hubeau_meta.json";
import type { Settings } from "../types/aquifer.ts";
import {
  buildCanonicalAtlasCatalog,
  buildDatasetObservations,
  type AtlasDatasetEntry,
  type AtlasEvidenceType,
  type AtlasObservation,
  type AtlasPersistedState,
} from "./atlasCore.ts";

export * from "./atlasCore.ts";

export const GEMSTAT_COUNTRIES: readonly {
  country: string;
  count: number;
  subsetId: MapDatasetId;
}[] = Object.entries(gemstatMeta.stations_by_country).map(([country, count]) => ({
  country,
  count,
  subsetId: `gems-${country.toLowerCase()}` as MapDatasetId,
}));

export const ADES_REGION_META: ReadonlyMap<
  string,
  { id: MapDatasetId; name: string; count: number; lat: number; lon: number }
> = new Map(
  hubeauRegions.map((r) => [
    r.id,
    {
      id: r.id as MapDatasetId,
      name: r.name,
      count: r.count,
      lat: r.lat,
      lon: r.lon,
    },
  ]),
);

const MAP_DATASET_ID_SET: ReadonlySet<string> = new Set(
  MAP_DATASETS.map((d) => d.id),
);

export const ATLAS_CANONICAL_DATASETS: readonly AtlasDatasetEntry[] =
  buildCanonicalAtlasCatalog(MAP_DATASETS, ADES_REGION_META);

export const ATLAS_DATASET_BY_ID: ReadonlyMap<MapDatasetId, AtlasDatasetEntry> =
  new Map(ATLAS_CANONICAL_DATASETS.map((entry) => [entry.id, entry]));

export const ATLAS_ADES_DATASETS = ATLAS_CANONICAL_DATASETS.filter(
  (d) => d.isAdesPartition,
);

export function createDefaultAtlasState(): AtlasPersistedState {
  return {
    camera: { lat: 22, lng: 14, zoom: 2.2 },
    enabledDatasets: new Set(ATLAS_CANONICAL_DATASETS.map((d) => d.id)),
    enabledGemstatCountries: new Set(GEMSTAT_COUNTRIES.map((c) => c.country)),
    enabledEvidenceTypes: new Set<AtlasEvidenceType>([
      "lab",
      "field_kit",
      "monitoring",
      "pixel_synthesis",
    ]),
    includeLocal: false,
    selectedAtlasId: null,
    baseStyle: "Terrain",
  };
}

let persistedState: AtlasPersistedState = createDefaultAtlasState();
let returnToAtlasFlag = false;

export function getAtlasState(): AtlasPersistedState {
  return persistedState;
}

export function updateAtlasState(patch: Partial<AtlasPersistedState>): void {
  persistedState = { ...persistedState, ...patch };
}

export function seedAtlasCameraFromGlobe(
  lat: number,
  lng: number,
  zoom: number,
): void {
  persistedState = {
    ...persistedState,
    camera: {
      lat: Math.max(-75, Math.min(75, lat)),
      lng,
      zoom: Math.max(2, Math.min(10, zoom)),
    },
  };
}

export function markNavigatedFromAtlas(active: boolean): void {
  returnToAtlasFlag = active;
}

export function cameFromAtlas(): boolean {
  return returnToAtlasFlag;
}

const observationCache = new Map<string, AtlasObservation[]>();

export async function loadAtlasDatasetObservations(
  id: MapDatasetId,
  threshold: Settings["threshold"],
): Promise<AtlasObservation[]> {
  if (id.startsWith("gems-")) {
    throw new Error(
      `GEMStat country subset '${id}' must be filtered through canonical parent 'global-gemstat-gw'`,
    );
  }
  const key = `${id}@${threshold}`;
  const cached = observationCache.get(key);
  if (cached) return cached;
  const loaded = await loadMapDataset(id);
  const observations = buildDatasetObservations(
    loaded,
    threshold,
    MAP_DATASET_ID_SET,
  );
  observationCache.set(key, observations);
  return observations;
}

export function getCachedAtlasObservations(
  id: MapDatasetId,
  threshold: Settings["threshold"],
): AtlasObservation[] | undefined {
  return observationCache.get(`${id}@${threshold}`);
}

export function getAtlasDescriptor(id: MapDatasetId): DatasetDescriptor {
  return getDescriptor(id);
}
