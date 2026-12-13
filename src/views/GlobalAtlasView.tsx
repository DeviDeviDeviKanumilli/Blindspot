import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Crosshair,
  Globe2,
  Layers,
  Loader2,
  MapPin,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { feature } from "topojson-client";
import type { Topology, GeometryCollection } from "topojson-specification";
import { geoCentroid } from "d3-geo";
import worldAtlas from "world-atlas/countries-50m.json";
import iso from "../data/isoRegions.json";
import type { Settings } from "../types/aquifer";
import type { MapDatasetId } from "../data/registry";
import { useWorkspace } from "../data/workspace";
import {
  ATLAS_ADES_DATASETS,
  ATLAS_CANONICAL_DATASETS,
  ATLAS_DATASET_BY_ID,
  EVIDENCE_TYPE_LABELS,
  GEMSTAT_COUNTRIES,
  REGION_GROUP_LABELS,
  buildLocalAtlasObservations,
  getAtlasState,
  getCachedAtlasObservations,
  loadAtlasDatasetObservations,
  markNavigatedFromAtlas,
  updateAtlasState,
  type AtlasCameraState,
  type AtlasDatasetEntry,
  type AtlasEvidenceType,
  type AtlasObservation,
  type AtlasRegionGroup,
} from "../data/atlasAdapter";
import { AtlasMap, type AtlasFlyRequest } from "../components/AtlasMap";
import "./atlas.css";

type LoadStatus = "idle" | "loading" | "loaded" | "error";

interface PlaceIndexItem {
  name: string;
  lat: number;
  lng: number;
  zoom: number;
  alias: string;
}

const worldTopology = worldAtlas as unknown as Topology<{
  countries: GeometryCollection<{ name: string }>;
}>;
const worldFeatures = feature(worldTopology, worldTopology.objects.countries);
const regionDisplay = new Intl.DisplayNames("en", { type: "region" });

const CURATED_CENTERS: Record<string, [number, number, number]> = {
  "United States": [39.5, -98.5, 4],
  France: [46.8, 2.3, 6],
  Mexico: [23.6, -102.0, 5],
  Pakistan: [30.5, 70.5, 6],
  Bangladesh: [23.8, 90.3, 7],
  Vietnam: [16.5, 106.2, 6],
  Cambodia: [12.5, 104.9, 7],
  India: [22.5, 79.0, 5],
  Italy: [42.8, 12.6, 6],
  Switzerland: [46.8, 8.2, 7],
};

const SEARCH_PLACES: PlaceIndexItem[] = worldFeatures.features.map((shape) => {
  const code = iso[String(shape.id) as keyof typeof iso];
  const rawName = shape.properties.name;
  const name =
    code && !rawName.includes("Ashmore")
      ? regionDisplay.of(code) || rawName
      : rawName;
  const curated = CURATED_CENTERS[name];
  const [lng, lat] = curated ? [curated[1], curated[0]] : geoCentroid(shape);
  return {
    name,
    lat,
    lng,
    zoom: curated ? curated[2] : 5,
    alias: [
      rawName,
      code || "",
      name === "United States" ? "USA US" : "",
      name === "United Kingdom" ? "UK" : "",
    ]
      .join(" ")
      .toLowerCase(),
  };
});

