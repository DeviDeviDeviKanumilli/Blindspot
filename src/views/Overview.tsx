import { useMemo, useState } from "react";
import {
  ArrowUpRight,
  Droplets,
  ArrowUp,
  ArrowDown,
  Scan,
  Download,
  Map as MapIcon,
  Table2,
  X,
} from "lucide-react";
import type { Settings } from "../types/aquifer";
import { HISTORICAL_PROVENANCE, historical } from "../data/workspace";
import { DATASET_REGISTRY } from "../data/registry";
import villages from "../data/villages.json";
import { optimize } from "../engine/greedyCoverage";
import { distanceMeters } from "../engine/spatial";
import { csv } from "../components/export";
import { SurveyMap } from "../components/SurveyMap";
import type { Well } from "./MapOptimizerView";

const names: Record<string, string> = villages;
const sources = new Map(historical.sources.map((s) => [s.source_id, s]));
const wells = historical.measurements.map((m) => {
  const s = sources.get(m.source_id)!;
  return {
    id: m.source_id,
    place: names[m.source_id] || "Unrecorded",
    lat: s.latitude,
    lng: s.longitude,
    value: m.normalized_ug_l,
  };
});
const fmt = (n: number) => n.toLocaleString("en-US");
const percent = (n: number, d = wells.length) =>
  ((100 * n) / d).toFixed(1) + "%";
const edges = [10, 50, 100, 200, 500, Infinity];
const distribution = edges.map((limit, i) => ({
  limit,
  label: ["≤10", ">10–50", ">50–100", ">100–200", ">200–500", ">500"][i],
  count: wells.filter(
    (w) => w.value > (edges[i - 1] ?? -Infinity) && w.value <= limit,
  ).length,
}));
const frequencyMax =
  Math.ceil(Math.max(...distribution.map((b) => b.count)) / 500) * 500;
