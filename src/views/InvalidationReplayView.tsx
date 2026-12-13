import { ClipboardList, CloudRain, Route, RotateCcw, Download } from "lucide-react";
import transitions from "../data/transitions.json";
import { useState } from "react";
import { matchIndia } from "../engine/replay";
import type { Settings, InvalidationReport } from "../types/aquifer";
import { clearDemoWorkspace, useWorkspace } from "../data/workspace";
import { applyBatch } from "../engine/invalidation";
import { csv, exportJsonBackup } from "../components/export";
import { db } from "../db/aquiferDb";

const demo = "DEMO-COMMUNITY";

async function seed() {
  await db.transaction("rw", db.tables, async () => {
    if (await db.waterSources.get(demo)) return;
    const yesterday = new Date(Date.now() - 86400000)
      .toISOString()
      .slice(0, 10);
    for (const [i, id] of [
      demo,
      "DEMO-BACKUP",
      "DEMO-H1",
      "DEMO-H2",
      "DEMO-H3",
    ].entries()) {
      await db.waterSources.add({
        source_id: id,
        external_id: id,
        namespace: "demo",
        country: "Demo",
        latitude: 23.78 + i * 0.00008,
        longitude: 90.62,
        location_precision: "fictional",
        source_type: "drinking_well",
        ownership: "community",
        sharing_status: "confirmed",
        operational_status: "functional",
        preferred_language: "en",
        provenance: "Fictional demonstration scenario",
        data_scope: "demo",
      });
      if (i < 2) {
        await db.measurements.add({
          source_id: id,
          measurement_id: `${id}-baseline`,
          analyte: "arsenic",
          value: 4 + i,
          normalized_ug_l: 4 + i,
          original_unit: "µg/L",
          collection_date: yesterday,
          verification_status: "verified",
          method: "lab",
          dataset_id: "demo",
          provenance: "Fictional demonstration scenario",
          data_scope: "demo",
        });
      } else {
        await db.interventionPlans.add({
          plan_id: id,
          demand_location_id: id,
          candidate_source_id: demo,
          supporting_measurement_id: `${demo}-baseline`,
          distance_m: i * 8.9,
          access_verified: true,
          geographical_status: "verified",
          status: "active",
          status_history: [
            {
              status: "active",
              at: new Date().toISOString(),
              reason: "Fictional baseline demo plan",
              measurement_id: `${demo}-baseline`,
            },
          ],
          last_reviewed: new Date().toISOString(),
          data_scope: "demo",
        });
      }
    }
  });
}

