import { useEffect, useMemo, useState } from "react";
import { liveQuery } from "dexie";
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Check,
  ChevronRight,
  CircleHelp,
  Crosshair,
  Database,
  LocateFixed,
  MapPin,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Waves,
} from "lucide-react";
import { db } from "../db/aquiferDb";
import { findAlternatives, latestArsenic } from "../engine/spatial";
import { optimize, optimizeHistoricalSurvey } from "../engine/greedyCoverage";
import type {
  Batch,
  Measurement,
  Settings,
  WaterSource,
} from "../types/aquifer";
import MapSurface from "../components/map/MapSurface";
import "../components/map/map.css";

type DataMode = "automatic" | "live" | "historic" | "synthetic";
type Dataset = { name: string; batch: Batch };

// Keep the historical survey split into URL assets. This avoids folding a
// multi-megabyte dataset into the app bundle and lets the service worker cache
// the files independently when present.
const historicFiles = Object.entries(
  import.meta.glob<string>("../data/bangladesh*.json", {
    query: "?url",
    eager: true,
    import: "default",
  }),
).filter(([path]) => /(?:^|[\\/])bangladesh(?:-\d+)?\.json$/i.test(path));

function asBatch(value: unknown): Batch | null {
  if (typeof value !== "object" || value === null) return null;
  const batch = value as Partial<Batch>;
  if (!Array.isArray(batch.sources) || !Array.isArray(batch.measurements))
    return null;
  return {
    sources: batch.sources as WaterSource[],
    measurements: batch.measurements as Measurement[],
  };
}

function historicPart(value: unknown): Dataset | null {
  const batch = asBatch(value);
  return batch?.sources.length
    ? { name: "Bangladesh · historic", batch }
    : null;
}

function makeSyntheticBatch(): Batch {
  const sources: WaterSource[] = [];
  const measurements: Measurement[] = [];
  const centers = [
    [23.79, 90.405],
    [23.799, 90.394],
    [23.781, 90.415],
    [23.806, 90.416],
    [23.774, 90.39],
    [23.786, 90.38],
    [23.812, 90.383],
    [23.768, 90.411],
  ];
  for (let index = 0; index < 192; index += 1) {
    const center = centers[index % centers.length];
    const sequence = Math.floor(index / centers.length);
    const angle = sequence * 2.399963;
    const spread = 0.0005 + (sequence % 9) * 0.00027;
    const sourceId = `DEMO-${String(index + 1).padStart(3, "0")}`;
    const restricted = index % 17 === 0;
    const denied = index % 23 === 0;
    const source: WaterSource = {
      source_id: sourceId,
      external_id: `SYN-${String(index + 1).padStart(3, "0")}`,
      country: "Bangladesh",
      latitude: center[0] + Math.sin(angle) * spread,
      longitude: center[1] + Math.cos(angle) * spread,
      location_precision: "synthetic point",
      source_type: index % 15 === 0 ? "monitoring_well" : "drinking_well",
      ownership: restricted
        ? "private_restricted"
        : index % 4 === 0
          ? "public"
          : "community",
      sharing_status: denied ? "denied" : restricted ? "unknown" : "confirmed",
      operational_status:
        index % 31 === 0
          ? "seasonal"
          : index % 37 === 0
            ? "broken"
            : "functional",
      preferred_language: index % 3 === 0 ? "bn" : "unknown",
    };
    sources.push(source);
    const arsenic = ((index * 17 + Math.floor(index / 4) * 11) % 71) / 1;
    measurements.push({
      measurement_id: `DEMO-TEST-${String(index + 1).padStart(3, "0")}`,
      source_id: sourceId,
      analyte: "arsenic",
      value: arsenic,
      original_unit: "µg/L",
      normalized_ug_l: arsenic,
      collection_date: new Date(Date.now()-(index%30+1)*86400000).toISOString().slice(0,10),
      method: index % 2 === 0 ? "lab" : "field_kit",
      verification_status: index % 19 === 0 ? "pending_review" : "verified",
      dataset_id: "synthetic-preview",
    });
  }
  return { sources, measurements };
}

