import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { Settings } from "../types/aquifer";
import { historical, useWorkspace } from "../data/workspace";
import { latest, distanceMeters } from "../engine/spatial";
import { optimize } from "../engine/greedyCoverage";
import { csv } from "../components/export";
export default function MapView({ settings }: { settings: Settings }) {
  const local = useWorkspace();
  const [mode, choose] = useState("Araihazar"),
    [budget, set] = useState(20),
    [selected, select] = useState("");
  const [priorityOnly, restrict] = useState(false);
  const demandThreshold = priorityOnly ? 50 : settings.threshold;
  const root = useRef<HTMLDivElement>(null);
  const batch =
    mode === "Araihazar"
      ? historical
      : {
          sources: local.sources.filter((s) => s.country !== "Demo"),
          measurements: local.measurements,
        };
  const levels = useMemo(() => latest(batch.measurements), [batch]);
  const result = useMemo(
    () => optimize(batch, budget, settings, demandThreshold),
    [batch, budget, settings, demandThreshold],
  );
  const priority = new Set(result.source_ids);
  const value = (id: string) => levels.get(id)?.normalized_ug_l;
  const point = batch.sources.find((s) => s.source_id === selected);
  const near = point
    ? batch.sources
        .filter((s) => priority.has(s.source_id) && s !== point)
        .map((s) => ({ s, d: distanceMeters(point, s) }))
        .filter((x) => x.d <= settings.radius)
        .sort((a, b) => a.d - b.d)[0]
    : null;
  useEffect(() => {
    const map = L.map(root.current!, {
      preferCanvas: true,
      attributionControl: false,
    }).setView([23.78, 90.62], 13);
    const coords: L.LatLngTuple[] = [];
    for (const s of [...batch.sources].sort(
      (a, b) =>
        Number(priority.has(a.source_id)) - Number(priority.has(b.source_id)),
    )) {
      const pos: L.LatLngTuple = [s.latitude, s.longitude];
      coords.push(pos);
      const n = value(s.source_id);
      const active = priority.has(s.source_id);
      L.circleMarker(pos, {
        radius: active ? 8 : 4,
        weight: active ? 3 : 1,
        color: active ? "#132c36" : "#fff",
        fillOpacity: 0.9,
        fillColor:
          n == null
            ? "#94999c"
            : n > settings.threshold
              ? "#c84930"
              : "#0284c7",
      })
        .on("click", () => select(s.source_id))
        .addTo(map);
    }
    if (coords.length)
      map.fitBounds(coords, { padding: [18, 18], maxZoom: 17 });
    L.control.scale({ imperial: false }).addTo(map);
    return () => {
      map.remove();
    };
  }, [batch, result]);
  return (
    <section className="intake tools">
      <div>
        <div className="head">
          <h2>Testing map</h2>
          <select
            aria-label="Dataset"
            value={mode}
            onChange={(e) => {
              choose(e.target.value);
              select("");
            }}
          >
            <option>Araihazar</option>
            <option>Local imports</option>
          </select>
          {batch.sources.length.toLocaleString()} wells
        </div>
        <div className="atlas" ref={root} />
        <p>🔵 At or below · 🔴 Above · Black rim = inspect first</p>
        {mode === "Araihazar" ? (
          <a href="https://doi.org/10.4211/hs.8e1373d87419447c945625af13f0a2ea">
            Historical demonstration · M. Y. Jameel, HydroShare (2021), CC BY
            4.0
          </a>
        ) : (
          !batch.sources.length && (
            <a href="#ingest">Import a CSV to see local readings</a>
          )
        )}
        {point && (
          <div className="head">
            <b>{selected}</b>
            {value(selected)} µg/L ·{" "}
            {levels.get(selected)?.collection_date || "Date unavailable"} ·
            Sharing {point.sharing_status}{" "}
            {near &&
              " · Inspection site " +
                near.s.source_id +
                " at " +
                Math.round(near.d) +
                " m"}
          </div>
        )}
      </div>
      <aside className="sheet">
        <small>FIELD PLANNING</small>
        <h2>Inspection budget</h2>
        <select
          aria-label="Budget"
          value={budget}
          onChange={(e) => set(+e.target.value)}
        >
          {[5, 10, 20, 50, 100].map((n) => (
            <option key={n} value={n}>
              {n} inspections
            </option>
          ))}
        </select>
        {settings.threshold === 10 && (
          <label>
            <input
              type="checkbox"
              checked={priorityOnly}
              onChange={(e) => restrict(e.target.checked)}
            />{" "}
            Prioritize readings above 50 µg/L
          </label>
        )}
        <p>
          Locations above {demandThreshold} µg/L within {settings.radius} m of
          selected test sites at or below {settings.threshold} µg/L
        </p>
        {Object.entries({
          "Greedy coverage": result.greedy,
          "Highest density": result.density,
          "Random mean": +result.random_mean.toFixed(1),
        }).map(([k, n]) => (
          <div key={k}>
            {k} <b>{n}</b>
            <meter
              min={0}
              max={Math.max(1, result.greedy, result.density)}
              value={n}
            />
          </div>
        ))}
        <p>
          Access and current water quality are unverified. These are testing
          priorities, not drinking-water recommendations.
        </p>
        <button
          disabled={!priority.size}
          onClick={() =>
            csv(
              "inspections",
              batch.sources
                .filter((s) => priority.has(s.source_id))
                .map((s) => ({
                  dataset: mode,
                  rank: result.source_ids.indexOf(s.source_id) + 1,
                  id: s.source_id,
                  latitude: s.latitude,
                  longitude: s.longitude,
                  arsenic_ug_l: value(s.source_id),
                  action: "Verify access and retest",
                }))
                .sort((a, b) => a.rank - b.rank),
            )
          }
        >
          Download priority CSV
        </button>
      </aside>
    </section>
  );
}
