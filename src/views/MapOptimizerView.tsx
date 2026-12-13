import { useEffect, useMemo, useState } from "react";
import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Search,
  X,
  MapPin,
} from "lucide-react";
import type { Settings } from "../types/aquifer";
import { useWorkspace } from "../data/workspace";
import {
  MAP_DATASETS,
  loadMapDataset,
  type LoadedDataset,
  type MapDatasetId,
} from "../data/registry";
import {
  accessible,
  classifyAtThreshold,
  evaluateEvidence,
  freshnessDaysFrom,
  hasRoutingCoordinates,
  isDemoSource,
  isHistoricalSource,
  isLowerArsenicEvidence,
  latest,
  stale,
  type ThresholdClassification,
} from "../engine/spatial";
import { optimize } from "../engine/greedyCoverage";
import { csv } from "../components/export";
import { SurveyMap } from "../components/SurveyMap";

export type Well = {
  id: string;
  place: string;
  value: number;
  lat: number;
  lng: number;
  rank?: number;
  classification?: ThresholdClassification;
  displayValue?: string;
};

type ExplorerMode = MapDatasetId | "local";

const fmt = (n: number) => n.toLocaleString("en-US");
const pageSize = 30;

function parseInitialMode(): { mode: ExplorerMode; wellId: string } {
  const parts = location.hash.split("/");
  const second = parts[1] || "";
  if (MAP_DATASETS.some((d) => d.id === second)) {
    return { mode: second as MapDatasetId, wellId: parts[2] || "" };
  }
  return { mode: "bd-araihazar", wellId: second };
}

