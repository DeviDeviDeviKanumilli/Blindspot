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
import { HISTORICAL_PROVENANCE, historical, useWorkspace } from "../data/workspace";
import {
  freshnessDaysFrom,
  isDemoSource,
  latest,
  stale,
} from "../engine/spatial";
import { optimize } from "../engine/greedyCoverage";
import { csv } from "../components/export";
import { SurveyMap } from "../components/SurveyMap";
import villages from "../data/villages.json";

export type Well = {
  id: string;
  place: string;
  value: number;
  lat: number;
  lng: number;
  rank?: number;
};

const names: Record<string, string> = villages;
const fmt = (n: number) => n.toLocaleString("en-US");
const pageSize = 30;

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
  const [mode, choose] = useState("Araihazar"),
    [selected, pick] = useState(location.hash.split("/")[1] || ""),
    [priorityOnly, restrict] = useState(false);
  const [query, search] = useState(""),
    [scope, filter] = useState("all"),
    [order, sort] = useState("rank"),
    [page, go] = useState(0);

  useEffect(() => {
    const syncHash = () => {
      const target = location.hash.split("/")[1];
      if (target) pick(target);
    };
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, []);

  const history = mode === "Araihazar";
  const demand = priorityOnly && settings.threshold === 10 ? 50 : settings.threshold;
  const freshnessDays = freshnessDaysFrom(settings);

  const batch = useMemo(() => {
    if (history) return historical;
    // Strictly isolate fictional DEMO- records from local operational imports.
    const realSources = local.sources.filter((s) => !isDemoSource(s));
    const realIds = new Set(realSources.map((s) => s.source_id));
    return {
      sources: realSources,
      measurements: local.measurements.filter((m) => realIds.has(m.source_id)),
    };
  }, [history, local]);

  const levels = useMemo(
    () => latest(batch.measurements, settings.threshold),
    [batch, settings.threshold],
  );

  const result = useMemo(
    () =>
      optimize(batch, budget, settings, {
        demandThreshold: demand,
        mode: "historical",
      }),
    [batch, budget, settings, demand],
  );

  const sourceMap = useMemo(
    () => new Map(batch.sources.map((s) => [s.source_id, s])),
    [batch.sources],
  );

  const rows = useMemo(
    () =>
      batch.sources
        .filter((s) => levels.has(s.source_id))
        .map((s) => {
          const i = result.source_ids.indexOf(s.source_id);
          return {
            id: s.source_id,
            place: history
              ? names[s.source_id] || ""
              : s.namespace
                ? `${s.namespace} · ${s.country}`
                : s.country !== "unknown"
                  ? s.country
                  : "",
            lat: s.latitude,
            lng: s.longitude,
            value: levels.get(s.source_id)!.normalized_ug_l,
            rank: i >= 0 ? i + 1 : undefined,
          };
        })
        .sort(
          (a, b) =>
            (a.rank ?? Infinity) - (b.rank ?? Infinity) || b.value - a.value,
        ),
    [batch, history, levels, result],
  );

  const chosen = rows.find((r) => r.id === selected);
  const chosenSource = chosen ? sourceMap.get(chosen.id) : undefined;
  const above = rows.filter((r) => r.value > settings.threshold).length;

  const matches = useMemo(() => {
    const text = query.toLowerCase().trim();
    const list = rows.filter(
      (r) =>
        (r.id + " " + r.place).toLowerCase().includes(text) &&
        (scope === "all" ||
          (scope === "plan"
            ? !!r.rank
            : scope === "above"
              ? r.value > settings.threshold
              : r.value <= settings.threshold)),
    );
    if (order !== "rank")
      list.sort((a, b) =>
        order === "asc" ? a.value - b.value : b.value - a.value,
      );
    return list;
  }, [rows, scope, query, order, settings.threshold]);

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
          <span>{fmt(rows.length)}</span>
        </div>
        <label className="lookup">
          <Search size={16} />
          <input
            placeholder="Search well ID or village"
            aria-label="Search well ID or village"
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
            ["all", "All wells"],
            ["above", "Above"],
            ["below", "At or below"],
            ["plan", "Candidates"],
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
          <span>Well / village</span>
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
          {matches.slice(offset, offset + pageSize).map((r) => (
            <button
              key={r.id}
              aria-pressed={selected === r.id}
              onClick={() => pick(r.id)}
            >
              <span>
                <b>{r.id}</b>
                {r.rank && <small>#{r.rank}</small>}
                <em>{r.place || levels.get(r.id)?.collection_date}</em>
              </span>
              <span>
                {r.value}
                <i className={r.value > settings.threshold ? "exceed" : ""} />
              </span>
            </button>
          ))}
          {!matches.length && (
            <p>
              {rows.length
                ? "No matching wells. Try another ID or filter."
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
              choose(e.target.value);
              pick("");
              search("");
              filter("all");
              go(0);
            }}
          >
            <option value="Araihazar">Araihazar, Bangladesh (Historical)</option>
            <option value="Local imports">Local imports (Pending review)</option>
          </select>
          <span>
            {history
              ? "Historical survey · No current dates or access"
              : "Local imports · Demo excluded · Pending verification"}
          </span>
        </div>
        <SurveyMap
          rows={rows}
          selected={chosen}
          threshold={settings.threshold}
          pick={pick}
          history={history}
          radius={settings.radius}
        />
        <div className="keyline">
          <span>
            <i className="exceed" />
            Above {settings.threshold} <b>{fmt(above)}</b>
          </span>
          <span>
            <i />≤ {settings.threshold} µg/L <b>{fmt(rows.length - above)}</b>
          </span>
          <span>
            <i className="planned" />
            Retest candidates <b>{plan.length}</b>
          </span>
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
              {chosen.place || "Local import"} · {chosen.value} µg/L
            </p>
            <code>
              {chosen.lat.toFixed(5)}, {chosen.lng.toFixed(5)}
            </code>
            <p>
              {history
                ? "Historical reading · Collection date unavailable"
                : `${levels.get(chosen.id)?.collection_date || "Undated"} · ${levels.get(chosen.id)?.verification_status === "verified" ? "Verified" : "Pending review"}`}{" "}
              · Access: {chosenSource?.sharing_status ?? "unknown"}
            </p>
            {!history && (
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
        <h2>Inspection screening</h2>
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
          <strong>{fmt(result.greedy)}</strong> well locations
          <p>
            Distinct well locations above {demand} µg/L within{" "}
            {settings.radius} m straight-line of a candidate retest site (≤{" "}
            {settings.threshold} µg/L).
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
                      (n / Math.max(1, result.greedy, result.density)) * 100 +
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
              history ? "inspections-historical" : "inspections-local",
              plan.map((r) => {
                const src = sourceMap.get(r.id);
                const m = levels.get(r.id);
                return {
                  data_scope: history ? "historical" : "operational_pending",
                  dataset: mode,
                  rank: r.rank,
                  id: r.id,
                  village_or_region: r.place,
                  latitude: r.lat,
                  longitude: r.lng,
                  arsenic_ug_l: r.value,
                  threshold_ug_l: settings.threshold,
                  demand_cutoff_ug_l: demand,
                  straight_line_radius_m: settings.radius,
                  verification_status: history
                    ? "historical_unverified"
                    : (m?.verification_status ?? "pending_review"),
                  access_status: src?.sharing_status ?? "unknown",
                  action: "Verify access and retest before operational use",
                  provenance: history
                    ? HISTORICAL_PROVENANCE
                    : (src?.provenance ?? "Local browser import"),
                };
              }),
            )
          }
        >
          <Download size={16} />
          Export plan CSV
        </button>
        <p>
          Verify access and retest before use. Straight-line proximity does not
          measure walking distance or establish drinking-water safety.
        </p>
      </aside>
    </div>
  );
}
