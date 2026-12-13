import { plannerLink, recall, remember } from "../../data/session";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, RotateCcw, ArrowUpRight } from "lucide-react";
import hsPaired from "../../data/hs_paired_validation.json";
import caGamaMeta from "../../data/ca_gama_meta.json";
import usgsMeta from "../../data/usgs_wqp_meta.json";
import gemstatMeta from "../../data/gemstat_gw_meta.json";
import bdMeta from "../../data/bd_meta.json";
import type { Batch, InvalidationReport, Settings } from "../../types/aquifer";
import { clearDemoWorkspace, useWorkspace } from "../../data/workspace";
import { applyBatch } from "../../engine/invalidation";
import { formatMeasurementReading } from "../../engine/spatial";
import { exportJsonBackup } from "../../components/export";
import { db } from "../../db/aquiferDb";
import { seedDemoHouseholds } from "../InvalidationReplayView";
import "./overview.css";

const demo = "DEMO-COMMUNITY";
const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

export default function Overview({
  settings,
  update,
  onApplyBatch,
}: {
  settings: Settings;
  update?: (next: Settings) => void;
  onApplyBatch?: (batch: Batch) => Promise<InvalidationReport>;
}) {
  const local = useWorkspace();
  const threshold = settings.threshold;
  const [error, setError] = useState("");
  const [level, setLevel] = useState("85");
  const [report, setReport] = useState<InvalidationReport>();
  const demoRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    if (recall("aqOpenDemo") === "1") {
      remember("aqOpenDemo", "");
      if (demoRef.current) {
        demoRef.current.open = true;
        requestAnimationFrame(() =>
          demoRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
        );
      }
    }
  }, []);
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
    const batch: Batch = {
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
    };
    setReport(
      await (onApplyBatch ? onApplyBatch(batch) : applyBatch(batch, settings)),
    );
  }

  const readings = local.measurements.filter(
    (m) =>
      m.data_scope !== "demo" &&
      m.data_scope !== "historical" &&
      !m.source_id.startsWith("DEMO-"),
  );
  const scale = Math.min(
    100,
    Math.max(
      10,
      Math.ceil(
        Math.max(
          ...networks.map((n) => (100 * n.crossed) / Math.max(n.of, 1)),
        ) / 10,
      ) * 10,
    ),
  );
  return (
    <div className="ov">
      <div className="ov-head">
        <div>
          <h1>Monitoring</h1>
          <p>Arsenic changes across repeat-tested groundwater networks.</p>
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
          Share of repeat-tested sites with consecutive readings on opposite
          sides of the threshold. Indeterminate non-detects are excluded.
        </p>
        <div className="ov-scale" aria-hidden>
          <span>Network</span>
          <div>
            {[0, 25, 50, 75, 100].map((n) => (
              <span key={n}>{(n * scale) / 100}%</span>
            ))}
          </div>
          <span>Share</span>
          <span>Crossed / retested</span>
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
                <i style={{ width: pct((share * 100) / scale) }} />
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
      <details className="ov-panel ov-workspace">
        <summary>
          Local workspace <small>Readings, plans and field checks</small>
        </summary>
        <div className="opsLinks">
          {[
            [
              "Wells with readings",
              new Set(readings.map((m) => m.source_id)).size,
              "#map/local",
            ],
            [
              "Pending evidence",
              readings.filter((m) => m.verification_status === "pending_review")
                .length,
              "#ingest",
            ],
            [
              "Open field checks",
              local.tasks.filter(
                (t) =>
                  t.status === "open" &&
                  t.data_scope !== "demo" &&
                  !t.source_id.startsWith("DEMO-"),
              ).length,
              "#replay/queue",
            ],
            [
              "Household plans",
              local.plans.filter(
                (p) =>
                  p.data_scope !== "demo" &&
                  !p.demand_location_id.startsWith("DEMO-"),
              ).length,
              "#cards/plans",
            ],
          ].map(([label, value, link]) => (
            <a key={label} href={String(link)}>
              {label}
              <strong>{value}</strong>
            </a>
          ))}
        </div>
        <div className="flow">
          <a href={plannerLink()}>Plan inspections →</a>
          <a href="#ingest">Import readings</a>
          <a href="#replay">Field review</a>
        </div>
        {readings.length > 0 && (
          <section className="ov-panel">
            <h2>Recent imports</h2>
            {[...readings]
              .sort((a, b) =>
                (b.imported_at || "").localeCompare(a.imported_at || ""),
              )
              .slice(0, 5)
              .map((m) => (
                <p key={m.measurement_id}>
                  {m.source_id} ·{" "}
                  {m.imported_at
                    ? "Imported " + new Date(m.imported_at).toLocaleString()
                    : "Import date unavailable"}{" "}
                  · Sampled {m.collection_date} ·{" "}
                  {m.verification_status.replaceAll("_", " ")}
                </p>
              ))}
          </section>
        )}
      </details>
      <details ref={demoRef} className="ov-panel ov-demo">
        <summary>Fictional scenario · Household plan reassessment</summary>
        <a href="#replay/queue-demo">Open demo checks →</a>
        {error && <p role="alert">{error}</p>}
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
              <b>{suspended}</b> plans suspended, <b>{pending}</b> replacements
              waiting for an access check.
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
              {history.map((m) => {
                const formatted = formatMeasurementReading(m, threshold);
                return (
                  <span
                    key={m.measurement_id}
                    className={
                      formatted.classification === "exceeds" ? "hot" : undefined
                    }
                  >
                    {m.collection_date}
                    <b>{formatted.text}</b>
                    <em>{m.method}</em>
                  </span>
                );
              })}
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
      </details>

      <section className="ov-panel ov-limits">
        <h2>Evidence and limits</h2>
        <p className="ov-safety">
          <AlertTriangle size={15} aria-hidden /> Historical and screening
          results help prioritize retesting. Current drinking-water safety
          requires fresh evidence.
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