export default function MapView({
  settings,
  budget,
  set,
}: {
  settings: Settings;
  budget: number;
  set: (n: number) => void;
}) {
  const local = useWorkspace();
  const initial = useMemo(parseInitialMode, []);
  const [mode, choose] = useState<ExplorerMode>(initial.mode);
  const [selected, pick] = useState(initial.wellId);
  const [priorityOnly, restrict] = useState(false);
  const [query, search] = useState("");
  const [scope, filter] = useState("all");
  const [order, sort] = useState("rank");
  const [page, go] = useState(0);

  const [loaded, setLoaded] = useState<LoadedDataset | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    const syncHash = () => {
      if (!location.hash.startsWith("#map")) return;
      const parts = location.hash.split("/");
      const second = parts[1] || "";
      if (MAP_DATASETS.some((d) => d.id === second)) {
        choose(second as MapDatasetId);
        pick(parts[2] || "");
      } else if (second) {
        pick(second);
      }
    };
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, []);

  const isLocal = mode === "local";

  useEffect(() => {
    if (isLocal) {
      setLoaded(null);
      setLoadError("");
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadError("");
    loadMapDataset(mode)
      .then((ds) => {
        if (!cancelled) {
          setLoaded(ds);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLoaded(null);
          setLoadError(
            `Failed to load dataset "${mode}": ${String(err instanceof Error ? err.message : err)}. No synthetic fallback was substituted.`,
          );
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [mode, isLocal]);

  const descriptor = isLocal ? null : loaded?.descriptor ?? null;
  const supportsOptimization =
    isLocal || (descriptor?.supportedModes.includes("spatial_optimization") ?? false);
  const demand =
    priorityOnly && settings.threshold === 10 ? 50 : settings.threshold;
  const freshnessDays = freshnessDaysFrom(settings);

  const batch = useMemo(() => {
    if (!isLocal) {
      return loaded?.batch ?? { sources: [], measurements: [] };
    }
    // Strictly isolate fictional DEMO- records from local operational imports.
    const realSources = local.sources.filter((s) => !isDemoSource(s));
    const realIds = new Set(realSources.map((s) => s.source_id));
    return {
      sources: realSources,
      measurements: local.measurements.filter((m) => realIds.has(m.source_id)),
    };
  }, [isLocal, loaded, local]);

  const levels = useMemo(
    () => latest(batch.measurements, settings.threshold),
    [batch, settings.threshold],
  );

  const { result, optMs } = useMemo(() => {
    if (!supportsOptimization || !batch.sources.length) {
      return {
        result: { source_ids: [] as string[], greedy: 0, density: 0, random_mean: 0 },
        optMs: 0,
      };
    }
    const t0 = performance.now();
    const res = optimize(batch, budget, settings, {
      demandThreshold: demand,
      mode: isLocal ? "pending_screening" : "historical",
    });
    return { result: res, optMs: performance.now() - t0 };
  }, [supportsOptimization, batch, budget, settings, demand, isLocal]);

  const operationalEligibleCount = useMemo(() => {
    if (!isLocal || !batch.sources.length) return 0;
    const evMap = evaluateEvidence(batch.measurements, settings.threshold);
    return batch.sources.filter(
      (s) =>
        !isDemoSource(s) &&
        !isHistoricalSource(s) &&
        accessible(s) &&
        hasRoutingCoordinates(s, false) &&
        isLowerArsenicEvidence(evMap.get(s.source_id), settings),
    ).length;
  }, [isLocal, batch, settings]);

  const sourceMap = useMemo(
    () => new Map(batch.sources.map((s) => [s.source_id, s])),
    [batch.sources],
  );

  const rows = useMemo<Well[]>(() => {
    const rankMap = new Map(result.source_ids.map((id, i) => [id, i + 1]));
    return batch.sources
      .filter((s) => levels.has(s.source_id))
      .map((s) => {
        const meta = loaded?.metaById.get(s.source_id);
        const m = levels.get(s.source_id)!;
        const classification = classifyAtThreshold(m, settings.threshold);
        const isCensored = m.censored === true || meta?.censored === true;
        const dl = m.detection_limit_ug_l;
        const numericVal = Number.isFinite(m.normalized_ug_l)
          ? m.normalized_ug_l
          : typeof dl === "number" && Number.isFinite(dl)
            ? dl
            : -1;
        const displayValue = isCensored
          ? typeof dl === "number" && Number.isFinite(dl)
            ? `<${dl}`
            : m.qualifier || "ND"
          : String(m.normalized_ug_l);
        return {
          id: s.source_id,
          place: isLocal
            ? s.namespace
              ? `${s.namespace} · ${s.country}`
              : s.country !== "unknown"
                ? s.country
                : ""
            : meta?.place || "",
          lat: s.latitude,
          lng: s.longitude,
          value: classification === "exceeds" ? numericVal : Math.min(numericVal, settings.threshold),
          rank: rankMap.get(s.source_id),
          classification,
          displayValue,
        };
      })
      .sort(
        (a, b) =>
          (a.rank ?? Infinity) - (b.rank ?? Infinity) || b.value - a.value,
      );
  }, [batch, isLocal, loaded, levels, result, settings.threshold]);

  const regionalSummary = useMemo(() => {
    if (supportsOptimization || !rows.length) return [];
    const groups = new Map<
      string,
      { name: string; total: number; above: number; indeterminate: number }
    >();
    for (const r of rows) {
      const name = r.place || "Unrecorded";
      const entry = groups.get(name) ?? {
        name,
        total: 0,
        above: 0,
        indeterminate: 0,
      };
      entry.total++;
      if (r.classification === "exceeds") entry.above++;
      else if (r.classification === "indeterminate") entry.indeterminate++;
      groups.set(name, entry);
    }
    return [...groups.values()].sort(
      (a, b) => b.above - a.above || b.above / Math.max(1, b.total - b.indeterminate) - a.above / Math.max(1, a.total - a.indeterminate),
    );
  }, [supportsOptimization, rows]);

  const chosen = rows.find((r) => r.id === selected);
  const chosenSource = chosen ? sourceMap.get(chosen.id) : undefined;
  const chosenMeta = chosen && !isLocal ? loaded?.metaById.get(chosen.id) : undefined;
  const chosenReading = chosen ? levels.get(chosen.id) : undefined;
  const above = rows.filter((r) => r.classification === "exceeds").length;
  const indeterminateCount = rows.filter(
    (r) => r.classification === "indeterminate",
  ).length;
  const atOrBelow = rows.length - above - indeterminateCount;
  const determinateTotal = rows.length - indeterminateCount;

  const matches = useMemo(() => {
    const text = query.toLowerCase().trim();
    const list = rows.filter((r) => {
      const sampleName = !isLocal ? loaded?.metaById.get(r.id)?.sampleName ?? "" : "";
      const textHit =
        !text ||
        (r.id + " " + r.place + " " + sampleName).toLowerCase().includes(text);
      if (!textHit) return false;
      if (scope === "all") return true;
      if (scope === "plan") return !!r.rank;
      if (scope === "above") return r.classification === "exceeds";
      return r.classification === "at_or_below";
    });
    if (order !== "rank") {
      list.sort((a, b) =>
        order === "asc" ? a.value - b.value : b.value - a.value,
      );
    }
    return list;
  }, [rows, scope, query, order, settings.threshold, isLocal, loaded]);

  const current = Math.min(
    page,
    Math.max(0, Math.ceil(matches.length / pageSize) - 1),
  );
  const offset = current * pageSize;
  const plan = rows.filter((r) => r.rank);

  return (
    <div className="explorer">
      <section className="register">
        <div className="regHead">
          <h1>Well register</h1>
          <span>{loading ? "…" : fmt(rows.length)}</span>
        </div>
        <label className="lookup">
          <Search size={16} />
          <input
            placeholder="Search ID, sample, or place"
            aria-label="Search ID, sample, or place"
            value={query}
            onChange={(e) => {
              search(e.target.value);
              go(0);
            }}
          />
          {query && (
            <button aria-label="Clear search" onClick={() => search("")}>
              <X size={15} />
            </button>
          )}
        </label>
        <div className="filters">
          {[
            ["all", "All"],
            ["above", "Above"],
            ["below", "At or below"],
            ...(supportsOptimization ? [["plan", "Candidates"]] : []),
          ].map(([key, label]) => (
            <button
              key={key}
              aria-pressed={scope === key}
              onClick={() => {
                filter(key);
                go(0);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="columns">
          <span>Record / locality</span>
          <button
            onClick={() => {
              sort(
                order === "desc" ? "asc" : order === "asc" ? "rank" : "desc",
              );
              go(0);
            }}
          >
            As (µg/L){" "}
            {order === "rank" ? (
              <ArrowUpDown size={12} />
            ) : order === "desc" ? (
              "↓"
            ) : (
              "↑"
            )}
          </button>
        </div>
        <div className="records" key={current + query + scope + order + mode}>
          {loading && <p>Loading dataset…</p>}
          {!loading &&
            matches.slice(offset, offset + pageSize).map((r) => {
              const meta = !isLocal ? loaded?.metaById.get(r.id) : undefined;
              return (
                <button
                  key={r.id}
                  aria-pressed={selected === r.id}
                  onClick={() => pick(r.id)}
                >
                  <span>
                    <b>{r.id}</b>
                    {r.rank && <small>#{r.rank}</small>}
                    <em>
                      {meta?.sampleName
                        ? `${meta.sampleName} · ${r.place}`
                        : r.place || levels.get(r.id)?.collection_date}
                    </em>
                  </span>
                  <span>
                    {r.displayValue ?? r.value}
                    <i
                      className={
                        r.classification === "exceeds" ? "exceed" : ""
                      }
                    />
                  </span>
                </button>
              );
            })}
          {!loading && !matches.length && (
            <p>
              {loadError
                ? loadError
                : rows.length
                  ? "No matching records. Try another ID or filter."
                  : "No local imported wells yet (fictional demo records are isolated in Replay)."}
            </p>
          )}
        </div>
        <footer>
          {matches.length ? fmt(offset + 1) : 0}–
          {fmt(Math.min(matches.length, offset + pageSize))} of{" "}
          {fmt(matches.length)}
          <button
            aria-label="Previous wells"
            disabled={!current}
            onClick={() => go(current - 1)}
          >
            <ChevronLeft />
          </button>
          <button
            aria-label="Next wells"
            disabled={offset + pageSize >= matches.length}
            onClick={() => go(current + 1)}
          >
            <ChevronRight />
          </button>
        </footer>
      </section>
      <section className="surface">
        <div className="dataset">
          <MapPin size={17} />
          <select
            aria-label="Dataset"
            value={mode}
            onChange={(e) => {
              choose(e.target.value as ExplorerMode);
              pick("");
              search("");
              filter("all");
              go(0);
            }}
          >
            {MAP_DATASETS.map((d) => (
              <option key={d.id} value={d.id}>
                {d.shortName} ({fmt(d.recordCount)} ·{" "}
                {d.method === "field_kit"
                  ? "Field kit"
                  : d.category === "global_pixel_synthesis"
                    ? "1 km² pixels"
                    : d.category === "public_supply_monitoring"
                      ? "Public supply"
                      : d.category === "regional_monitoring"
                        ? "Monitoring"
                        : "Lab"}
                )
              </option>
            ))}
            <option value="local">Local imports (Pending review)</option>
          </select>
          <span>
            {isLocal
              ? "Local imports · Demo excluded · Pending verification"
              : descriptor
                ? `${descriptor.categoryLabel} · ${descriptor.license}`
                : "Loading…"}
          </span>
        </div>
        {loadError ? (
          <div className="notice" role="alert" style={{ margin: 16 }}>
            {loadError}
          </div>
        ) : (
          <SurveyMap
            rows={rows}
            selected={chosen}
            threshold={settings.threshold}
            pick={pick}
            history={!isLocal}
            radius={supportsOptimization ? settings.radius : undefined}
            creditText={
              descriptor
                ? `${descriptor.shortName} · ${descriptor.license}`
                : undefined
            }
            creditUrl={descriptor?.provenanceUrl}
          />
        )}
        <div className="keyline">
          <span>
            <i className="exceed" />
            Above {settings.threshold} <b>{fmt(above)}</b>
          </span>
          <span>
            <i />≤ {settings.threshold} µg/L <b>{fmt(atOrBelow)}</b>
          </span>
          {indeterminateCount > 0 && (
            <span>
              Indeterminate (ND &gt; {settings.threshold} or no DL){" "}
              <b>{fmt(indeterminateCount)}</b>
            </span>
          )}
          {supportsOptimization && (
            <span>
              <i className="planned" />
              Retest candidates <b>{plan.length}</b>
            </span>
          )}
          {!isLocal && loaded && (
            <span style={{ marginLeft: "auto", fontSize: 12, opacity: 0.78 }}>
              Load {Math.round(loaded.loadMs)} ms
              {supportsOptimization ? ` · Opt ${Math.round(optMs)} ms` : ""}
            </span>
          )}
        </div>
      </section>
      <aside className="planner">
        {chosen && (
          <section className="detail">
            <button aria-label="Close well details" onClick={() => pick("")}>
              <X size={16} />
            </button>
            <h2>{chosen.id}</h2>
            <p>
              {chosenMeta?.sampleName ? `Sample ${chosenMeta.sampleName} · ` : ""}
              {chosen.place || "Local import"} ·{" "}
              {chosenMeta?.censored ? "<DL (censored)" : `${chosen.value} µg/L`}
            </p>
            <code>
              {chosen.lat.toFixed(5)}, {chosen.lng.toFixed(5)}
            </code>
            <p>
              Method:{" "}
              <strong>
                {chosenReading?.method === "field_kit"
                  ? "Field-kit screening bin (not lab assay)"
                  : chosenReading?.method === "lab"
                    ? "Laboratory assay"
                    : chosenReading?.method || "Unknown"}
              </strong>
              {chosenReading?.method === "field_kit" && chosen.value === 0
                ? " · 0 µg/L bin does not prove absence of arsenic"
                : ""}
            </p>
            {chosenMeta?.secondary && <p>{chosenMeta.secondary}</p>}
            <p>
              {!isLocal
                ? `Historical · Date: ${chosenMeta?.collectionDate || "Unavailable"}`
                : `${chosenReading?.collection_date || "Undated"} · ${chosenReading?.verification_status === "verified" ? "Verified" : "Pending review"}`}{" "}
              · Access: {chosenSource?.sharing_status ?? "unknown"}
            </p>
            {isLocal && (
              <details>
                <summary>Measurement history</summary>
                {batch.measurements
                  .filter((m) => m.source_id === chosen.id)
                  .sort((a, b) =>
                    b.collection_date.localeCompare(a.collection_date),
                  )
                  .map((m) => (
                    <p key={m.measurement_id}>
                      {m.collection_date || "Undated"} · {m.normalized_ug_l}{" "}
                      µg/L ({m.method}, {m.verification_status})
                      {stale(m.collection_date, Date.now(), freshnessDays)
                        ? " · Retest needed"
                        : ""}
                    </p>
                  ))}
              </details>
            )}
          </section>
        )}

        {supportsOptimization ? (
          <>
            <h2>
              {isLocal
                ? "Pending-measurement screening"
                : "Inspection screening"}
            </h2>
            {isLocal && (
              <p className="notice" style={{ fontSize: 12, marginBottom: 8 }}>
                <strong>Pending screening ≠ operational eligibility:</strong>{" "}
                Local imports remain <code>pending_review</code> with unverified
                access. Operationally eligible wells right now:{" "}
                <strong>{operationalEligibleCount}</strong> of {rows.length}.
              </p>
            )}
            {descriptor?.method === "field_kit" && (
              <p className="notice" style={{ fontSize: 12, marginBottom: 8 }}>
                <strong>Field-kit screening data:</strong> ITS Arsenic Econo
                Quick categorical bins (not continuous lab results). Recorded 0
                µg/L is not proven absence.
              </p>
            )}
            <label>
              Inspection budget
              <select
                aria-label="Budget"
                value={budget}
                onChange={(e) => set(+e.target.value)}
              >
                {[5, 10, 20, 50, 100].map((n) => (
                  <option key={n} value={n}>
                    {n} sites
                  </option>
                ))}
              </select>
            </label>
            {settings.threshold === 10 && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={priorityOnly}
                  onChange={(e) => restrict(e.target.checked)}
                />
                Prioritize readings above 50 µg/L
              </label>
            )}
            <section className="coverage">
              <h3>Geographic screening coverage</h3>
              <strong>{fmt(result.greedy)}</strong> well records
              <p>
                Distinct records above {demand} µg/L within {settings.radius} m
                straight-line of a candidate retest site (≤ {settings.threshold}{" "}
                µg/L).
              </p>
              {Object.entries({
                "Greedy coverage": result.greedy,
                "Highest density": result.density,
                "Random mean": +result.random_mean.toFixed(1),
              }).map(([k, n]) => (
                <div key={k}>
                  {k}
                  <b>{n}</b>
                  <div>
                    <div
                      style={{
                        width:
                          (n / Math.max(1, result.greedy, result.density)) *
                            100 +
                          "%",
                      }}
                    />
                  </div>
                </div>
              ))}
            </section>
            <button
              className="export"
              disabled={!plan.length}
              onClick={() =>
                csv(
                  `inspections-${mode}`,
                  plan.map((r) => {
                    const src = sourceMap.get(r.id);
                    const m = levels.get(r.id);
                    return {
                      data_scope: isLocal ? "operational_pending" : "historical",
                      dataset_id: mode,
                      method: m?.method ?? "unknown",
                      rank: r.rank,
                      id: r.id,
                      external_id: src?.external_id ?? r.id,
                      locality: r.place,
                      latitude: r.lat,
                      longitude: r.lng,
                      arsenic_ug_l: r.value,
                      threshold_ug_l: settings.threshold,
                      demand_cutoff_ug_l: demand,
                      straight_line_radius_m: settings.radius,
                      verification_status: isLocal
                        ? (m?.verification_status ?? "pending_review")
                        : "historical_unverified",
                      access_status: src?.sharing_status ?? "unknown",
                      action: "Verify access and retest before operational use",
                      provenance:
                        descriptor?.citation ??
                        src?.provenance ??
                        "Local browser import",
                      license: descriptor?.license ?? "Local user data",
                    };
                  }),
                )
              }
            >
              <Download size={16} />
              Export plan CSV
            </button>
            <p>
              Verify access and retest before use. Straight-line proximity does
              not measure walking distance or establish drinking-water safety.
            </p>
          </>
        ) : (
          <>
            <h2>
              {descriptor?.category === "global_pixel_synthesis"
                ? "Global pixel synthesis"
                : descriptor?.category === "public_supply_monitoring"
                  ? "Public-supply & GAMA trends"
                  : "Regional monitoring analysis"}
            </h2>
            <p className="notice" style={{ fontSize: 13 }}>
              <strong>Neighborhood switching disabled:</strong>{" "}
              {descriptor?.disabledOptimizationReason}
            </p>
            {descriptor?.temporalSummary && (
              <section className="coverage" style={{ marginBottom: 10 }}>
                <h3>Temporal threshold crossings</h3>
                <p style={{ fontSize: 12, margin: "4px 0" }}>
                  <strong>
                    {fmt(descriptor.temporalSummary.multiDateWells)}
                  </strong>{" "}
                  repeatedly sampled wells (
                  {fmt(descriptor.temporalSummary.totalMeasurements)} lab
                  tests):{" "}
                  <strong>
                    {fmt(
                      (settings.threshold === 50
                        ? descriptor.temporalSummary.crossings50
                        : descriptor.temporalSummary.crossings10
                      ).any_consecutive,
                    )}
                  </strong>{" "}
                  wells crossed {settings.threshold} µg/L across consecutive
                  tests (
                  {fmt(
                    (settings.threshold === 50
                      ? descriptor.temporalSummary.crossings50
                      : descriptor.temporalSummary.crossings10
                    ).first_to_last_up,
                  )}{" "}
                  net upward /{" "}
                  {fmt(
                    (settings.threshold === 50
                      ? descriptor.temporalSummary.crossings50
                      : descriptor.temporalSummary.crossings10
                    ).first_to_last_down,
                  )}{" "}
                  net downward).
                </p>
                {descriptor.temporalSummary.annualTrends && (
                  <details style={{ fontSize: 12, marginTop: 6 }}>
                    <summary>
                      Annual Municipal raw-water trend (2010–2019)
                    </summary>
                    <table style={{ width: "100%", fontSize: 11, marginTop: 4 }}>
                      <thead>
                        <tr>
                          <th style={{ textAlign: "left" }}>Year</th>
                          <th style={{ textAlign: "right" }}>Tested</th>
                          <th style={{ textAlign: "right" }}>&gt;10</th>
                          <th style={{ textAlign: "right" }}>%</th>
                        </tr>
                      </thead>
                      <tbody>
                        {descriptor.temporalSummary.annualTrends.map((y) => (
                          <tr key={y.year}>
                            <td>{y.year}</td>
                            <td style={{ textAlign: "right" }}>
                              {fmt(y.municipal_wells_tested)}
                            </td>
                            <td style={{ textAlign: "right" }}>{y.above_10}</td>
                            <td style={{ textAlign: "right" }}>
                              {y.pct_above_10.toFixed(1)}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </details>
                )}
              </section>
            )}
            <section className="coverage">
              <h3>
                {descriptor?.regionLabel || "Region"} exceedance summary (
                {regionalSummary.length}{" "}
                {((descriptor?.regionLabel || "region").toLowerCase() === "county"
                  ? "counties"
                  : `${(descriptor?.regionLabel || "region").toLowerCase()}s`)}
                )
              </h3>
              <p>
                {descriptor?.category === "global_pixel_synthesis"
                  ? "1 km² pixels"
                  : "Determinate wells"}{" "}
                above {settings.threshold} µg/L:{" "}
                <strong>
                  {fmt(above)} / {fmt(determinateTotal)} (
                  {determinateTotal
                    ? ((100 * above) / determinateTotal).toFixed(1)
                    : "0.0"}
                  %)
                </strong>
                {indeterminateCount > 0
                  ? ` · ${fmt(indeterminateCount)} indeterminate non-detect(s) excluded from denominator.`
                  : "."}
              </p>
              <div style={{ maxHeight: 240, overflowY: "auto", marginTop: 8 }}>
                <table style={{ width: "100%", fontSize: 12 }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: "left" }}>
                        {descriptor?.regionLabel || "Region"}
                      </th>
                      <th style={{ textAlign: "right" }}>n</th>
                      <th style={{ textAlign: "right" }}>&gt;{settings.threshold}</th>
                      <th style={{ textAlign: "right" }}>%</th>
                    </tr>
                  </thead>
                  <tbody>
                    {regionalSummary.map((d) => (
                      <tr key={d.name}>
                        <td>{d.name}</td>
                        <td style={{ textAlign: "right" }}>{fmt(d.total)}</td>
                        <td style={{ textAlign: "right" }}>{fmt(d.above)}</td>
                        <td style={{ textAlign: "right" }}>
                          {d.total - d.indeterminate
                            ? (
                                (100 * d.above) /
                                (d.total - d.indeterminate)
                              ).toFixed(1)
                            : "—"}
                          %
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
            <button
              className="export"
              disabled={!regionalSummary.length}
              onClick={() =>
                csv(
                  `regional-summary-${mode}`,
                  regionalSummary.map((d) => ({
                    data_scope: descriptor?.category ?? "historical_regional",
                    dataset_id: mode,
                    region: d.name,
                    records: d.total,
                    above_threshold: d.above,
                    threshold_ug_l: settings.threshold,
                    exceedance_pct: ((100 * d.above) / d.total).toFixed(1),
                    provenance: descriptor?.citation ?? "",
                    license: descriptor?.license ?? "",
                  })),
                )
              }
            >
              <Download size={16} />
              Export {descriptor?.regionLabel?.toLowerCase() || "region"} summary CSV
            </button>
          </>
        )}
        {descriptor && (
          <details style={{ marginTop: 10, fontSize: 12 }}>
            <summary>Dataset provenance & limitations</summary>
            <p>{descriptor.citation}</p>
            <p>
              <strong>Instrument:</strong> {descriptor.instrument}
            </p>
            <p>
              <strong>Dates:</strong> {descriptor.collectionDatePrecision}
            </p>
            <p>
              <strong>Geography:</strong> {descriptor.geographicPrecision}
            </p>
            <ul>
              {descriptor.limitations.map((lim) => (
                <li key={lim}>{lim}</li>
              ))}
            </ul>
          </details>
        )}
      </aside>
    </div>
  );
}