function villagesByRisk(threshold: number) {
  const groups = new Map<
    string,
    { name: string; total: number; above: number }
  >();
  for (const w of wells) {
    const row = groups.get(w.place) ?? { name: w.place, total: 0, above: 0 };
    row.total++;
    if (w.value > threshold) row.above++;
    groups.set(w.place, row);
  }
  return [...groups.values()].sort(
    (a, b) => b.above - a.above || b.above / b.total - a.above / a.total,
  );
}
export default function Overview({
  settings,
  budget,
  change,
}: {
  settings: Settings;
  budget: number;
  change: (n: number) => void;
}) {
  const { threshold, radius } = settings;
  const [selected, pick] = useState(""),
    [table, toggle] = useState(false);
  const plan = useMemo(
    () => optimize(historical, budget, settings, { mode: "historical" }),
    [budget, settings],
  );
  const rows = useMemo<Well[]>(
    () =>
      wells.map((w) => {
        const i = plan.source_ids.indexOf(w.id);
        return { ...w, rank: i >= 0 ? i + 1 : undefined };
      }),
    [plan],
  );
  const groups = useMemo(() => villagesByRisk(threshold), [threshold]);
  const high = groups.reduce((n, r) => n + r.above, 0);
  const ranked = useMemo(
    () => rows.filter((w) => w.rank).sort((a, b) => a.rank! - b.rank!),
    [rows],
  );
  const point = rows.find((w) => w.id === selected);
  const nearby = useMemo(() => {
    if (!point) return [];
    const origin = sources.get(point.id)!;
    return rows
      .filter((w) => w.value <= threshold && w.id !== point.id)
      .map((w) => ({
        id: w.id,
        distance: distanceMeters(origin, sources.get(w.id)!),
      }))
      .filter((w) => w.distance <= radius)
      .sort((a, b) => a.distance - b.distance);
  }, [point, rows, radius, threshold]);
  const max =
    Math.ceil(Math.max(plan.greedy, plan.density, plan.random_mean, 1) / 100) *
    100;
  const gain = plan.density
    ? Math.round(((plan.greedy - plan.density) * 100) / plan.density)
    : 0;
  function reveal(id: string) {
    toggle(false);
    pick(id);
    document.getElementById("survey-map")?.scrollIntoView({ block: "nearest" });
  }
  return (
    <div className="monitor">
      <p className="notice" role="note" style={{ marginBottom: 14 }}>
        <strong>Historical survey data only:</strong> Araihazar dataset (6,595
        geolocated records, 2000–01 survey context; individual collection dates
        unavailable; access unverified). Straight-line coverage prioritizes
        sites for reverification — it does not establish current water safety or
        households served.
      </p>
      <div className="figures">
        <div>
          <span>
            <Droplets />
            Wells surveyed
          </span>
          <strong>{fmt(wells.length)}</strong>
          <small>Historical · Individual test dates unavailable</small>
        </div>
        <div className="alertMetric">
          <span>
            <ArrowUp />
            Above {threshold} µg/L
          </span>
          <strong>{percent(high)}</strong>
          <small>{fmt(high)} wells exceed the threshold</small>
        </div>
        <div>
          <span>
            <ArrowDown />
            At or below {threshold} µg/L
          </span>
          <strong>{fmt(wells.length - high)}</strong>
          <small>{percent(wells.length - high)} of surveyed wells</small>
        </div>
        <div>
          <span>
            <Scan />
            Geographic coverage
          </span>
          <strong>
            {fmt(plan.greedy)} <em>/ {fmt(high)}</em>
          </strong>
          <small>
            {percent(plan.greedy, high)} within {radius} m straight-line of a
            candidate site
          </small>
        </div>
      </div>
      <div className="geography">
        <section id="survey-map">
          <div className="blockHead">
            <h2>{table ? "Villages by exceedance count" : "Well locations"}</h2>
            <div className="switchView">
              <button aria-pressed={!table} onClick={() => toggle(false)}>
                <MapIcon />
                Map
              </button>
              <button aria-pressed={table} onClick={() => toggle(true)}>
                <Table2 />
                Villages
              </button>
            </div>
          </div>
          {table ? (
            <div className="villageScroll">
              <table>
                <thead>
                  <tr>
                    <th>Village</th>
                    <th>Surveyed</th>
                    <th>Above {threshold}</th>
                    <th>Share</th>
                  </tr>
                </thead>
                <tbody>
                  {groups.map((g) => (
                    <tr key={g.name}>
                      <td>{g.name}</td>
                      <td>{g.total}</td>
                      <td>{g.above}</td>
                      <td>{percent(g.above, g.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="mainMap">
              <SurveyMap
                rows={rows}
                pick={pick}
                selected={point}
                threshold={threshold}
                history
                radius={radius}
              />
              {point && (
                <div className="inspect" aria-live="polite">
                  <button
                    aria-label="Close well details"
                    onClick={() => pick("")}
                  >
                    <X />
                  </button>
                  <b>
                    {point.id} · {point.place}
                  </b>
                  <p>
                    {point.value} µg/L ·{" "}
                    {point.rank
                      ? "Retest priority #" + point.rank
                      : point.value > threshold
                        ? "Above threshold"
                        : "At or below threshold"}
                  </p>
                  <p>
                    {nearby.length} other historical wells at or below{" "}
                    {threshold} µg/L within {radius} m (straight-line).
                  </p>
                  {nearby.length > 0 && (
                    <button className="link" onClick={() => pick(nearby[0].id)}>
                      Nearest {nearby[0].id} · {Math.round(nearby[0].distance)}{" "}
                      m straight-line
                    </button>
                  )}
                  <small>Historical survey only · Access unknown · Retest required.</small>
                </div>
              )}
            </div>
          )}
          <div className="legendBar">
            {table ? (
              <span>
                All {groups.length} survey name groups, sorted by number above
                threshold
              </span>
            ) : (
              <>
                <span>
                  <i className="hot" />
                  Above {threshold} µg/L
                </span>
                <span>
                  <i />
                  At or below {threshold} µg/L
                </span>
                <span>
                  <i className="test" />
                  Retest candidate
                </span>
              </>
            )}
            <a href="#map">
              Well register <ArrowUpRight />
            </a>
          </div>
        </section>
        <section className="distribution">
          <h2>Arsenic distribution</h2>
          <p>Historical wells by concentration (µg/L, reported as ppb)</p>
          <div className="histogram">
            {distribution.map((bin) => (
              <div key={bin.label}>
                <span>{bin.label}</span>
                <div>
                  <div
                    className={bin.limit > threshold ? "hot" : ""}
                    style={{ width: (bin.count / frequencyMax) * 100 + "%" }}
                  />
                </div>
                <b>{fmt(bin.count)}</b>
              </div>
            ))}
            <div className="axis">
              <span>0</span>
              <span>{fmt(frequencyMax / 2)}</span>
              <span>{fmt(frequencyMax)}</span>
            </div>
          </div>
          <div className="riskNote">
            <b>
              {percent(wells.filter((w) => w.value > 50).length)} exceeded 50
              µg/L
            </b>
            <p>
              Historical arsenic levels cannot establish current drinking-water
              safety. Confirm access and retest before use.
            </p>
          </div>
        </section>
      </div>
      <div className="planning">
        <section>
          <div className="blockHead">
            <h2>Inspection strategy</h2>
            <select
              aria-label="Inspection budget"
              value={budget}
              onChange={(e) => change(+e.target.value)}
            >
              {[5, 10, 20, 50, 100].map((n) => (
                <option value={n} key={n}>
                  {n} inspections
                </option>
              ))}
            </select>
          </div>
          <p>
            Distinct historical well locations above {threshold} µg/L within{" "}
            {radius} m straight-line of selected candidate sites (≤ {threshold}{" "}
            µg/L).
          </p>
          {Object.entries({
            "Greedy selection": plan.greedy,
            "Highest density": plan.density,
            "Random average": +plan.random_mean.toFixed(1),
          }).map(([k, v]) => (
            <div className="strategy" key={k}>
              <span>{k}</span>
              <div>
                <div style={{ width: (v / max) * 100 + "%" }} />
              </div>
              <b>{fmt(v)}</b>
            </div>
          ))}
          <div className="axis">
            <span>0</span>
            <span>{fmt(max / 2)}</span>
            <span>{fmt(max)}</span>
          </div>
          <p className="improvement">
            <b>
              {Math.abs(gain)}% {gain < 0 ? "less" : "more"} geographic coverage
              than highest density.
            </b>{" "}
            Greedy selection adds the candidate site covering the most uncovered
            well locations at each step. Highest density can over-concentrate in
            overlapping clusters.
          </p>
        </section>
        <section>
          <div className="blockHead">
            <h2>Priority wells for retesting</h2>
            <button
              onClick={() =>
                csv(
                  "retest-sites-historical",
                  ranked.map((w) => ({
                    data_scope: "historical",
                    verification_status: "historical_unverified",
                    rank: w.rank,
                    well_id: w.id,
                    village: w.place,
                    latitude: w.lat,
                    longitude: w.lng,
                    arsenic_ug_l: w.value,
                    straight_line_radius_m: radius,
                    threshold_ug_l: threshold,
                    access_status: "unknown",
                    action: "Retest and verify access before any operational use",
                    provenance: HISTORICAL_PROVENANCE,
                  })),
                )
              }
            >
              <Download />
              Export CSV
            </button>
          </div>
          <p>
            Historical wells at or below {threshold} µg/L near higher historical
            readings. Candidate sites require current testing and access
            verification.
          </p>
          <div className="ranked">
            <table>
              <thead>
                <tr>
                  <th>Rank</th>
                  <th>Well ID</th>
                  <th>Village</th>
                  <th>As (µg/L)</th>
                  <th>Map</th>
                </tr>
              </thead>
              <tbody>
                {ranked.map((w) => (
                  <tr key={w.id}>
                    <td>{w.rank}</td>
                    <td>
                      <a href={"#map/" + w.id}>{w.id}</a>
                    </td>
                    <td>{w.place}</td>
                    <td>{w.value}</td>
                    <td>
                      <button
                        onClick={() => reveal(w.id)}
                        aria-label={"Locate " + w.id}
                      >
                        <MapIcon />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
      <section className="sheet" style={{ marginTop: 18, padding: 18 }}>
        <div className="blockHead">
          <h2>Validated international dataset registry</h2>
          <span style={{ fontSize: 13 }}>
            {DATASET_REGISTRY.length} datasets · Lazy-loaded on demand
          </span>
        </div>
        <p style={{ marginBottom: 12 }}>
          Each dataset declares its analytical method, date precision, license,
          and scientifically valid analysis modes. Sparse national
          reconnaissance data disables neighborhood switching optimization.
        </p>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Dataset</th>
                <th>Country</th>
                <th>Records</th>
                <th>Method</th>
                <th>Supported analysis</th>
                <th>License</th>
                <th>Open</th>
              </tr>
            </thead>
            <tbody>
              {DATASET_REGISTRY.map((d) => (
                <tr key={d.id}>
                  <td>
                    <strong>{d.shortName}</strong>
                  </td>
                  <td>{d.country}</td>
                  <td>{fmt(d.recordCount)}</td>
                  <td>{d.categoryLabel}</td>
                  <td>
                    {d.supportedModes
                      .map((m) => m.replaceAll("_", " "))
                      .join(", ")}
                  </td>
                  <td>{d.license}</td>
                  <td>
                    <a
                      href={
                        d.supportedModes.includes("map")
                          ? `#map/${d.id}`
                          : "#replay"
                      }
                    >
                      Open <ArrowUpRight size={13} />
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
