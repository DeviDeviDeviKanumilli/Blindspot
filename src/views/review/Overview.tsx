import { useState } from "react";
import { AlertTriangle, Download, RotateCcw, ArrowUpRight } from "lucide-react";
import transitions from "../../data/transitions.json";
import hsPaired from "../../data/hs_paired_validation.json";
import caGamaMeta from "../../data/ca_gama_meta.json";
import usgsMeta from "../../data/usgs_wqp_meta.json";
import gemstatMeta from "../../data/gemstat_gw_meta.json";
import bdMeta from "../../data/bd_meta.json";
import { matchIndia } from "../../engine/replay";
import type { InvalidationReport, Settings } from "../../types/aquifer";
import { clearDemoWorkspace, useWorkspace } from "../../data/workspace";
import { applyBatch } from "../../engine/invalidation";
import { csv, exportJsonBackup } from "../../components/export";
import { db } from "../../db/aquiferDb";
import { seedDemoHouseholds } from "../InvalidationReplayView";
import "./overview.css";

const demo = "DEMO-COMMUNITY";
const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

export default function Overview({
  settings,
  update,
}: {
  settings: Settings;
  update?: (next: Settings) => void;
}) {
  const local = useWorkspace();
  const threshold = settings.threshold;
  const [pairs, setPairs] = useState<ReturnType<typeof matchIndia>>([]);
  const [ran, setRan] = useState(false);
  const [error, setError] = useState("");
  const [level, setLevel] = useState("85");
  const [report, setReport] = useState<InvalidationReport>();
  const summary = threshold === 50 ? transitions["50"] : transitions["10"];
  const meta = transitions.meta;
  const changes = pairs.filter(
    (p) => p.before > threshold !== p.after > threshold,
  );
  const upward = changes.filter((p) => p.after > threshold);
  const strict =
    threshold === 50 ? hsPaired.thresholds["50"] : hsPaired.thresholds["10"];
  const inclusive =
    threshold === 50
      ? hsPaired.thresholds["50_kit_ge"]
      : hsPaired.thresholds["10_kit_ge"];

  const networks = [
    {
      name: "California GAMA",
      kind: "Untreated public-supply wells",
      crossed:
        caGamaMeta.temporal_crossings_municipal[threshold === 50 ? "50" : "10"]
          .any_consecutive,
      of: caGamaMeta.multi_date_municipal_wells,
      href: "#map/us-ca-gama",
    },
    {
      name: "UNEP GEMStat",
      kind: `${gemstatMeta.country_count} countries · groundwater stations`,
      crossed:
        gemstatMeta.temporal_crossings[threshold === 50 ? "50" : "10"]
          .any_consecutive,
      of: gemstatMeta.multi_date_stations,
      href: "#map/global-gemstat-gw",
    },
    {
      name: "USGS WQX 3.0",
      kind: "Monitoring wells · 2018–2025",
      crossed:
        usgsMeta.temporal_crossings[threshold === 50 ? "50" : "10"]
          .any_consecutive,
      of: usgsMeta.multi_date_wells,
      href: "#map/us-usgs-wqp",
    },
    {
      name: "India CGWB 2024",
      kind: "Monitoring stations · pre to post monsoon",
      crossed: pairs.length ? changes.length : summary.up + summary.down,
      of: pairs.length || summary.total,
      href: "#replay/india",
    },
  ];

  const ready = local.sources.some((s) => s.source_id === demo);
  const history = local.measurements
    .filter((m) => m.source_id === demo)
    .sort((a, b) => a.collection_date.localeCompare(b.collection_date));
  const demoPlans = local.plans.filter(
    (p) => p.data_scope === "demo" || p.demand_location_id.startsWith("DEMO-"),
  );
  const suspended = demoPlans.filter((p) => p.status === "suspended").length;
  const pending = demoPlans.filter((p) => p.status === "pending").length;

  async function record(value: number) {
    const current = (
      await db.measurements.where("source_id").equals(demo).toArray()
    ).sort((a, b) => a.collection_date.localeCompare(b.collection_date))[0];
    if (!current) return;
    setReport(
      await applyBatch(
        {
          sources: [],
          measurements: [
            {
              ...current,
              value,
              normalized_ug_l: value,
              collection_date: new Date().toISOString().slice(0, 10),
              measurement_id: `demo-${Date.now()}-${value}`,
              provenance: "Fictional demonstration test entry",
              data_scope: "demo",
            },
          ],
        },
        settings,
      ),
    );
  }

  return (
    <div className="ov">
      <div className="ov-head">
        <div>
          <h1>Monitoring dashboard</h1>
          <p>
            Compare changes in arsenic readings across four monitoring networks.
          </p>
        </div>
        <div className="ov-threshold">
          <span id="ov-th">Arsenic threshold</span>
          <div className="rv-segmented" role="group" aria-labelledby="ov-th">
            {([10, 50] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={threshold === value}
                disabled={!update}
                onClick={() => update?.({ ...settings, threshold: value })}
              >
                {value} µg/L
              </button>
            ))}
          </div>
          <span>
            {threshold === 10 ? "WHO guideline" : "Bangladesh standard"}
          </span>
        </div>
      </div>

      <section
        className="ov-panel ov-comparison"
        aria-label="Threshold crossings"
      >
        <h2>Sites crossing {threshold} µg/L</h2>
        <p className="sub">
          A site counts once if consecutive readings fall on opposite sides of
          the threshold. Indeterminate non-detects are excluded.
        </p>
        <div className="ov-scale" aria-hidden>
          <span>Network</span>
          <div>
            {[0, 25, 50, 75, 100].map((n) => (
              <span key={n}>{n}%</span>
            ))}
          </div>
          <span>Share</span>
          <span>Sites / total</span>
        </div>
        {networks.map((network) => {
          const share = network.of ? network.crossed / network.of : 0;
          return (
            <a key={network.name} className="ov-network" href={network.href}>
              <span>
                <b>
                  {network.name} <ArrowUpRight size={14} />
                </b>
                <small>{network.kind}</small>
              </span>
              <span className="ov-track">
                <i style={{ width: pct(share) }} />
              </span>
              <strong>{network.of ? pct(share) : "—"}</strong>
              <span>
                {network.crossed.toLocaleString()} /{" "}
                {network.of.toLocaleString()}
              </span>
            </a>
          );
        })}
      </section>
      <div className="ov-grid">
        <section className="ov-panel">
          <h2>India monsoon replay</h2>
          <p className="sub">
            {pairs.length
              ? "Station rows from the CSV on this device."
              : "Published seasonal aggregate. Open a CSV for station rows."}
          </p>
          <dl className="ov-metrics">
            <div>
              <dt>Matched stations</dt>
              <dd>{(pairs.length || summary.total).toLocaleString()}</dd>
            </div>
            <div>
              <dt>Above {threshold} pre-monsoon</dt>
              <dd>
                {pairs.length
                  ? pairs.filter((p) => p.before > threshold).length
                  : summary.before}
              </dd>
            </div>
            {ran && (
              <div>
                <dt>Up · down</dt>
                <dd>
                  {pairs.length ? upward.length : summary.up} ·{" "}
                  {pairs.length ? changes.length - upward.length : summary.down}
                </dd>
              </div>
            )}
          </dl>
          <label className="ov-file">
            Complete 2024 CSV (stays on this device)
            <input
              type="file"
              accept=".csv"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                try {
                  setPairs(matchIndia(await file.text()));
                  setRan(false);
                  setError("");
                } catch (err) {
                  setPairs([]);
                  setError(err instanceof Error ? err.message : String(err));
                }
              }}
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <div className="ov-row">
            <button
              type="button"
              className="rv-btn secondary"
              disabled={ran}
              onClick={() => setRan(true)}
            >
              {pairs.length
                ? "Replay station transitions"
                : "Show seasonal transitions"}
            </button>
            {ran && (
              <button
                type="button"
                className="rv-btn secondary"
                disabled={!changes.length}
                onClick={() =>
                  csv(
                    "india-cgwb-station-review",
                    changes.map((p) => ({
                      data_scope: "historical_monitoring_stations",
                      source_type: "monitoring_well",
                      ...p,
                      threshold_ug_l: threshold,
                      action:
                        p.after > threshold
                          ? "Priority monitoring review"
                          : "Verify seasonal decrease",
                      provenance:
                        "CGWB 2024 processed CSV (monitoring stations only, not household wells)",
                    })),
                  )
                }
              >
                <Download size={15} aria-hidden />
                Station review CSV
              </button>
            )}
          </div>
          <p className="sub">
            <a href={meta.processed_csv_url} target="_blank" rel="noreferrer">
              Processed 2024 CSV
            </a>
            {" · "}
            <a href={meta.official_url} target="_blank" rel="noreferrer">
              CGWB source
            </a>
            . Stations are not household wells.
          </p>
        </section>

        <section className="ov-panel ov-demo">
          <div className="ov-demoHead">
            <h2>Plan reassessment</h2>
            <span className="ov-tag">Fictional</span>
          </div>
          <p className="sub">
            Test how a new reading affects three fictional household plans.
          </p>
          <p>
            <b>3</b> households share a community well.{" "}
            {suspended ? (
              <>
                <b>{suspended}</b> plans suspended, <b>{pending}</b>{" "}
                replacements waiting for an access check.
              </>
            ) : (
              "No plans suspended yet."
            )}
          </p>
          {ready && (
            <button
              type="button"
              className="rv-btn ghost sm"
              onClick={() =>
                clearDemoWorkspace()
                  .then(() => {
                    setReport(undefined);
                    setError("");
                  })
                  .catch((err) => setError(String(err)))
              }
            >
              <RotateCcw size={14} aria-hidden />
              Reset
            </button>
          )}
          {!ready ? (
            <button
              type="button"
              className="rv-btn secondary"
              onClick={() =>
                seedDemoHouseholds().catch((err) => setError(String(err)))
              }
            >
              Load demo households
            </button>
          ) : (
            <>
              <div className="ov-history">
                {history.map((m) => (
                  <span
                    key={m.measurement_id}
                    className={
                      m.normalized_ug_l > threshold ? "hot" : undefined
                    }
                  >
                    {m.collection_date}
                    <b>{m.normalized_ug_l} µg/L</b>
                    <em>{m.method}</em>
                  </span>
                ))}
              </div>
              <div className="ov-row">
                <label>
                  New demo reading
                  <input
                    type="number"
                    min="0"
                    value={level}
                    onChange={(e) => setLevel(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  className="rv-btn primary"
                  disabled={!level || !Number.isFinite(+level) || +level < 0}
                  onClick={() => {
                    const num = Number(level);
                    if (!Number.isFinite(num) || num < 0) return;
                    record(num).catch((err) => setError(String(err)));
                  }}
                >
                  Record test
                </button>
              </div>
              {report && (
                <p role="status">
                  {report.suspended_plan_ids.length} newly suspended ·{" "}
                  {report.replacements.length} replacement
                  {report.replacements.length === 1 ? "" : "s"} pending
                </p>
              )}
              <ul className="ov-plans">
                {demoPlans.map((plan) => (
                  <li key={plan.plan_id}>
                    <span>
                      {plan.demand_location_id} → {plan.candidate_source_id}
                    </span>
                    <span>{plan.status}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </div>

      <section className="ov-panel ov-limits">
        <h2>Evidence and limits</h2>
        <p className="ov-safety">
          <AlertTriangle size={15} aria-hidden /> Historical and screening data
          cannot establish that water is safe to drink today. Aquifer ranks
          records for re-testing. It does not issue drinking-water
          recommendations.
        </p>
        <details>
          <summary>Methods, sources and workspace backup</summary>
          <div className="ov-cols">
            <div>
              <h3>What each source measures</h3>
              <ul>
                <li>
                  <b>Araihazar lab survey.</b> {bdMeta.date_note}
                </li>
                <li>
                  <b>California GAMA/DDW.</b> Untreated ambient groundwater.
                  Utilities may treat or blend water before a tap.
                </li>
                <li>
                  <b>USGS WQX 3.0.</b> Monitoring wells, not household wells.
                </li>
                <li>
                  <b>India CGWB 2024.</b> Monitoring stations only.
                </li>
                <li>
                  <b>Demo households.</b> Fictional DEMO- records. Replacement
                  wells are never auto-approved.
                </li>
              </ul>
            </div>
            <div>
              <h3>How the rates were computed</h3>
              <ul>
                <li>
                  Kit reliability uses kit &gt; {threshold} versus lab &gt;{" "}
                  {threshold} µg/L (TP {strict.tp}, FN {strict.fn}, TN{" "}
                  {strict.tn}, FP {strict.fp}), with Wilson 95% intervals.
                </li>
                <li>
                  Inclusive boundary rule (kit ≥ {threshold}): sensitivity{" "}
                  {pct(inclusive.sensitivity)}, specificity{" "}
                  {pct(inclusive.specificity)}.
                </li>
                <li>Crossings ignore indeterminate non-detects.</li>
                <li>
                  {hsPaired.citation} ({hsPaired.license}).
                </li>
              </ul>
            </div>
            <div>
              <h3>Limits</h3>
              <ul>
                <li>{hsPaired.transferability_warning}</li>
                <li>{hsPaired.lab_detection_note}</li>
                <li>
                  India CGWB reports {meta.pre_monsoon_zero_count} pre-monsoon
                  and {meta.post_monsoon_zero_count} post-monsoon values as 0.0
                  ppb, likely below the detection limit.
                </li>
                <li>
                  Workspace data stays in this browser.
                  <button
                    type="button"
                    className="rv-textBtn inline"
                    onClick={() =>
                      exportJsonBackup("aquifer-local-backup", {
                        exported_at: new Date().toISOString(),
                        storage_note:
                          "Local browser IndexedDB snapshot only — no server sync or shared institutional audit log.",
                        sources: local.sources,
                        measurements: local.measurements,
                        plans: local.plans,
                        tasks: local.tasks,
                      })
                    }
                  >
                    Download a JSON backup
                  </button>
                </li>
              </ul>
            </div>
          </div>
        </details>
      </section>
    </div>
  );
}