export default function Replay({ settings }: { settings: Settings }) {
  const local = useWorkspace();
  const [pairs, set] = useState<ReturnType<typeof matchIndia>>([]),
    [run, start] = useState(false),
    [error, say] = useState("");
  const [report, show] = useState<InvalidationReport>(),
    [level, edit] = useState("85");
  const [scope, filter] = useState("all"),
    [term, search] = useState("");

  const tasks = local.tasks
    .filter(
      (t) =>
        (scope === "all" || t.status === scope) &&
        t.source_id.toLowerCase().includes(term.toLowerCase().trim()),
    )
    .sort(
      (a, b) =>
        a.priority - b.priority || a.source_id.localeCompare(b.source_id),
    );

  const summary =
    settings.threshold === 50 ? transitions["50"] : transitions["10"];
  const meta = transitions.meta;
  const changes = pairs.filter(
    (p) => p.before > settings.threshold !== p.after > settings.threshold,
  );
  const upward = changes.filter((p) => p.after > settings.threshold);
  const ready = local.sources.some((s) => s.source_id === demo);
  const history = local.measurements
    .filter((m) => m.source_id === demo)
    .sort((a, b) => a.collection_date.localeCompare(b.collection_date));

  async function submit() {
    const m = history[0];
    if (!m) return;
    const num = Number(level);
    if (!Number.isFinite(num) || num < 0) return;
    show(
      await applyBatch(
        {
          sources: [],
          measurements: [
            {
              ...m,
              value: num,
              normalized_ug_l: num,
              collection_date: new Date().toISOString().slice(0, 10),
              measurement_id: `demo-${Date.now()}-${num}`,
              provenance: "Fictional demonstration test entry",
              data_scope: "demo",
            },
          ],
        },
        settings,
      ),
    );
  }

  async function resetDemo() {
    await clearDemoWorkspace();
    show(undefined);
    say("");
  }

  return (
    <div className="intake replay">
      <div className="intro">
        <div>
          <h1>Measurement replay & invalidation</h1>
          <p>
            Compare Indian monitoring stations across seasons (separate from
            Bangladesh drinking wells) and test plan invalidation in an isolated
            fictional demonstration.
          </p>
        </div>
      </div>
      <div className="tools">
        <aside className="sheet">
          <small>
            <CloudRain size={19} />
            INDIA · CGWB 2024 ·{" "}
            {pairs.length ? "LOCAL CSV REPLAY" : "PRECOMPUTED AGGREGATE STATS"}
          </small>
          <h2>Monsoon replay</h2>
          <div className="readout">
            <div>
              <strong>
                {(pairs.length || summary.total).toLocaleString()}
              </strong>
              Matched monitoring stations
            </div>
            <div>
              <strong>
                {pairs.length
                  ? pairs.filter((p) => p.before > settings.threshold).length
                  : summary.before}
              </strong>
              Above {settings.threshold} µg/L pre-monsoon
            </div>
          </div>
          <p>
            <strong>Monitoring stations only</strong> — not verified household
            drinking-water wells.{" "}
            {!pairs.length &&
              `Bundled view shows precomputed statistics (${meta.pre_monsoon_zero_count} pre / ${meta.post_monsoon_zero_count} post reported as 0.0 ppb, likely below detection limit). Supply the CSV locally for row-level replay.`}
          </p>
          <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
            <a
              href={meta.processed_csv_url}
              target="_blank"
              rel="noreferrer"
            >
              Download processed 2024 CSV ↗
            </a>
            <a href={meta.official_url} target="_blank" rel="noreferrer">
              CGWB official source ↗
            </a>
          </div>
          <label>
            Open the complete 2024 CSV locally for row-level replay
            <input
              type="file"
              accept=".csv"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                try {
                  set(matchIndia(await f.text()));
                  start(false);
                  say("");
                } catch (err) {
                  set([]);
                  say(String(err instanceof Error ? err.message : err));
                }
              }}
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <button disabled={run} onClick={() => start(true)}>
            {pairs.length
              ? "Replay post-monsoon station transitions"
              : "Show precomputed seasonal transitions"}
          </button>
          {run && (
            <>
              <h2>
                {pairs.length ? changes.length : summary.up + summary.down}{" "}
                crossings · {pairs.length ? upward.length : summary.up} upward ·{" "}
                {pairs.length
                  ? changes.length - upward.length
                  : summary.down}{" "}
                downward
              </h2>
              <p>
                {pairs.length
                  ? "Computed locally from your supplied CGWB 2024 CSV."
                  : "Precomputed aggregate summary only (individual records are not bundled). Load the CSV locally to export station-level review rows."}
              </p>
              <button
                disabled={!changes.length}
                onClick={() =>
                  csv(
                    "india-cgwb-station-review",
                    changes.map((p) => ({
                      data_scope: "historical_monitoring_stations",
                      source_type: "monitoring_well",
                      ...p,
                      threshold_ug_l: settings.threshold,
                      action:
                        p.after > settings.threshold
                          ? "Priority monitoring review"
                          : "Verify seasonal decrease",
                      provenance:
                        "CGWB 2024 processed CSV (monitoring stations only, not household wells)",
                    })),
                  )
                }
              >
                Export station review CSV
              </button>
            </>
          )}
        </aside>
        <aside className="sheet">
          <small>
            <Route size={19} />
            FICTIONAL DEMONSTRATION · ISOLATED DEMO- NAMESPACE
          </small>
          <h2>Plan suspension</h2>
          <div className="readout">
            <div>
              <strong>3</strong>Fictional demo households
            </div>
            <div>
              <strong>
                {
                  local.plans.filter(
                    (p) =>
                      p.status === "suspended" &&
                      (p.data_scope === "demo" ||
                        p.demand_location_id.startsWith("DEMO-")),
                  ).length
                }
              </strong>
              Suspended demo plans
            </div>
          </div>
          <p>
            <strong>Fictional scenario only:</strong> isolated from real local
            imports. Recording an elevated test suspends dependent active plans,
            preserves prior evidence, and leaves replacement candidates{" "}
            <strong>pending verification</strong> (never auto-approved).
            Changing the threshold, radius, or freshness policy above also
            reevaluates active plans automatically.
          </p>
          {!ready ? (
            <button onClick={() => seed().catch((e) => say(String(e)))}>
              Load fictional demo plans
            </button>
          ) : (
            <>
              <p>
                Fictional community well history{" "}
                {history.map((m) => (
                  <span className="historyLine" key={m.measurement_id}>
                    {m.collection_date} · {m.normalized_ug_l} µg/L ({m.method})
                  </span>
                ))}
              </p>
              <label>
                New demo reading (µg/L)
                <input
                  type="number"
                  min="0"
                  value={level}
                  onChange={(e) => edit(e.target.value)}
                />
              </label>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  disabled={!level || !Number.isFinite(+level) || +level < 0}
                  onClick={() => submit().catch((e) => say(String(e)))}
                >
                  Record demo test
                </button>
                <button
                  className="plain"
                  onClick={() => resetDemo().catch((e) => say(String(e)))}
                >
                  <RotateCcw size={15} />
                  Reset demo
                </button>
              </div>
              {report && (
                <p role="status">
                  {report.suspended_plan_ids.length} newly suspended ·{" "}
                  {report.replacements.length} pending candidate(s) (unverified)
                  · {Math.round(report.elapsed_ms)} ms
                </p>
              )}
              {local.plans
                .filter(
                  (p) =>
                    p.data_scope === "demo" ||
                    p.demand_location_id.startsWith("DEMO-"),
                )
                .map((p) => (
                  <div key={p.plan_id}>
                    {p.demand_location_id} → {p.candidate_source_id}{" "}
                    <b>{p.status}</b>
                    {p.status === "pending" && " (awaiting field verification)"}
                    {p.suspension_reason && ` · ${p.suspension_reason}`}
                  </div>
                ))}
            </>
          )}
        </aside>
      </div>
      <div className="sheet queue">
        <div className="head">
          <h2>Field verification queue</h2>
          <span>
            {tasks.length} of {local.tasks.length}
          </span>
          <select
            aria-label="Task status"
            value={scope}
            onChange={(e) => filter(e.target.value)}
          >
            <option value="all">All tasks</option>
            <option value="open">Open</option>
            <option value="completed">Completed</option>
          </select>
          <input
            aria-label="Find task"
            placeholder="Find well ID"
            value={term}
            onChange={(e) => search(e.target.value)}
          />
          <button
            disabled={!tasks.length}
            onClick={() =>
              csv(
                "fieldwork-queue",
                tasks.map((t) => ({
                  ...t,
                  data_scope:
                    t.data_scope ??
                    (t.source_id.startsWith("DEMO-") ? "demo" : "operational"),
                  note: "Task completion tracks follow-up only and does not certify drinking-water safety",
                })),
              )
            }
          >
            Export CSV
          </button>
          <button
            className="plain"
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
            <Download size={15} />
            Backup JSON
          </button>
          <button disabled={!tasks.length} onClick={() => window.print()}>
            Print manifest / PDF
          </button>
        </div>
        <p className="notice" style={{ margin: "0 0 10px" }}>
          Local browser storage only (no cross-device notification or shared
          server sync). Completing a task records field follow-up only — it
          never certifies drinking-water safety.
        </p>
        {!local.tasks.length && (
          <div className="noTasks">
            <ClipboardList size={28} />
            <div>
              <b>No field checks yet</b>
              <p>
                Import readings or run the fictional demo to generate
                verification tasks.
              </p>
            </div>
          </div>
        )}
        {local.tasks.length > 0 && !tasks.length && (
          <p className="noTasks">No matching tasks</p>
        )}
        {tasks.length > 0 && (
          <div className="task labels">
            <span>Well ID</span>
            <span>Reason</span>
            <span>Plans</span>
            <span>Status</span>
            <span>Action</span>
          </div>
        )}
        {tasks.map((t) => (
          <div key={t.task_id} className="task">
            <b>
              {t.source_id}
              {(t.data_scope === "demo" || t.source_id.startsWith("DEMO-")) &&
                " [DEMO]"}
            </b>
            <span>
              {t.reason.replaceAll("_", " ")}
              {t.detail ? ` — ${t.detail}` : ""}
            </span>
            <span>{t.affected_plans_count}</span>
            <span>{t.status}</span>
            <button
              onClick={() =>
                db.verificationTasks.update(t.task_id, {
                  status: t.status === "open" ? "completed" : "open",
                })
              }
            >
              {t.status === "open" ? "Complete" : "Reopen"}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
