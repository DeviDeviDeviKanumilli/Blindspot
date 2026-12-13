import { california, californiaRecords, counties } from "../data/california";
import { useMemo, useState } from "react";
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
import { historical, useWorkspace } from "../data/workspace";
import { latest, stale } from "../engine/spatial";
import { optimize } from "../engine/screening";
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
  const [mode, choose] = useState(
      location.hash === "#map/us" ? "California" : "Araihazar",
    ),
    [selected, pick] = useState(location.hash.split("/")[1] || ""),
    [priorityOnly, restrict] = useState(false);
  const [query, search] = useState(""),
    [scope, filter] = useState("all"),
    [order, sort] = useState("rank"),
    [page, go] = useState(0);
  const us = mode === "California";
  const history = mode === "Araihazar";
  const demand = priorityOnly ? 50 : settings.threshold;
  const batch = useMemo(
    () =>
      history
        ? historical
        : us
          ? california
          : {
              sources: local.sources.filter((s) => s.country !== "Demo"),
              measurements: local.measurements,
            },
    [history, us, local],
  );
  const levels = useMemo(() => latest(batch.measurements), [batch]);
  const result = useMemo(
    () => optimize(batch, budget, settings, demand),
    [batch, budget, settings, demand],
  );
  const rows = useMemo(
    () =>
      batch.sources
        .map((s) => {
          const i = result.source_ids.indexOf(s.source_id);
          return {
            id: s.source_id,
            place: history
              ? names[s.source_id]
              : us
                ? counties.get(s.source_id) || "California"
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
    [batch, history, us, levels, result],
  );
  const chosen = rows.find((r) => r.id === selected);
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
    <div className="explorer" data-us={us}>
      <section className="register">
        <div className="regHead">
          <h1>Well register</h1>
          <span>{fmt(rows.length)}</span>
        </div>
        <label className="lookup">
          <Search size={16} />
          <input
            placeholder={
              us ? "Search station or county" : "Search well ID or village"
            }
            aria-label={
              us ? "Search station or county" : "Search well ID or village"
            }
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
            ...(us ? [] : [["plan", "Planned"]]),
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
          <span>{us ? "Station / county" : "Well / village"}</span>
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
                : "No imported wells yet."}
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
              window.history.replaceState(
                null,
                "",
                e.target.value === "California" ? "#map/us" : "#map",
              );
              pick("");
              search("");
              filter("all");
              go(0);
            }}
          >
            <option value="Araihazar">Araihazar, Bangladesh</option>
            <option value="California">California, US</option>
            <option>Local imports</option>
          </select>
          <span>
            {history
              ? "Historical survey"
              : us
                ? "USGS 2022–23"
                : "Pending verification"}
          </span>
        </div>
        <SurveyMap
          rows={rows}
          selected={chosen}
          threshold={settings.threshold}
          pick={pick}
          history={history}
        />
        <div className="keyline">
          <span>
            <i className="exceed" />
            Above {settings.threshold} <b>{fmt(above)}</b>
          </span>
          <span>
            <i />≤ {settings.threshold} µg/L <b>{fmt(rows.length - above)}</b>
          </span>
          {!us && (
            <span>
              <i className="planned" />
              Planned <b>{plan.length}</b>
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
              {chosen.place || "Local import"} · {chosen.value} µg/L
            </p>
            <code>
              {chosen.lat.toFixed(5)}, {chosen.lng.toFixed(5)}
            </code>
            <p>
              {history
                ? "Historical reading · Retest needed"
                : levels.get(chosen.id)?.collection_date}{" "}
              · Access unknown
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
                      {m.collection_date} · {m.normalized_ug_l} µg/L{" "}
                      {stale(m.collection_date) ? " · Retest needed" : ""}
                    </p>
                  ))}
              </details>
            )}
          </section>
        )}
        {us ? (
          <section className="usInfo">
            <h2>California groundwater</h2>
            <p>
              USGS measured filtered arsenic at {rows.length} monitoring wells
              in 2022–23. The map shows the latest included reading per well.
            </p>
            <p>
              Only accepted, unqualified numeric results are included.
              Non-detects and provisional results are excluded. Counts do not
              represent statewide prevalence.
            </p>
            <p>
              Select a station to see its history. Monitoring sites are excluded
              from household plans.
            </p>
            <a href={californiaRecords.url}>Water Quality Portal source CSV</a>
            <button
              className="export"
              disabled={!matches.length}
              onClick={() => {
                const ids = new Set(matches.map((m) => m.id));
                csv(
                  "California-USGS",
                  californiaRecords.rows
                    .filter((r) => ids.has(r.id))
                    .map((r) => ({
                      ...r,
                      analyte: "Filtered arsenic",
                      provider: "USGS",
                    })),
                );
              }}
            >
              <Download size={16} />
              Export matching histories
            </button>
          </section>
        ) : (
          <>
            <h2>Inspection plan</h2>
            <label>
              Inspection budget
              <select
                aria-label="Budget"
                value={budget}
                onChange={(e) => set(+e.target.value)}
              >
                {Array.from(new Set([5, 10, 20, 50, 100, budget]))
                  .sort((a, b) => a - b)
                  .map((n) => (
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
              <h3>Estimated coverage</h3>
              <strong>{fmt(result.greedy)}</strong> wells
              <p>
                Readings above {demand} µg/L within {settings.radius} m of a
                planned test site.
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
                  "inspections",
                  plan.map((r) => ({
                    dataset: mode,
                    rank: r.rank,
                    id: r.id,
                    village: r.place,
                    latitude: r.lat,
                    longitude: r.lng,
                    arsenic_ug_l: r.value,
                    threshold: settings.threshold,
                    radius_m: settings.radius,
                    action: "Verify access and retest",
                  })),
                )
              }
            >
              <Download size={16} />
              Export plan CSV
            </button>
            <p>
              Verify access and retest before use. A reading alone cannot
              establish drinking-water safety.
            </p>
          </>
        )}
      </aside>
    </div>
  );
}