const syntheticBatch = makeSyntheticBatch();
const emptyBatch: Batch = { sources: [], measurements: [] };

function tierFor(
  value: number | undefined,
): "low" | "moderate" | "high" | "unknown" {
  if (value === undefined) return "unknown";
  if (value <= 10) return "low";
  if (value <= 50) return "moderate";
  return "high";
}

function accessLabel(source: WaterSource): string {
  if (
    source.ownership === "private_restricted" ||
    source.sharing_status === "denied"
  )
    return "Restricted · do not recommend";
  if (source.ownership === "unknown" || source.sharing_status !== "confirmed")
    return "Access not confirmed";
  return `${source.ownership === "public" ? "Public" : "Community"} · sharing confirmed`;
}

export default function MapOptimizerView({settings,update,budget,setBudget}:{settings:Settings,update:(s:Settings)=>void,budget:number,setBudget:(n:number)=>void}) {
  const [liveBatch, setLiveBatch] = useState<Batch>({
    sources: [],
    measurements: [],
  });
  const [dbState, setDbState] = useState<"loading" | "ready" | "unavailable">(
    "loading",
  );
  const [historicData, setHistoricData] = useState<Dataset | null>(null);
  const [historicState, setHistoricState] = useState<
    "idle" | "loading" | "ready" | "failed"
  >("idle");
  const [historyAttempt, setHistoryAttempt] = useState(0);
  const [mode, setMode] = useState<DataMode>("automatic");
  const radius=settings.radius; const setRadius=(radius:Settings["radius"])=>update({...settings,radius})

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const effectiveMode: Exclude<DataMode, "automatic"> =
    mode === "automatic"
      ? liveBatch.sources.length > 0
        ? "live"
        : historicFiles.length > 0
          ? "historic"
          : "synthetic"
      : mode;



  useEffect(() => {
    const subscription = liveQuery(() =>
      db.transaction("r", db.waterSources, db.measurements, async () => ({
        sources: (await db.waterSources.toArray()).filter(s=>s.country!=="Demo"),
        measurements: (await db.measurements.toArray()).filter(m=>m.dataset_id!=="demo"),
      })),
    ).subscribe({
      next: (snapshot) => {
        setLiveBatch(snapshot);
        setDbState("ready");
      },
      error: () => setDbState("unavailable"),
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (
      effectiveMode !== "historic" ||
      historicData ||
      historicFiles.length === 0
    )
      return;
    const controller = new AbortController();
    setHistoricState("loading");
    void Promise.all(
      historicFiles.map(async ([, url]) => {
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok)
          throw new Error("Could not load the historic survey file.");
        return historicPart(await response.json());
      }),
    )
      .then((parts) => {
        if (controller.signal.aborted) return;
        const datasets = parts.filter((part): part is Dataset => part !== null);
        const sources = [
          ...new Map(
            datasets
              .flatMap((part) => part.batch.sources)
              .map((source) => [source.source_id, source]),
          ).values(),
        ];
        const measurements = [
          ...new Map(
            datasets
              .flatMap((part) => part.batch.measurements)
              .map((measurement) => [measurement.measurement_id, measurement]),
          ).values(),
        ];
        if (sources.length === 0)
          throw new Error("No usable well coordinates in the historic files.");
        setHistoricData({
          name: "Bangladesh · historic",
          batch: { sources, measurements },
        });
        setHistoricState("ready");
      })
      .catch(() => {
        if (!controller.signal.aborted) setHistoricState("failed");
      });
    return () => {
      controller.abort();
    };
  }, [historicData, historyAttempt, effectiveMode]);

  const activeBatch =
    effectiveMode === "live"
      ? liveBatch
      : effectiveMode === "historic"
        ? (historicData?.batch ?? emptyBatch)
        : syntheticBatch;
  const activeName =
    effectiveMode === "live"
      ? "Live IndexedDB"
      : effectiveMode === "historic"
        ? (historicData?.name ?? "Bangladesh · historic")
        : "Synthetic preview";
  const engineSettings = useMemo<Settings>(
    () => ({ ...settings, radius }),
    [settings, radius],
  );
  const latest = useMemo(
    () => latestArsenic(activeBatch.measurements),
    [activeBatch.measurements],
  );
  const selected =
    activeBatch.sources.find((source) => source.source_id === selectedId) ??
    null;
  const selectedMeasurement = selected
    ? latest.get(selected.source_id)
    : undefined;
  const selectedTier = tierFor(selectedMeasurement?.normalized_ug_l);

  useEffect(() => {
    if (
      !selected ||
      !activeBatch.sources.some((source) => source.source_id === selectedId)
    ) {
      const firstAtRisk = activeBatch.sources.find((source) => {
        const reading = latest.get(source.source_id);
        return reading && reading.normalized_ug_l > settings.threshold;
      });
      setSelectedId(
        firstAtRisk?.source_id ?? activeBatch.sources[0]?.source_id ?? null,
      );
    }
  }, [activeBatch.sources, latest, selected, selectedId, settings.threshold]);

  const isHistoric = effectiveMode === "historic";
  const inspectionSettings = engineSettings;
  const alternatives = useMemo(() => {
    if (
      !selected ||
      !selectedMeasurement ||
      selectedMeasurement.normalized_ug_l <= settings.threshold ||
      isHistoric
    )
      return [];
    return findAlternatives(
      selected,
      activeBatch.sources,
      activeBatch.measurements,
      inspectionSettings,
    );
  }, [
    activeBatch.measurements,
    activeBatch.sources,
    inspectionSettings,
    isHistoric,
    selected,
    selectedMeasurement,
    settings.threshold,
  ]);

  const optimized = useMemo(() => {
    if (effectiveMode === "historic")
      return optimizeHistoricalSurvey(activeBatch, budget, engineSettings);
    return optimize(activeBatch, budget, engineSettings);
  }, [activeBatch, budget, effectiveMode, engineSettings]);

  const matches = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return activeBatch.sources.slice(0, 5);
    return activeBatch.sources
      .filter(
        (source) =>
          source.source_id.toLowerCase().includes(query) ||
          source.external_id.toLowerCase().includes(query),
      )
      .slice(0, 5);
  }, [activeBatch.sources, search]);

  const selectedCount = optimized.source_ids.length;
  const metrics = [
    {
      name: "Greedy",
      value: optimized.greedy,
      color: "#0d7768",
      detail: "balanced coverage",
    },
    {
      name: "Density",
      value: optimized.density,
      color: "#4778a7",
      detail: "highest nearby need",
    },
    {
      name: "Random mean",
      value: optimized.random_mean,
      color: "#a6aeb0",
      detail: "baseline sample",
    },
  ];
  const maxMetric = Math.max(1, ...metrics.map((metric) => metric.value));
  return (
    <section className="aq-map-page" aria-labelledby="aq-map-title">
      <div className="aq-map-heading">
        <div>
          <span className="aq-map-eyebrow">
            <Waves size={14} /> FIELD PLANNING
          </span>
          <h1 id="aq-map-title">Plan well testing.</h1>
          <p>
            Inspect verified arsenic readings, then compare how a limited
            testing budget could reach nearby demand.
          </p>
        </div>
        <div
          className={`aq-map-source-badge ${effectiveMode === "live" ? "is-live" : "is-preview"}`}
        >
          {effectiveMode === "live" ? (
            <Database size={15} />
          ) : (
            <Sparkles size={15} />
          )}
          <span>{activeName}</span>
        </div>
      </div>

      <div className="aq-map-toolbar">
        <div className="aq-map-legend" aria-label="Arsenic reading legend">
          <span>
            <i className="aq-dot low" /> ≤10 µg/L
          </span>
          <span>
            <i className="aq-dot moderate" /> &gt;10–≤50
          </span>
          <span>
            <i className="aq-dot high" /> &gt;50
          </span>
          <span>
            <i className="aq-dot unknown" /> No verified reading
          </span>
        </div>
        <div className="aq-map-controls">
          <label className="aq-control aq-dataset-control">
            <span>Dataset</span>
            <select
              aria-label="Map dataset"
              value={mode}
              onChange={(event) => setMode(event.target.value as DataMode)}
            >
              <option value="automatic">Automatic</option>
              <option value="live" disabled={liveBatch.sources.length === 0}>
                Live IndexedDB{" "}
                {liveBatch.sources.length
                  ? `· ${liveBatch.sources.length.toLocaleString()}`
                  : "· empty"}
              </option>
              {historicFiles.length > 0 && (
                <option value="historic">Bangladesh · historic</option>
              )}
              <option value="synthetic">Synthetic preview</option>
            </select>
          </label>
          <label className="aq-control">
            <span>
              <Crosshair size={13} /> Search radius
            </span>
            <select
              aria-label="Map radius"
              value={radius}
              onChange={(event) =>
                setRadius(Number(event.target.value) as Settings["radius"])
              }
            >
              {[50, 100, 200].map((value) => (
                <option key={value} value={value}>
                  {value} m
                </option>
              ))}
            </select>
          </label>
          <label className="aq-control aq-budget-control">
            <span>
              <SlidersHorizontal size={13} /> Testing budget <b>{budget}</b>
            </span>
            <input
              aria-label="Testing budget in wells"
              type="range"
              min="1"
              max="100"
              value={budget}
              onChange={(event) => setBudget(Number(event.target.value))}
            />
          </label>
        </div>
      </div>

      {effectiveMode === "synthetic" && (
        <div className="aq-map-notice" role="status">
          <Sparkles size={16} /> Synthetic preview · fictional wells and test
          values for interface exploration only. Nothing is saved to IndexedDB.
        </div>
      )}
      {isHistoric && (
        <div className="aq-map-notice aq-map-notice-warn" role="note">
          <AlertTriangle size={16} />{" "}
          <span>
            6,593 wells with a survey year marker · screens readings above 50 against sites at or below 10 µg/L. The overview also includes two wells without year markers. Access, current operation, and
            present-day water quality are not established. These survey counts
            are for geographic comparison only, not field assignments. Source:
            Jameel (2021), CC BY 4.0,{" "}
            <a
              href="https://doi.org/10.4211/hs.8e1373d87419447c945625af13f0a2ea"
              target="_blank"
              rel="noreferrer"
            >
              HydroShare dataset
            </a>
            .
          </span>
        </div>
      )}
      {isHistoric && historicState === "loading" && (
        <p className="aq-map-subtle" role="status">
          Loading historic survey files for offline map and comparison…
        </p>
      )}
      {isHistoric && historicState === "failed" && (
        <p className="aq-map-subtle" role="alert">
          The historic survey could not be loaded. Check that the bundled data
          files are available, then{" "}
          <button
            type="button"
            className="aq-inline-retry"
            onClick={() => {
              setHistoricData(null);
              setHistoricState("idle");
              setHistoryAttempt((attempt) => attempt + 1);
            }}
          >
            try again
          </button>
          .
        </p>
      )}
      {dbState === "unavailable" && effectiveMode !== "live" && (
        <div className="aq-map-subtle" role="status">
          Local saved records are unavailable in this browser session. Preview
          data remains available offline.
        </div>
      )}

      <div className="aq-map-layout">
        <div className="aq-map-main-column">
          <div className="aq-map-card aq-map-card-map">
            <div className="aq-map-card-topline">
              <div>
                <span className="aq-card-overline">WELL NETWORK</span>
                <strong>
                  {activeBatch.sources.length.toLocaleString()} sources
                </strong>
              </div>
            </div>
            <MapSurface
              sources={activeBatch.sources}
              readings={latest}
              threshold={settings.threshold}
              selectedId={selected?.source_id ?? null}
              onSelect={setSelectedId}
              focusSource={selected}
              alternatives={alternatives.slice(0, 4)}
            />
            <div className="aq-map-map-caption">
              <span>
                Pan and zoom to explore. Select a well marker to inspect its
                record.
              </span>
              {alternatives.length > 0 && (
                <span>Dashed lines show straight-line distances.</span>
              )}
            </div>
          </div>

          <div className="aq-map-card aq-optimizer-card">
            <div className="aq-optimizer-heading">
              <div>
                <span className="aq-card-overline">BUDGET COMPARISON</span>
                <h2>
                  {isHistoric
                    ? "Geographic opportunity"
                    : `Coverage for ${budget} ${budget === 1 ? "test" : "tests"}`}
                </h2>
                <p>
                  {isHistoric
                    ? `Survey locations within ${radius} m · access excluded`
                    : `Estimated demand locations reached within ${radius} m`}
                </p>
              </div>
              <div className="aq-optimizer-kpi">
                <strong>{selectedCount}</strong>
                <span>
                  {isHistoric ? "opportunity sites" : "candidate wells"}
                </span>
              </div>
            </div>
            <div
              className="aq-optimizer-chart"
              role="img"
              aria-label={
                isHistoric
                  ? `Geographic opportunity comparison. Greedy ${optimized.greedy}, density ${optimized.density}, random mean ${optimized.random_mean.toFixed(1)} survey locations.`
                  : `Estimated coverage comparison. Greedy ${optimized.greedy}, density ${optimized.density}, random mean ${optimized.random_mean.toFixed(1)} demand locations.`
              }
            >
              {metrics.map((metric) => (
                <div className="aq-chart-row" key={metric.name}>
                  <div className="aq-chart-label">
                    <span>{metric.name}</span>
                    <small>{metric.detail}</small>
                  </div>
                  <div className="aq-chart-track">
                    <i
                      style={{
                        width: `${Math.max(metric.value > 0 ? 4 : 0, (metric.value / maxMetric) * 100)}%`,
                        backgroundColor: metric.color,
                      }}
                    />
                  </div>
                  <strong>
                    {Number.isInteger(metric.value)
                      ? metric.value
                      : metric.value.toFixed(1)}
                  </strong>
                </div>
              ))}
            </div>
            <div className="aq-optimizer-footnote">
              <CircleHelp size={14} />{" "}
              {isHistoric
                ? "Historical demand proximity; source accessibility is intentionally excluded."
                : "Planning estimate from the selected local dataset; confirm access before any referral."}
            </div>
          </div>
        </div>

        <aside
          className="aq-map-side-column"
          aria-label="Well inspection and search"
        >
          <div className="aq-map-card aq-inspection-card" aria-live="polite">
            <div className="aq-inspection-head">
              <span className="aq-card-overline">WELL INSPECTION</span>
              {selected && (
                <span className={`aq-tier-chip ${selectedTier}`}>
                  {selectedTier === "unknown"
                    ? "Unverified"
                    : `${selectedTier} tier`}
                </span>
              )}
            </div>
            {selected ? (
              <>
                <h2>{selected.external_id}</h2>
                <p className="aq-source-id">
                  Source record · {selected.source_id}
                </p>
                <div className="aq-reading-block">
                  <span className="aq-reading-label">
                    <Activity size={14} /> Latest verified arsenic
                  </span>
                  {selectedMeasurement ? (
                    <div className="aq-reading-value">
                      <strong>{selectedMeasurement.normalized_ug_l}</strong>
                      <span>µg/L</span>
                    </div>
                  ) : (
                    <div className="aq-reading-empty">
                      <ShieldAlert size={18} />
                      <span>No verified result on file</span>
                    </div>
                  )}
                  {selectedMeasurement && (
                    <small>
                      {selectedMeasurement.collection_date.toLowerCase() ===
                      "unknown"
                        ? "Collection date unavailable"
                        : selectedMeasurement.collection_date}{" "}
                      · {selectedMeasurement.method.replace("_", " ")}
                    </small>
                  )}
                </div>
                <dl className="aq-source-facts">
                  <div>
                    <dt>Access</dt>
                    <dd>{accessLabel(selected)}</dd>
                  </div>
                  <div>
                    <dt>Operation</dt>
                    <dd>{selected.operational_status.replace("_", " ")}</dd>
                  </div>
                  <div>
                    <dt>Coordinates</dt>
                    <dd>
                      {selected.latitude.toFixed(5)},{" "}
                      {selected.longitude.toFixed(5)}
                    </dd>
                  </div>
                </dl>
                {selectedMeasurement &&
                selectedMeasurement.normalized_ug_l > settings.threshold &&
                !isHistoric ? (
                  <div className="aq-alternatives">
                    <div className="aq-alternatives-title">
                      <ShieldCheck size={15} />
                      <strong>Nearby lower-reading options</strong>
                    </div>
                    <p>
                      Verified results at or below {settings.threshold} µg/L,
                      within {radius} m straight-line distance. Confirm
                      permission and current operation locally.
                    </p>
                    {alternatives.length ? (
                      <ul>
                        {alternatives.slice(0, 4).map((item) => (
                          <li key={item.source.source_id}>
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedId(item.source.source_id)
                              }
                              aria-label={`Inspect alternative ${item.source.external_id}, ${Math.round(item.distance_m)} meters away`}
                            >
                              <span>
                                <b>{item.source.external_id}</b>
                                <small>
                                  {item.measurement.normalized_ug_l} µg/L ·{" "}
                                  {Math.round(item.distance_m)} m
                                </small>
                              </span>
                              <ChevronRight size={16} />
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <div className="aq-no-alternative">
                        <AlertTriangle size={15} /> No verified lower-reading
                        option in this radius.
                      </div>
                    )}
                  </div>
                ) : selectedMeasurement ? (
                  <div className="aq-clear-note">
                    <ShieldCheck size={15} />{" "}
                    {isHistoric
                      ? "Historical survey reading only; not a current water safety classification."
                      : `At or below the selected ${settings.threshold} µg/L threshold.`}
                  </div>
                ) : (
                  <div className="aq-clear-note aq-note-neutral">
                    <ShieldAlert size={15} /> Unverified points are not
                    classified as safe.
                  </div>
                )}
              </>
            ) : (
              <div className="aq-inspection-empty">
                <MapPin size={22} />
                <h2>Select a well</h2>
                <p>
                  Choose a marker or search the local source index to inspect a
                  reading.
                </p>
              </div>
            )}
          </div>

          <div className="aq-map-card aq-locate-card">
            <label className="aq-card-overline" htmlFor="aq-well-search">
              QUICK LOCATE
            </label>
            <div className="aq-search-box">
              <Search size={16} />
              <input
                id="aq-well-search"
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Source ID or well ID"
                autoComplete="off"
              />
            </div>
            <div className="aq-locate-list" aria-label="Matching wells">
              {matches.length ? (
                matches.map((source) => {
                  const reading = latest.get(source.source_id);
                  const tier = tierFor(reading?.normalized_ug_l);
                  return (
                    <button
                      type="button"
                      key={source.source_id}
                      className={
                        selectedId === source.source_id ? "is-selected" : ""
                      }
                      onClick={() => setSelectedId(source.source_id)}
                    >
                      <i className={`aq-dot ${tier}`} />
                      <span>
                        <b>{source.external_id}</b>
                        <small>
                          {reading
                            ? `${reading.normalized_ug_l} µg/L`
                            : "No verified reading"}
                        </small>
                      </span>
                      {selectedId === source.source_id ? (
                        <Check size={15} />
                      ) : (
                        <LocateFixed size={15} />
                      )}
                    </button>
                  );
                })
              ) : (
                <p className="aq-empty-search">No matching source IDs.</p>
              )}
            </div>
            <div className="aq-locate-foot">
              <span>
                {activeBatch.sources.length.toLocaleString()} records in index
              </span>
              <span>Keyboard accessible</span>
            </div>
          </div>
        </aside>
      </div>

      <div className="aq-map-footer-note">
        <ShieldAlert size={15} /> Preview only. This screen supports planning
        and review; it does not confirm water safety or authorize a field
        recommendation.
        {effectiveMode === "live" && (
          <span>
            <ArrowUpRight size={13} /> Local records refresh automatically
          </span>
        )}
        {effectiveMode === "synthetic" && (
          <span>
            <ArrowDownRight size={13} /> No database writes
          </span>
        )}
      </div>
    </section>
  );
}