function normalizeText(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

function EvidenceGlyph({
  type,
  size = 11,
  color = "currentColor",
}: {
  type: AtlasEvidenceType;
  size?: number;
  color?: string;
}) {
  if (type === "field_kit") {
    return (
      <svg width={size} height={size} viewBox="0 0 12 12" aria-hidden="true">
        <polygon points="6,1 11,6 6,11 1,6" fill={color} />
      </svg>
    );
  }
  if (type === "monitoring") {
    return (
      <svg width={size} height={size} viewBox="0 0 12 12" aria-hidden="true">
        <polygon points="6,1.2 11,10.2 1,10.2" fill={color} />
      </svg>
    );
  }
  if (type === "pixel_synthesis") {
    return (
      <svg width={size} height={size} viewBox="0 0 12 12" aria-hidden="true">
        <rect x="1.5" y="1.5" width="9" height="9" rx="1.5" fill={color} fillOpacity="0.82" />
      </svg>
    );
  }
  if (type === "local") {
    return (
      <svg width={size} height={size} viewBox="0 0 12 12" aria-hidden="true">
        <circle cx="6" cy="6" r="4.8" fill="none" stroke={color} strokeWidth="1.4" />
        <circle cx="6" cy="6" r="2.6" fill={color} />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" aria-hidden="true">
      <circle cx="6" cy="6" r="4.3" fill={color} />
    </svg>
  );
}

const REGION_ORDER: Exclude<AtlasRegionGroup, "global_synthesis">[] = [
  "south_asia",
  "southeast_asia",
  "north_america",
  "europe_multi",
];

const NON_SYNTHESIS_NON_ADES_BY_REGION: Record<
  Exclude<AtlasRegionGroup, "global_synthesis">,
  AtlasDatasetEntry[]
> = {
  south_asia: ATLAS_CANONICAL_DATASETS.filter(
    (d) => d.regionGroup === "south_asia" && !d.isAdesPartition,
  ),
  southeast_asia: ATLAS_CANONICAL_DATASETS.filter(
    (d) => d.regionGroup === "southeast_asia" && !d.isAdesPartition,
  ),
  north_america: ATLAS_CANONICAL_DATASETS.filter(
    (d) => d.regionGroup === "north_america" && !d.isAdesPartition,
  ),
  europe_multi: ATLAS_CANONICAL_DATASETS.filter(
    (d) => d.regionGroup === "europe_multi" && !d.isAdesPartition,
  ),
};

const EAWAG_ENTRY = ATLAS_DATASET_BY_ID.get("global-eawag-2020")!;

export default function GlobalAtlasView({
  settings,
  update,
}: {
  settings: Settings;
  update: (next: Settings) => void;
}) {
  const workspace = useWorkspace();
  const initial = useMemo(() => getAtlasState(), []);

  const [enabledDatasets, setEnabledDatasets] = useState<Set<MapDatasetId>>(
    () => new Set(initial.enabledDatasets),
  );
  const [enabledGemstatCountries, setEnabledGemstatCountries] = useState<Set<string>>(
    () => new Set(initial.enabledGemstatCountries),
  );
  const [enabledEvidenceTypes, setEnabledEvidenceTypes] = useState<
    Set<AtlasEvidenceType>
  >(() => new Set(initial.enabledEvidenceTypes));
  const [includeLocal, setIncludeLocal] = useState(initial.includeLocal);
  const [baseStyle, setBaseStyle] = useState(initial.baseStyle);

  // Per-dataset loaded observations and status for current threshold.
  const [loadedMap, setLoadedMap] = useState<Map<MapDatasetId, AtlasObservation[]>>(
    () => {
      const m = new Map<MapDatasetId, AtlasObservation[]>();
      for (const entry of ATLAS_CANONICAL_DATASETS) {
        const cached = getCachedAtlasObservations(entry.id, settings.threshold);
        if (cached) m.set(entry.id, cached);
      }
      return m;
    },
  );
  const [statusMap, setStatusMap] = useState<Map<MapDatasetId, LoadStatus>>(() => {
    const m = new Map<MapDatasetId, LoadStatus>();
    for (const entry of ATLAS_CANONICAL_DATASETS) {
      const cached = getCachedAtlasObservations(entry.id, settings.threshold);
      m.set(entry.id, cached ? "loaded" : "idle");
    }
    return m;
  });
  const [retryTick, setRetryTick] = useState(0);

  // Contextual UI state: only one floating card open at a time.
  const [layersOpen, setLayersOpen] = useState(false);
  const [layerFilter, setLayerFilter] = useState("");
  const [gemstatExpanded, setGemstatExpanded] = useState(false);
  const [adesExpanded, setAdesExpanded] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [selectedGroup, setSelectedGroup] = useState<AtlasObservation[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [flyRequest, setFlyRequest] = useState<AtlasFlyRequest | null>(null);
  const restoredSelectionRef = useRef(false);

  const selected = selectedGroup[selectedIndex] ?? undefined;

  // Sync persisted state back to adapter store so returning from surveys restores everything.
  useEffect(() => {
    updateAtlasState({
      enabledDatasets: new Set(enabledDatasets),
      enabledGemstatCountries: new Set(enabledGemstatCountries),
      enabledEvidenceTypes: new Set(enabledEvidenceTypes),
      includeLocal,
      selectedAtlasId: selected?.atlasId ?? null,
      baseStyle,
    });
  }, [
    enabledDatasets,
    enabledGemstatCountries,
    enabledEvidenceTypes,
    includeLocal,
    selected?.atlasId,
    baseStyle,
  ]);

  // Progressive wave-based lazy loader for enabled canonical datasets.
  const enabledKey = useMemo(
    () => Array.from(enabledDatasets).sort().join(","),
    [enabledDatasets],
  );
  const evidenceKey = useMemo(
    () => Array.from(enabledEvidenceTypes).sort().join(","),
    [enabledEvidenceTypes],
  );

  useEffect(() => {
    let cancelled = false;
    const threshold = settings.threshold;

    // Seed immediately from cache for the active threshold.
    const nextLoaded = new Map<MapDatasetId, AtlasObservation[]>();
    const nextStatus = new Map<MapDatasetId, LoadStatus>();
    const wave1: MapDatasetId[] = [];
    const wave2: MapDatasetId[] = [];
    const wave3: MapDatasetId[] = [];

    for (const entry of ATLAS_CANONICAL_DATASETS) {
      const cached = getCachedAtlasObservations(entry.id, threshold);
      if (cached) {
        nextLoaded.set(entry.id, cached);
        nextStatus.set(entry.id, "loaded");
        continue;
      }
      const isWanted =
        enabledDatasets.has(entry.id) &&
        enabledEvidenceTypes.has(entry.evidenceType);
      if (!isWanted) {
        nextStatus.set(entry.id, "idle");
        continue;
      }
      nextStatus.set(entry.id, "loading");
      if (entry.loadWave === 1) wave1.push(entry.id);
      else if (entry.loadWave === 2) wave2.push(entry.id);
      else wave3.push(entry.id);
    }

    setLoadedMap(nextLoaded);
    setStatusMap(nextStatus);

    const loadWaveIds = async (ids: MapDatasetId[]) => {
      if (!ids.length || cancelled) return;
      const results = await Promise.allSettled(
        ids.map(async (id) => ({
          id,
          observations: await loadAtlasDatasetObservations(id, threshold),
        })),
      );
      if (cancelled) return;
      setLoadedMap((prev) => {
        const updated = new Map(prev);
        for (const res of results) {
          if (res.status === "fulfilled") {
            updated.set(res.value.id, res.value.observations);
          }
        }
        return updated;
      });
      setStatusMap((prev) => {
        const updated = new Map(prev);
        for (let i = 0; i < ids.length; i++) {
          updated.set(
            ids[i],
            results[i].status === "fulfilled" ? "loaded" : "error",
          );
        }
        return updated;
      });
    };

    const run = async () => {
      await loadWaveIds(wave1);
      if (cancelled) return;
      // Yield a frame after Wave 1 paints before loading large regional archives and 1 km² pixels.
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      await loadWaveIds(wave2);
      if (cancelled) return;
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      await loadWaveIds(wave3);
    };

    void run();

    return () => {
      cancelled = true;
    };
  }, [enabledKey, evidenceKey, settings.threshold, retryTick]);

  // Opt-in local workspace observations (strictly excluding demo and historical records).
  const localObservations = useMemo(
    () => buildLocalAtlasObservations(workspace, settings.threshold),
    [workspace, settings.threshold],
  );

  // Assemble visible individual observations vs isolated Eawag 1 km² pixels.
  const { pointObservations, pixelObservations, obsByAtlasId } = useMemo(() => {
    const points: AtlasObservation[] = [];
    const pixels: AtlasObservation[] = [];
    const byId = new Map<string, AtlasObservation>();

    for (const entry of ATLAS_CANONICAL_DATASETS) {
      if (!enabledDatasets.has(entry.id)) continue;
      if (!enabledEvidenceTypes.has(entry.evidenceType)) continue;
      const list = loadedMap.get(entry.id);
      if (!list?.length) continue;

      if (entry.isGemstatParent) {
        for (const obs of list) {
          if (obs.gemstatCountry && !enabledGemstatCountries.has(obs.gemstatCountry)) {
            continue;
          }
          points.push(obs);
          byId.set(obs.atlasId, obs);
        }
      } else if (entry.evidenceType === "pixel_synthesis") {
        for (const obs of list) {
          pixels.push(obs);
          byId.set(obs.atlasId, obs);
        }
      } else {
        for (const obs of list) {
          points.push(obs);
          byId.set(obs.atlasId, obs);
        }
      }
    }

    if (includeLocal && localObservations.length > 0) {
      for (const obs of localObservations) {
        points.push(obs);
        byId.set(obs.atlasId, obs);
      }
    }

    return {
      pointObservations: points,
      pixelObservations: pixels,
      obsByAtlasId: byId,
    };
  }, [
    enabledDatasets,
    enabledEvidenceTypes,
    enabledGemstatCountries,
    includeLocal,
    loadedMap,
    localObservations,
  ]);

  // Keep selected observation synced when threshold changes or returning from a survey.
  useEffect(() => {
    if (!restoredSelectionRef.current && initial.selectedAtlasId) {
      const found = obsByAtlasId.get(initial.selectedAtlasId);
      if (found) {
        restoredSelectionRef.current = true;
        setSelectedGroup([found]);
        setSelectedIndex(0);
      }
      return;
    }
    if (selectedGroup.length > 0) {
      const refreshed = selectedGroup
        .map((o) => obsByAtlasId.get(o.atlasId))
        .filter((o): o is AtlasObservation => Boolean(o));
      if (refreshed.length !== selectedGroup.length || refreshed.some((o, i) => o !== selectedGroup[i])) {
        setSelectedGroup(refreshed);
        setSelectedIndex((idx) => Math.min(idx, Math.max(0, refreshed.length - 1)));
      }
    }
  }, [obsByAtlasId, initial.selectedAtlasId]);

  // Global keyboard shortcuts: '/' focuses search, Escape closes open contextual UI.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !(
          e.target instanceof Element &&
          e.target.closest("input, select, textarea, [contenteditable]")
        )
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }
      if (e.key === "Escape") {
        if (searchFocused) {
          setSearchFocused(false);
          searchInputRef.current?.blur();
        } else if (selectedGroup.length > 0) {
          setSelectedGroup([]);
          setSelectedIndex(0);
        } else if (layersOpen) {
          setLayersOpen(false);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [searchFocused, selectedGroup.length, layersOpen]);

  // Dismiss search dropdown on outside click.
  useEffect(() => {
    if (!searchFocused) return;
    const onDown = (e: PointerEvent) => {
      if (!(e.target as Element).closest(".atlasCommandCluster")) {
        setSearchFocused(false);
      }
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [searchFocused]);

  const flyTo = useCallback((lat: number, lng: number, zoom: number) => {
    setFlyRequest({ lat, lng, zoom, nonce: Date.now() + Math.random() });
  }, []);

  const handleCameraChange = useCallback((camera: AtlasCameraState) => {
    updateAtlasState({ camera });
  }, []);

  const handleBaseStyleChange = useCallback(
    (next: "Terrain" | "Streets" | "Offline") => {
      setBaseStyle(next);
    },
    [],
  );

  const handleSelectObservations = useCallback((hits: AtlasObservation[]) => {
    setSelectedGroup(hits);
    setSelectedIndex(0);
    setLayersOpen(false);
    setSearchFocused(false);
  }, []);

  const handleBackgroundClick = useCallback(() => {
    setSearchFocused(false);
  }, []);

  // Loading & partial-failure accounting across enabled canonical datasets.
  const { wantedCount, loadedCount, failedIds } = useMemo(() => {
    let wanted = 0;
    let loaded = 0;
    const failed: MapDatasetId[] = [];
    for (const entry of ATLAS_CANONICAL_DATASETS) {
      if (
        !enabledDatasets.has(entry.id) ||
        !enabledEvidenceTypes.has(entry.evidenceType)
      ) {
        continue;
      }
      wanted++;
      const st = statusMap.get(entry.id);
      if (st === "loaded") loaded++;
      else if (st === "error") failed.push(entry.id);
    }
    return { wantedCount: wanted, loadedCount: loaded, failedIds: failed };
  }, [enabledDatasets, enabledEvidenceTypes, statusMap]);

  const isLoadingAny = loadedCount + failedIds.length < wantedCount;

  // Toggle helpers for datasets, ADES group, GEMStat countries, and evidence types.
  const toggleDataset = (id: MapDatasetId) => {
    setEnabledDatasets((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const adesEnabledCount = useMemo(
    () => ATLAS_ADES_DATASETS.filter((d) => enabledDatasets.has(d.id)).length,
    [enabledDatasets],
  );

  const toggleAllAdes = () => {
    setEnabledDatasets((prev) => {
      const next = new Set(prev);
      const shouldEnable = adesEnabledCount < ATLAS_ADES_DATASETS.length;
      for (const d of ATLAS_ADES_DATASETS) {
        if (shouldEnable) next.add(d.id);
        else next.delete(d.id);
      }
      return next;
    });
  };

  const toggleGemstatCountry = (country: string) => {
    setEnabledGemstatCountries((prev) => {
      const next = new Set(prev);
      if (next.has(country)) next.delete(country);
      else next.add(country);
      return next;
    });
    // Ensure parent archive is enabled when user explicitly checks a country.
    if (!enabledDatasets.has("global-gemstat-gw")) {
      setEnabledDatasets((prev) => new Set(prev).add("global-gemstat-gw"));
    }
  };

  const toggleEvidenceType = (type: Exclude<AtlasEvidenceType, "local">) => {
    setEnabledEvidenceTypes((prev) => {
      const next = new Set(prev);
      if (next.has(type)) next.delete(type);
      else next.add(type);
      return next;
    });
  };

  const setAllCanonical = (on: boolean) => {
    if (on) {
      setEnabledDatasets(new Set(ATLAS_CANONICAL_DATASETS.map((d) => d.id)));
      setEnabledGemstatCountries(new Set(GEMSTAT_COUNTRIES.map((c) => c.country)));
      setEnabledEvidenceTypes(
        new Set<AtlasEvidenceType>(["lab", "field_kit", "monitoring", "pixel_synthesis"]),
      );
    } else {
      setEnabledDatasets(new Set());
    }
  };

  // Search results (places, datasets, coordinates, and loaded records).
  const searchResults = useMemo(() => {
    const q = normalizeText(searchQuery);
    if (!q) {
      return {
        coord: null as { lat: number; lng: number } | null,
        places: [] as PlaceIndexItem[],
        datasets: [] as AtlasDatasetEntry[],
        records: [] as AtlasObservation[],
      };
    }

    const coordMatch = q.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
    const coord =
      coordMatch &&
      Math.abs(+coordMatch[1]) <= 90 &&
      Math.abs(+coordMatch[2]) <= 180
        ? { lat: +coordMatch[1], lng: +coordMatch[2] }
        : null;

    const places = coord
      ? []
      : SEARCH_PLACES.filter((p) =>
          normalizeText(`${p.name} ${p.alias}`).includes(q),
        )
          .sort(
            (a, b) =>
              Number(normalizeText(b.name).startsWith(q)) -
                Number(normalizeText(a.name).startsWith(q)) ||
              a.name.localeCompare(b.name),
          )
          .slice(0, 5);

    const datasets = ATLAS_CANONICAL_DATASETS.filter((entry) =>
      normalizeText(
        `${entry.descriptor.shortName} ${entry.descriptor.name} ${entry.descriptor.country} ${entry.descriptor.region}`,
      ).includes(q),
    ).slice(0, 6);

    const records: AtlasObservation[] = [];
    if (!coord && q.length >= 2) {
      for (const obs of pointObservations) {
        if (
          obs.sourceId.toLowerCase().includes(q) ||
          obs.place.toLowerCase().includes(q) ||
          (obs.sampleName && obs.sampleName.toLowerCase().includes(q))
        ) {
          records.push(obs);
          if (records.length >= 8) break;
        }
      }
      if (records.length < 8) {
        for (const obs of pixelObservations) {
          if (
            obs.sourceId.toLowerCase().includes(q) ||
            obs.place.toLowerCase().includes(q)
          ) {
            records.push(obs);
            if (records.length >= 8) break;
          }
        }
      }
    }

    return { coord, places, datasets, records };
  }, [searchQuery, pointObservations, pixelObservations]);

  // Filtered layer browser items.
  const normLayerFilter = normalizeText(layerFilter);
  const matchesDatasetFilter = (entry: AtlasDatasetEntry) => {
    if (!normLayerFilter) return true;
    return normalizeText(
      `${entry.descriptor.shortName} ${entry.descriptor.name} ${entry.descriptor.country} ${entry.descriptor.region} ${EVIDENCE_TYPE_LABELS[entry.evidenceType]}`,
    ).includes(normLayerFilter);
  };

  const filteredGemstatCountries = useMemo(
    () =>
      normLayerFilter
        ? GEMSTAT_COUNTRIES.filter((c) =>
            normalizeText(`${c.country} gemstat`).includes(normLayerFilter),
          )
        : GEMSTAT_COUNTRIES,
    [normLayerFilter],
  );

  const filteredAdesPartitions = useMemo(
    () =>
      normLayerFilter
        ? ATLAS_ADES_DATASETS.filter((d) =>
            normalizeText(`${d.descriptor.region} france ades`).includes(
              normLayerFilter,
            ),
          )
        : ATLAS_ADES_DATASETS,
    [normLayerFilter],
  );

  // Active layer counter for the top pill (counts distinct canonical groups cleanly:
  // non-ADES canonical datasets + 1 if any ADES region enabled + 1 if local opted-in).
  const activeLogicalLayers = useMemo(() => {
    let active = 0;
    let total = 0;
    for (const d of ATLAS_CANONICAL_DATASETS) {
      if (d.isAdesPartition) continue;
      total++;
      if (enabledDatasets.has(d.id) && enabledEvidenceTypes.has(d.evidenceType)) {
        active++;
      }
    }
    // France ADES counts as 1 regional archive group (with 18 partitions inside)
    total++;
    if (adesEnabledCount > 0 && enabledEvidenceTypes.has("monitoring")) active++;
    if (includeLocal && localObservations.length > 0) active++;
    return { active, total };
  }, [
    enabledDatasets,
    enabledEvidenceTypes,
    adesEnabledCount,
    includeLocal,
    localObservations.length,
  ]);

  const showSearchResults = searchFocused && searchQuery.trim().length > 0;

  return (
    <section
      className="spatial atlasWorkspace"
      aria-label="Global Groundwater Arsenic Atlas"
    >
      <AtlasMap
        pointObservations={pointObservations}
        pixelObservations={pixelObservations}
        selected={selected}
        initialCamera={initial.camera}
        initialBaseStyle={baseStyle}
        flyRequest={flyRequest}
        onCameraChange={handleCameraChange}
        onBaseStyleChange={handleBaseStyleChange}
        onSelect={handleSelectObservations}
        onBackgroundClick={handleBackgroundClick}
      />

      {/* Top-Left Unified Floating Command Surface */}
      <div className="atlasCommandCluster">
        <div className="atlasTopRow">
          <div className="atlasSearchBar">
            <a
              className="atlasBackGlobe"
              href="#map"
              title="Back to globe"
              aria-label="Back to globe"
            >
              <Globe2 size={16} />
            </a>
            <span className="atlasDivider" aria-hidden="true" />
            <Search size={15} className="atlasSearchIcon" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              aria-label="Search places, datasets, or record IDs"
              aria-keyshortcuts="/"
              placeholder="Search places, datasets, or IDs"
              onFocus={() => {
                setSearchFocused(true);
                setLayersOpen(false);
              }}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchFocused(true);
                setLayersOpen(false);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  if (searchResults.coord) {
                    flyTo(searchResults.coord.lat, searchResults.coord.lng, 10);
                    setSearchFocused(false);
                    searchInputRef.current?.blur();
                  } else if (searchResults.places[0]) {
                    const p = searchResults.places[0];
                    flyTo(p.lat, p.lng, p.zoom);
                    setSearchFocused(false);
                    searchInputRef.current?.blur();
                  } else if (searchResults.datasets[0]) {
                    const d = searchResults.datasets[0];
                    setEnabledDatasets((prev) => new Set(prev).add(d.id));
                    setEnabledEvidenceTypes((prev) =>
                      new Set(prev).add(d.evidenceType),
                    );
                    flyTo(d.focus[0], d.focus[1], d.focus[2]);
                    setSearchFocused(false);
                    searchInputRef.current?.blur();
                  } else if (searchResults.records[0]) {
                    const r = searchResults.records[0];
                    setSelectedGroup([r]);
                    setSelectedIndex(0);
                    flyTo(r.lat, r.lng, r.isAggregatePixel ? 11 : 15);
                    setSearchFocused(false);
                    searchInputRef.current?.blur();
                  }
                }
              }}
            />
            {!searchQuery && <kbd aria-hidden="true">/</kbd>}
            {searchQuery && (
              <button
                type="button"
                className="atlasIconBtn"
                aria-label="Clear search"
                onClick={() => {
                  setSearchQuery("");
                  searchInputRef.current?.focus();
                }}
              >
                <X size={15} />
              </button>
            )}
          </div>

          <button
            type="button"
            className="atlasLayersBtn"
            aria-expanded={layersOpen}
            aria-label="Toggle dataset layers"
            onClick={() => {
              setLayersOpen((open) => {
                const next = !open;
                if (next) {
                  setSelectedGroup([]);
                  setSelectedIndex(0);
                  setSearchFocused(false);
                }
                return next;
              });
            }}
          >
            <Layers size={15} />
            <span>Layers</span>
            <span className="atlasLayerCount">
              {activeLogicalLayers.active}/{activeLogicalLayers.total}
            </span>
          </button>
        </div>

        {/* Unobtrusive loading or honest partial-failure status pill */}
        {(isLoadingAny || failedIds.length > 0) && (
          <div
            className={
              failedIds.length > 0
                ? "atlasStatusPill atlasStatusWarn"
                : "atlasStatusPill"
            }
            role="status"
          >
            {failedIds.length > 0 ? (
              <>
                <AlertTriangle size={13} />
                <span>
                  {failedIds.length} dataset{failedIds.length === 1 ? "" : "s"}{" "}
                  unavailable · Partial atlas
                </span>
                <button
                  type="button"
                  onClick={() => setRetryTick((t) => t + 1)}
                >
                  <RefreshCw size={12} /> Retry
                </button>
              </>
            ) : (
              <>
                <Loader2 size={13} className="atlasSpin" />
                <span>
                  Loading evidence ({loadedCount}/{wantedCount})…
                </span>
              </>
            )}
          </div>
        )}

        {/* Contextual Search Results Dropdown */}
        {showSearchResults && (
          <div className="atlasFloatingCard atlasSearchResults" role="listbox">
            {searchResults.coord && (
              <div className="atlasResultGroup">
                <div className="atlasGroupHeading">Coordinates</div>
                <button
                  type="button"
                  className="atlasResultRow"
                  onClick={() => {
                    flyTo(
                      searchResults.coord!.lat,
                      searchResults.coord!.lng,
                      10,
                    );
                    setSearchFocused(false);
                  }}
                >
                  <MapPin size={14} />
                  <span>
                    {searchResults.coord.lat.toFixed(4)},{" "}
                    {searchResults.coord.lng.toFixed(4)}
                  </span>
                </button>
              </div>
            )}

            {searchResults.places.length > 0 && (
              <div className="atlasResultGroup">
                <div className="atlasGroupHeading">Places</div>
                {searchResults.places.map((place) => (
                  <button
                    type="button"
                    key={place.name}
                    className="atlasResultRow"
                    onClick={() => {
                      flyTo(place.lat, place.lng, place.zoom);
                      setSearchFocused(false);
                    }}
                  >
                    <Globe2 size={14} />
                    <span>{place.name}</span>
                  </button>
                ))}
              </div>
            )}

            {searchResults.datasets.length > 0 && (
              <div className="atlasResultGroup">
                <div className="atlasGroupHeading">Datasets</div>
                {searchResults.datasets.map((entry) => (
                  <button
                    type="button"
                    key={entry.id}
                    className="atlasResultRow"
                    onClick={() => {
                      setEnabledDatasets((prev) => new Set(prev).add(entry.id));
                      setEnabledEvidenceTypes((prev) =>
                        new Set(prev).add(entry.evidenceType),
                      );
                      flyTo(entry.focus[0], entry.focus[1], entry.focus[2]);
                      setSearchFocused(false);
                    }}
                  >
                    <EvidenceGlyph type={entry.evidenceType} color="#195c51" />
                    <span className="atlasResultText">
                      <strong>{entry.descriptor.shortName}</strong>
                      <small>
                        {entry.descriptor.recordCount.toLocaleString()}{" "}
                        {entry.evidenceType === "pixel_synthesis"
                          ? "1 km² cells"
                          : "records"}{" "}
                        · {EVIDENCE_TYPE_LABELS[entry.evidenceType]}
                      </small>
                    </span>
                  </button>
                ))}
              </div>
            )}

            {searchResults.records.length > 0 && (
              <div className="atlasResultGroup">
                <div className="atlasGroupHeading">Loaded observations</div>
                {searchResults.records.map((obs) => (
                  <button
                    type="button"
                    key={obs.atlasId}
                    className="atlasResultRow"
                    onClick={() => {
                      setSelectedGroup([obs]);
                      setSelectedIndex(0);
                      flyTo(obs.lat, obs.lng, obs.isAggregatePixel ? 11 : 15);
                      setSearchFocused(false);
                    }}
                  >
                    <EvidenceGlyph
                      type={obs.evidenceType}
                      color={
                        obs.classification === "exceeds"
                          ? "#a74942"
                          : obs.classification === "indeterminate"
                            ? "#8251b9"
                            : "#3975a0"
                      }
                    />
                    <span className="atlasResultText">
                      <strong>{obs.sourceId}</strong>
                      <small>
                        {obs.place} · {obs.datasetShortName}
                      </small>
                    </span>
                    <span className="atlasResultVal">{obs.displayValue}</span>
                  </button>
                ))}
              </div>
            )}

            {!searchResults.coord &&
              !searchResults.places.length &&
              !searchResults.datasets.length &&
              !searchResults.records.length && (
                <div className="atlasEmptyHint">
                  No matching place, dataset, or loaded record.
                </div>
              )}
          </div>
        )}

        {/* Contextual Compact Layer Browser */}
        {layersOpen && (
          <section
            className="atlasFloatingCard atlasLayerBrowser"
            aria-label="Dataset layer browser"
          >
            <div className="atlasCardHeader">
              <h2>Evidence layers</h2>
              <div className="atlasHeaderActions">
                <button
                  type="button"
                  className="atlasTextBtn"
                  onClick={() => setAllCanonical(true)}
                >
                  All
                </button>
                <button
                  type="button"
                  className="atlasTextBtn"
                  onClick={() => setAllCanonical(false)}
                >
                  None
                </button>
                <button
                  type="button"
                  className="atlasIconBtn"
                  aria-label="Close layers"
                  onClick={() => setLayersOpen(false)}
                >
                  <X size={15} />
                </button>
              </div>
            </div>

            {/* Quick evidence-type filter pills */}
            <div
              className="atlasTypeStrip"
              role="group"
              aria-label="Filter by evidence type"
            >
              {(
                [
                  ["lab", "Lab"],
                  ["field_kit", "Kit"],
                  ["monitoring", "Stations"],
                  ["pixel_synthesis", "1 km² Grid"],
                ] as const
              ).map(([type, label]) => {
                const active = enabledEvidenceTypes.has(type);
                return (
                  <button
                    type="button"
                    key={type}
                    aria-pressed={active}
                    className="atlasTypePill"
                    onClick={() => toggleEvidenceType(type)}
                  >
                    <EvidenceGlyph
                      type={type}
                      size={9}
                      color={active ? "#154e44" : "#7c8d87"}
                    />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            {/* Dataset search filter */}
            <div className="atlasLayerSearch">
              <Search size={13} aria-hidden="true" />
              <input
                type="text"
                aria-label="Filter datasets"
                placeholder="Filter datasets or countries…"
                value={layerFilter}
                onChange={(e) => setLayerFilter(e.target.value)}
              />
              {layerFilter && (
                <button
                  type="button"
                  className="atlasIconBtn"
                  aria-label="Clear filter"
                  onClick={() => setLayerFilter("")}
                >
                  <X size={13} />
                </button>
              )}
            </div>

            <div className="atlasLayerScroll">
              {/* Independent Global Synthesis Layer */}
              {matchesDatasetFilter(EAWAG_ENTRY) && (
                <div className="atlasLayerSection">
                  <div className="atlasGroupHeading">
                    {REGION_GROUP_LABELS.global_synthesis}
                  </div>
                  <DatasetToggleRow
                    entry={EAWAG_ENTRY}
                    enabled={
                      enabledDatasets.has(EAWAG_ENTRY.id) &&
                      enabledEvidenceTypes.has("pixel_synthesis")
                    }
                    typeMuted={!enabledEvidenceTypes.has("pixel_synthesis")}
                    status={statusMap.get(EAWAG_ENTRY.id) ?? "idle"}
                    subtitle={`${EAWAG_ENTRY.descriptor.recordCount.toLocaleString()} 1 km² cells · Aggregate synthesis`}
                    onToggle={() => {
                      if (!enabledEvidenceTypes.has("pixel_synthesis")) {
                        toggleEvidenceType("pixel_synthesis");
                        setEnabledDatasets((prev) =>
                          new Set(prev).add(EAWAG_ENTRY.id),
                        );
                      } else {
                        toggleDataset(EAWAG_ENTRY.id);
                      }
                    }}
                    onFocus={() =>
                      flyTo(
                        EAWAG_ENTRY.focus[0],
                        EAWAG_ENTRY.focus[1],
                        EAWAG_ENTRY.focus[2],
                      )
                    }
                    onRetry={() => setRetryTick((t) => t + 1)}
                  />
                </div>
              )}

              {/* Geographic Survey Groups */}
              {REGION_ORDER.map((groupKey) => {
                const entries = NON_SYNTHESIS_NON_ADES_BY_REGION[groupKey].filter(
                  (e) =>
                    matchesDatasetFilter(e) ||
                    (e.isGemstatParent && filteredGemstatCountries.length > 0),
                );
                const showAdesGroup =
                  groupKey === "europe_multi" && filteredAdesPartitions.length > 0;
                if (!entries.length && !showAdesGroup) return null;

                return (
                  <div className="atlasLayerSection" key={groupKey}>
                    <div className="atlasGroupHeading">
                      {REGION_GROUP_LABELS[groupKey]}
                    </div>

                    {entries.map((entry) => {
                      const isTypeEnabled = enabledEvidenceTypes.has(
                        entry.evidenceType,
                      );
                      const isEnabled =
                        enabledDatasets.has(entry.id) && isTypeEnabled;
                      const st = statusMap.get(entry.id) ?? "idle";
                      const plannerTag =
                        entry.descriptor.supportedModes.includes(
                          "spatial_optimization",
                        )
                          ? " · Planner"
                          : "";
                      const subtitle = entry.isGemstatParent
                        ? `${entry.descriptor.recordCount.toLocaleString()} stations · ${enabledGemstatCountries.size}/${GEMSTAT_COUNTRIES.length} countries`
                        : entry.descriptor.category === "paired_calibration"
                          ? `${entry.descriptor.recordCount.toLocaleString()} pairs · Paired calibration`
                          : `${entry.descriptor.recordCount.toLocaleString()} · ${EVIDENCE_TYPE_LABELS[entry.evidenceType]}${plannerTag}`;

                      if (entry.isGemstatParent) {
                        return (
                          <div className="atlasExpandableGroup" key={entry.id}>
                            <DatasetToggleRow
                              entry={entry}
                              enabled={isEnabled}
                              typeMuted={!isTypeEnabled}
                              status={st}
                              subtitle={subtitle}
                              expanded={gemstatExpanded || Boolean(normLayerFilter)}
                              onExpandToggle={() =>
                                setGemstatExpanded((v) => !v)
                              }
                              onToggle={() => toggleDataset(entry.id)}
                              onFocus={() =>
                                flyTo(
                                  entry.focus[0],
                                  entry.focus[1],
                                  entry.focus[2],
                                )
                              }
                              onRetry={() => setRetryTick((t) => t + 1)}
                            />
                            {(gemstatExpanded || Boolean(normLayerFilter)) && (
                              <div className="atlasSubList">
                                {filteredGemstatCountries.map((c) => {
                                  const checked =
                                    isEnabled &&
                                    enabledGemstatCountries.has(c.country);
                                  return (
                                    <label
                                      key={c.country}
                                      className="atlasSubRow"
                                    >
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() =>
                                          toggleGemstatCountry(c.country)
                                        }
                                      />
                                      <span className="atlasSubName">
                                        {c.country}
                                      </span>
                                      <span className="atlasSubCount">
                                        {c.count.toLocaleString()}
                                      </span>
                                    </label>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      }

                      return (
                        <DatasetToggleRow
                          key={entry.id}
                          entry={entry}
                          enabled={isEnabled}
                          typeMuted={!isTypeEnabled}
                          status={st}
                          subtitle={subtitle}
                          onToggle={() => toggleDataset(entry.id)}
                          onFocus={() =>
                            flyTo(
                              entry.focus[0],
                              entry.focus[1],
                              entry.focus[2],
                            )
                          }
                          onRetry={() => setRetryTick((t) => t + 1)}
                        />
                      );
                    })}

                    {/* France ADES Regional Partitions Group */}
                    {showAdesGroup && (
                      <div className="atlasExpandableGroup">
                        <div className="atlasDatasetRow">
                          <button
                            type="button"
                            className="atlasChevronBtn"
                            aria-expanded={adesExpanded || Boolean(normLayerFilter)}
                            aria-label="Expand France ADES regions"
                            onClick={() => setAdesExpanded((v) => !v)}
                          >
                            {adesExpanded || Boolean(normLayerFilter) ? (
                              <ChevronDown size={13} />
                            ) : (
                              <ChevronRight size={13} />
                            )}
                          </button>
                          <EvidenceGlyph
                            type="monitoring"
                            color={
                              adesEnabledCount > 0 &&
                              enabledEvidenceTypes.has("monitoring")
                                ? "#195c51"
                                : "#97a5a0"
                            }
                          />
                          <div className="atlasDatasetMeta">
                            <span className="atlasDatasetName">
                              France · ADES Groundwater
                            </span>
                            <small>
                              9,733 stations · {adesEnabledCount}/
                              {ATLAS_ADES_DATASETS.length} regions
                            </small>
                          </div>
                          <button
                            type="button"
                            className="atlasFocusBtn"
                            title="Zoom to France"
                            aria-label="Zoom to France ADES"
                            onClick={() => flyTo(46.8, 2.3, 6)}
                          >
                            <Crosshair size={13} />
                          </button>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={
                              adesEnabledCount > 0 &&
                              enabledEvidenceTypes.has("monitoring")
                            }
                            aria-label="Toggle all France ADES regions"
                            className="atlasSwitch"
                            onClick={toggleAllAdes}
                          />
                        </div>
                        {(adesExpanded || Boolean(normLayerFilter)) && (
                          <div className="atlasSubList">
                            {filteredAdesPartitions.map((part) => {
                              const checked =
                                enabledDatasets.has(part.id) &&
                                enabledEvidenceTypes.has("monitoring");
                              return (
                                <div className="atlasSubRowWrap" key={part.id}>
                                  <label className="atlasSubRow">
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() => toggleDataset(part.id)}
                                    />
                                    <span className="atlasSubName">
                                      {part.descriptor.region}
                                    </span>
                                    <span className="atlasSubCount">
                                      {part.descriptor.recordCount.toLocaleString()}
                                    </span>
                                  </label>
                                  <button
                                    type="button"
                                    className="atlasSubFocus"
                                    title={`Zoom to ${part.descriptor.region}`}
                                    aria-label={`Zoom to ${part.descriptor.region}`}
                                    onClick={() =>
                                      flyTo(
                                        part.focus[0],
                                        part.focus[1],
                                        part.focus[2],
                                      )
                                    }
                                  >
                                    <Crosshair size={11} />
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Opt-in Local Imports Section (separate from historical archives) */}
              <div className="atlasLayerSection atlasLocalSection">
                <div className="atlasGroupHeading">Device workspace (opt-in)</div>
                <div className="atlasDatasetRow">
                  <EvidenceGlyph
                    type="local"
                    color={includeLocal ? "#195c51" : "#97a5a0"}
                  />
                  <div className="atlasDatasetMeta">
                    <span className="atlasDatasetName">Local imports</span>
                    <small>
                      {localObservations.length > 0
                        ? `${localObservations.length.toLocaleString()} non-demo records on this device`
                        : "No local records yet · Excludes demo data"}
                    </small>
                  </div>
                  {localObservations.length === 0 && (
                    <a className="atlasInlineLink" href="#ingest">
                      Import
                    </a>
                  )}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={includeLocal}
                    aria-label="Include local imports on atlas"
                    className="atlasSwitch"
                    disabled={localObservations.length === 0}
                    onClick={() => setIncludeLocal((v) => !v)}
                  />
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Contextual Concise Observation Inspector */}
        {selected && !layersOpen && (
          <aside
            className="atlasFloatingCard atlasInspector"
            aria-label="Observation details"
          >
            <div className="atlasCardHeader">
              <div className="atlasInspectorBadge">
                <EvidenceGlyph
                  type={selected.evidenceType}
                  size={10}
                  color={
                    selected.classification === "exceeds"
                      ? "#a74942"
                      : selected.classification === "indeterminate"
                        ? "#8251b9"
                        : "#3975a0"
                  }
                />
                <span>
                  {selected.isPairedCalibration
                    ? "Paired calibration"
                    : selected.isAggregatePixel
                      ? "1 km² pixel synthesis"
                      : EVIDENCE_TYPE_LABELS[selected.evidenceType]}
                </span>
              </div>
              <div className="atlasHeaderActions">
                <button
                  type="button"
                  className="atlasIconBtn"
                  title="Zoom to observation"
                  aria-label="Zoom to observation"
                  onClick={() =>
                    flyTo(
                      selected.lat,
                      selected.lng,
                      selected.isAggregatePixel ? 12 : 16,
                    )
                  }
                >
                  <MapPin size={14} />
                </button>
                <button
                  type="button"
                  className="atlasIconBtn"
                  aria-label="Close inspector"
                  onClick={() => {
                    setSelectedGroup([]);
                    setSelectedIndex(0);
                  }}
                >
                  <X size={15} />
                </button>
              </div>
            </div>

            {/* Overlapping observations switcher when multiple distinct records coincide */}
            {selectedGroup.length > 1 && (
              <div className="atlasOverlapBar">
                <div className="atlasOverlapHead">
                  <span>
                    {selectedIndex + 1} of {selectedGroup.length} observations
                    here
                  </span>
                  <div className="atlasOverlapNav">
                    <button
                      type="button"
                      aria-label="Previous observation"
                      onClick={() =>
                        setSelectedIndex(
                          (i) =>
                            (i - 1 + selectedGroup.length) %
                            selectedGroup.length,
                        )
                      }
                    >
                      <ChevronLeft size={14} />
                    </button>
                    <button
                      type="button"
                      aria-label="Next observation"
                      onClick={() =>
                        setSelectedIndex((i) => (i + 1) % selectedGroup.length)
                      }
                    >
                      <ChevronRight size={14} />
                    </button>
                  </div>
                </div>
                <div className="atlasOverlapPills">
                  {selectedGroup.slice(0, 8).map((item, idx) => (
                    <button
                      type="button"
                      key={item.atlasId}
                      aria-pressed={idx === selectedIndex}
                      className="atlasOverlapChip"
                      onClick={() => setSelectedIndex(idx)}
                    >
                      <span>{item.datasetShortName.split(",")[0]}</span>
                      <b>{item.displayValue}</b>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="atlasInspectorBody">
              {/* Prominent Arsenic Reading */}
              <div className="atlasReadingHero">
                <div className="atlasReadingRow">
                  <strong className="atlasReadingValue">
                    {selected.displayValue}
                  </strong>
                  <span
                    className={`atlasClassPill atlasClass-${selected.classification}`}
                  >
                    {selected.classification === "exceeds"
                      ? `Above ${settings.threshold} µg/L`
                      : selected.classification === "indeterminate"
                        ? "Indeterminate"
                        : `≤ ${settings.threshold} µg/L`}
                  </span>
                </div>
                {selected.originalReadingDisplay && (
                  <div className="atlasOriginalReading">
                    Original reading: {selected.originalReadingDisplay}
                  </div>
                )}
                {selected.isAggregatePixel && (
                  <div className="atlasCaveat">
                    Aggregated 1 km² grid-cell mean — not an individual well.
                  </div>
                )}
                {selected.isPairedCalibration && selected.secondary && (
                  <div className="atlasCaveat">{selected.secondary}</div>
                )}
              </div>

              <dl className="atlasDetailList">
                <div>
                  <dt>Record ID</dt>
                  <dd>
                    {selected.sourceId}
                    {selected.sampleName &&
                    selected.sampleName !== selected.sourceId
                      ? ` · ${selected.sampleName}`
                      : ""}
                  </dd>
                </div>
                <div>
                  <dt>Location</dt>
                  <dd>
                    <span>{selected.place}</span>
                    <small className="atlasCoords">
                      {selected.lat.toFixed(5)}, {selected.lng.toFixed(5)}
                    </small>
                  </dd>
                </div>
                <div>
                  <dt>Dataset</dt>
                  <dd>{selected.datasetShortName}</dd>
                </div>
                <div>
                  <dt>Method</dt>
                  <dd>{selected.methodLabel}</dd>
                </div>
                {selected.collectionDate && (
                  <div>
                    <dt>Date</dt>
                    <dd>
                      {selected.collectionDate}
                      {selected.sampleDatesCount && selected.sampleDatesCount > 1
                        ? ` (${selected.sampleDatesCount} dates)`
                        : ""}
                    </dd>
                  </div>
                )}
                {selected.wellType && !selected.isAggregatePixel && (
                  <div>
                    <dt>Source</dt>
                    <dd>{selected.wellType}</dd>
                  </div>
                )}
              </dl>

              <div className="atlasAttribution">
                {selected.provenanceUrl ? (
                  <a
                    href={selected.provenanceUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {selected.citation}
                  </a>
                ) : (
                  <span>{selected.citation}</span>
                )}
              </div>
            </div>

            <div className="atlasInspectorActions">
              <a
                className="atlasPrimaryAction"
                href={`#map/${selected.surveyDatasetId}/${encodeURIComponent(selected.sourceId)}`}
                onClick={() => markNavigatedFromAtlas(true)}
              >
                <span>Open in survey</span>
                <ArrowUpRight size={14} />
              </a>
              {selected.supportsPlanner && (
                <a
                  className="atlasSecondaryAction"
                  href={`#map/${selected.surveyDatasetId}/plan`}
                  onClick={() => markNavigatedFromAtlas(true)}
                >
                  <ClipboardList size={14} />
                  <span>Planner</span>
                </a>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Bottom-Left Compact Classification Legend & Threshold Switcher */}
      <div className="atlasLegendPill" aria-label="Arsenic classification legend">
        <span className="atlasLegendItem">
          <i style={{ background: "#a74942" }} />
          &gt;{settings.threshold}
        </span>
        <span className="atlasLegendItem">
          <i style={{ background: "#3975a0" }} />
          ≤{settings.threshold}
        </span>
        <span className="atlasLegendItem">
          <i style={{ background: "#8251b9" }} />
          Indet.
        </span>
        <span className="atlasLegendDivider" aria-hidden="true" />
        <div
          className="atlasThresholdToggle"
          role="group"
          aria-label="Arsenic threshold"
        >
          {([10, 50] as const).map((t) => (
            <button
              type="button"
              key={t}
              aria-pressed={settings.threshold === t}
              onClick={() => update({ ...settings, threshold: t })}
            >
              {t} µg/L
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

function DatasetToggleRow({
  entry,
  enabled,
  typeMuted,
  status,
  subtitle,
  expanded,
  onExpandToggle,
  onToggle,
  onFocus,
  onRetry,
}: {
  entry: AtlasDatasetEntry;
  enabled: boolean;
  typeMuted: boolean;
  status: LoadStatus;
  subtitle: string;
  expanded?: boolean;
  onExpandToggle?: () => void;
  onToggle: () => void;
  onFocus: () => void;
  onRetry: () => void;
}) {
  return (
    <div className="atlasDatasetRow" data-muted={typeMuted}>
      {onExpandToggle && (
        <button
          type="button"
          className="atlasChevronBtn"
          aria-expanded={expanded}
          aria-label={`Toggle countries for ${entry.descriptor.shortName}`}
          onClick={onExpandToggle}
        >
          {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        </button>
      )}
      <EvidenceGlyph
        type={entry.evidenceType}
        color={enabled ? "#195c51" : "#97a5a0"}
      />
      <div className="atlasDatasetMeta">
        <span className="atlasDatasetName">{entry.descriptor.shortName}</span>
        <small>{subtitle}</small>
      </div>
      {status === "loading" && enabled && (
        <Loader2 size={13} className="atlasSpin atlasRowStatus" />
      )}
      {status === "error" && enabled && (
        <button
          type="button"
          className="atlasRowRetry"
          title="Failed to load · Retry"
          onClick={onRetry}
        >
          Retry
        </button>
      )}
      <button
        type="button"
        className="atlasFocusBtn"
        title={`Zoom to ${entry.descriptor.shortName}`}
        aria-label={`Zoom to ${entry.descriptor.shortName}`}
        onClick={onFocus}
      >
        <Crosshair size={13} />
      </button>
      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        aria-label={`Toggle ${entry.descriptor.shortName}`}
        className="atlasSwitch"
        onClick={onToggle}
      />
    </div>
  );
}
