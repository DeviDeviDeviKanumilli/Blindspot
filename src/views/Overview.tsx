import { useMemo, useState } from "react";
import {
  ArrowUpRight,
  ArrowDownToLine,
  Plus,
  MapPin,
  Droplets,
  ArrowUp,
  ArrowDown,
  Scan,
  ChevronRight,
  CloudRain,
} from "lucide-react";
import type { Settings } from "../types/aquifer";
import { historical } from "../data/workspace";
import villages from "../data/villages.json";
import transitions from "../data/transitions.json";
import { optimize } from "../engine/greedyCoverage";
import { csv } from "../components/export";
const places: Record<string, string> = villages;
const counts = new Map<string, number[]>();
for (const m of historical.measurements) {
  const name = places[m.source_id] || "Unnamed";
  if (!counts.has(name)) counts.set(name, []);
  counts.get(name)!.push(m.normalized_ug_l);
}
const groups = [...counts]
  .sort((a, b) => b[1].length - a[1].length)
  .slice(0, 36)
  .sort(([a], [b]) => a.localeCompare(b));
const fmt = (n: number) => n.toLocaleString("en-US");
const icons = [Droplets, ArrowUp, ArrowDown, Scan];
function Spark({ data, index }: { data: number[]; index: number }) {
  const points = data
    .map((n, i) =>
      [
        (i * 240) / (data.length - 1),
        48 - (n * 42) / Math.max(1, ...data),
      ].join(","),
    )
    .join(" ");
  return (
    <svg
      className="spark"
      viewBox="0 0 240 56"
      preserveAspectRatio="none"
      aria-hidden
    >
      <defs>
        <linearGradient id={"fill" + index} x2="0" y2="1">
          <stop stopColor="currentColor" stopOpacity=".26" />
          <stop offset="100%" stopColor="currentColor" stopOpacity=".01" />
        </linearGradient>
      </defs>
      <polygon
        points={"0,56 " + points + " 240,56"}
        fill={"url(#fill" + index + ")"}
      />
      <polyline
        points={points}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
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
  const [metric, set] = useState(0),
    [hover, focus] = useState<number | null>(null);

  const plan = useMemo(
    () => optimize(historical, budget, settings),
    [budget, settings],
  );
  const india = transitions[settings.threshold];
  const total = historical.sources.length;
  const high = historical.measurements.filter(
    (m) => m.normalized_ug_l > settings.threshold,
  ).length;
  const values = [total, high, total - high, plan.greedy];
  const titles = [
    "Wells surveyed",
    "Above threshold",
    "At or below",
    "Wells in reach",
  ];
  const ranked = plan.source_ids.map((id, i) => ({
    rank: i + 1,
    id,
    village: places[id],
    arsenic_ug_l: historical.measurements.find((m) => m.source_id === id)
      ?.normalized_ug_l,
  }));
  const series = groups.map(([name, list]) => {
    const n = list.filter((x) => x > settings.threshold).length;
    return [
      list.length,
      n,
      list.length - n,
      ranked.filter((r) => r.village === name).length,
    ];
  });
  const max = Math.max(...series.map((s) => s[metric]), 1);
  return (
    <div className="overview">
      <div className="mast">
        <div>
          <p>
            <MapPin size={14} /> Araihazar, Bangladesh{" "}
            <span>Historical survey</span>
          </p>
          <h1>Groundwater overview</h1>
        </div>
        <div className="commands">
          <button
            onClick={() =>
              csv(
                "well-survey",
                historical.measurements.map((m) => ({
                  well_id: m.source_id,
                  village: places[m.source_id],
                  arsenic_ug_l: m.normalized_ug_l,
                })),
              )
            }
          >
            <ArrowDownToLine />
            Export survey
          </button>
          <a href="#ingest">
            <Plus />
            Import data
          </a>
        </div>
      </div>
      <div className="dashTop">
        <section className="dotsPanel">
          <div className="tileTitle">
            <h2>Wells by village</h2>
            <select
              aria-label="Village chart measure"
              value={metric}
              onChange={(e) => set(+e.target.value)}
            >
              {[...titles.slice(0, 3), "Planned sites"].map((t, i) => (
                <option key={i} value={i}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <p aria-live="polite">
            {hover === null
              ? "36 most surveyed villages · A–Z"
              : groups[hover][0] +
                " · " +
                fmt(series[hover][metric]) +
                " wells"}
          </p>
          <div className="dotGraph">
            {groups.map(([place], i) => {
              const n = series[i][metric],
                height = (n / max) * 100;
              return (
                <button
                  key={place}
                  aria-label={place + ", " + n + " wells"}
                  onFocus={() => focus(i)}
                  onBlur={() => focus(null)}
                  onMouseEnter={() => focus(i)}
                  onMouseLeave={() => focus(null)}
                  onClick={() => {
                    focus(i);
                  }}
                >
                  <span style={{ height: height + "%" }} />
                </button>
              );
            })}
          </div>
          <div className="ticks">
            {[0, 7, 14, 21, 28, 35].map((i) => (
              <span key={i}>{groups[i][0]}</span>
            ))}
          </div>
        </section>
        <div className="summaries">
          {values.map((v, i) => {
            const Icon = icons[i];
            return (
              <section key={i} className={"summary tone" + i}>
                <div>
                  <Icon size={16} />
                  {titles[i]}
                </div>
                <strong>{fmt(v)}</strong>
                <small>
                  {
                    [
                      counts.size + " villages",
                      "> " + settings.threshold + " µg/L",
                      "≤ " + settings.threshold + " µg/L",
                      settings.radius + " m radius",
                    ][i]
                  }
                </small>
                {i < 3 ? (
                  <Spark index={i} data={series.map((s) => s[i])} />
                ) : (
                  <div className="reach">
                    <div
                      style={{ width: (v / Math.max(1, high)) * 100 + "%" }}
                    />
                    <span>
                      {((100 * v) / Math.max(1, high)).toFixed(1)}% of
                      above-threshold wells
                    </span>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      </div>
      <div className="dashBottom">
        <section className="season">
          <div className="tileTitle">
            <h2>Monsoon replay</h2>
            <a href="#replay" aria-label="Open replay">
              <ArrowUpRight />
            </a>
          </div>
          <p>
            <CloudRain size={15} /> India · CGWB 2024
          </p>
          <strong>{fmt(india.total)}</strong> matched stations
          <div className="seasonRow">
            <ArrowUp />
            Crossed above {settings.threshold} µg/L<b>{india.up}</b>
          </div>
          <div className="seasonRow">
            <ArrowDown />
            Returned to or below<b>{india.down}</b>
          </div>
        </section>
        <section>
          <div className="tileTitle">
            <h2>Inspection coverage</h2>
            <select
              aria-label="Overview inspection budget"
              value={budget}
              onChange={(e) => change(+e.target.value)}
            >
              {[5, 10, 20, 50, 100].map((n) => (
                <option value={n} key={n}>
                  {n} sites
                </option>
              ))}
            </select>
          </div>
          <p>Above-threshold wells within {settings.radius} m</p>
          {Object.entries({
            "Greedy selection": plan.greedy,
            "Highest density": plan.density,
            "Random average": +plan.random_mean.toFixed(1),
          }).map(([label, n]) => (
            <div key={label} className="benchmark">
              {label}
              <b>{n}</b>
              <div>
                <div
                  style={{
                    width:
                      (100 * n) / Math.max(plan.greedy, plan.density, 1) + "%",
                  }}
                />
              </div>
            </div>
          ))}
        </section>
        <section>
          <div className="tileTitle">
            <h2>Priority test sites</h2>
            <button
              aria-label="Export priority sites"
              title="Export priority sites"
              onClick={() => csv("priority-sites", ranked)}
            >
              <ArrowDownToLine />
            </button>
          </div>
          <div className="priority heading">
            <span>Well ID</span>
            <span>Village</span>
            <span>As (µg/L)</span>
          </div>
          {ranked.slice(0, 5).map((r) => (
            <a key={r.id} className="priority" href={"#map/" + r.id}>
              <span>{r.id}</span>
              <span>{r.village}</span>
              <b>
                {r.arsenic_ug_l} <ChevronRight size={13} />
              </b>
            </a>
          ))}
        </section>
      </div>
      <footer>
        Historical readings for inspection planning only. Verify access and
        retest before use.{" "}
        <a href="https://doi.org/10.4211/hs.8e1373d87419447c945625af13f0a2ea">
          Jameel · HydroShare · CC BY 4.0 ↗
        </a>
      </footer>
    </div>
  );
}
