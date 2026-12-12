import { ClipboardList, CloudRain, Route } from "lucide-react";
import transitions from "../data/transitions.json";
import { useState } from "react";
import { matchIndia } from "../engine/replay";
import type { Settings, InvalidationReport } from "../types/aquifer";
import { useWorkspace } from "../data/workspace";
import { applyBatch } from "../engine/invalidation";
import { csv } from "../components/export";
import { db } from "../db/aquiferDb";
const demo = "DEMO-COMMUNITY";
async function seed() {
  await db.transaction("rw", db.tables, async () => {
    if (await db.waterSources.get(demo)) return;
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
        country: "Demo",
        latitude: 23.78 + i * 0.00008,
        longitude: 90.62,
        location_precision: "fictional",
        source_type: "drinking_well",
        ownership: "community",
        sharing_status: "confirmed",
        operational_status: "functional",
        preferred_language: "en",
      });
      if (i < 2)
        await db.measurements.add({
          source_id: id,
          measurement_id: id,
          analyte: "arsenic",
          value: 4 + i,
          normalized_ug_l: 4 + i,
          original_unit: "µg/L",
          collection_date: new Date(Date.now() - 86400000)
            .toISOString()
            .slice(0, 10),
          verification_status: "verified",
          method: "lab",
          dataset_id: "demo",
        });
      else
        await db.interventionPlans.add({
          plan_id: id,
          demand_location_id: id,
          candidate_source_id: demo,
          supporting_measurement_id: demo,
          distance_m: i * 8.9,
          access_verified: true,
          status: "active",
          last_reviewed: new Date().toISOString(),
        });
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
  const summary = transitions[settings.threshold];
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
    show(
      await applyBatch(
        {
          sources: [],
          measurements: [
            {
              ...m,
              value: +level,
              normalized_ug_l: +level,
              collection_date: new Date().toISOString().slice(0, 10),
              measurement_id: crypto.randomUUID(),
            },
          ],
        },
        settings,
      ),
    );
  }
  return (
    <div className="intake replay">
      <div className="intro">
        <div>
          <h1>Measurement replay</h1>
          <p>Compare survey periods and trace the impact of a new test.</p>
        </div>
      </div>
      <div className="tools">
        <aside className="sheet">
          <small>
            <CloudRain size={19} />
            INDIA · CGWB 2024
          </small>
          <h2>Monsoon replay</h2>
          <div className="readout">
            <div>
              <strong>
                {(pairs.length || summary.total).toLocaleString()}
              </strong>
              Matched stations
            </div>
            <div>
              <strong>
                {pairs.length
                  ? pairs.filter((p) => p.before > settings.threshold).length
                  : summary.before}
              </strong>
              Above {settings.threshold} µg/L before monsoon
            </div>
          </div>
          <a
            href="https://github.com/josharu/Ground-Water-Analysis-in-India/blob/main/data/processed/CGWB_Groundwater_Quality_2024_Cleaned.csv"
            target="_blank"
            rel="noreferrer"
          >
            Download the source CSV ↗
          </a>
          <label>
            Open the complete 2024 file locally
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
                  say(String(err));
                }
              }}
            />
          </label>
          {error}
          <button disabled={run} onClick={() => start(true)}>
            {pairs.length
              ? "Import post-monsoon batch"
              : "Replay offline summary"}
          </button>
          {run && (
            <>
              <h2>
                {pairs.length ? changes.length : summary.up + summary.down}{" "}
                crossings · {pairs.length ? upward.length : summary.up} upward
              </h2>
              <p>
                Monitoring stations only. Load the complete CSV to export
                station tasks with fluoride, nitrate, iron and uranium.
              </p>
              <button
                disabled={!changes.length}
                onClick={() =>
                  csv(
                    "station-review",
                    changes.map((p) => ({
                      ...p,
                      action:
                        p.after > settings.threshold
                          ? "Priority retest"
                          : "Verify change",
                    })),
                  )
                }
              >
                Export verification tasks
              </button>
            </>
          )}
        </aside>
        <aside className="sheet">
          <small>
            <Route size={19} />
            FICTIONAL HOUSEHOLDS
          </small>
          <h2>Plan suspension</h2>
          <div className="readout">
            <div>
              <strong>3</strong>Demo households
            </div>
            <div>
              <strong>
                {
                  local.plans.filter(
                    (p) =>
                      p.status === "suspended" &&
                      p.demand_location_id.startsWith("DEMO-"),
                  ).length
                }
              </strong>
              Suspended plans
            </div>
          </div>
          <p>
            Follow three household plans when a shared well receives a new test.
            Demo records stay on this device.
          </p>
          {!ready ? (
            <button onClick={() => seed().catch((e) => say(String(e)))}>
              Load demo plans
            </button>
          ) : (
            <>
              <p>
                Community well history ·{" "}
                {history.map((m) => m.normalized_ug_l).join(" → ")} µg/L
              </p>
              <label>
                New reading (µg/L)
                <input
                  type="number"
                  min="0"
                  value={level}
                  onChange={(e) => edit(e.target.value)}
                />
              </label>
              <button
                disabled={!level || !Number.isFinite(+level) || +level < 0}
                onClick={() => submit().catch((e) => say(String(e)))}
              >
                Record demo test
              </button>
              {report && (
                <p role="status">
                  {report.suspended_plan_ids.length} newly suspended ·{" "}
                  {report.replacements.length} pending alternatives ·{" "}
                  {Math.round(report.elapsed_ms)} ms
                </p>
              )}
              {local.plans
                .filter((p) => p.demand_location_id.startsWith("DEMO-"))
                .map((p) => (
                  <div key={p.plan_id}>
                    {p.demand_location_id} → {p.candidate_source_id}{" "}
                    <b>{p.status}</b>
                  </div>
                ))}
            </>
          )}
        </aside>
      </div>
      <div className="sheet queue">
        <div className="head">
          <h2>Field verification queue</h2>
          {local.tasks.length} tasks
          <button
            disabled={!local.tasks.length}
            onClick={() => csv("fieldwork", local.tasks)}
          >
            Export CSV
          </button>
          <button disabled={!local.tasks.length} onClick={() => window.print()}>
            Print manifest / PDF
          </button>
        </div>
        {!local.tasks.length && (
          <div className="noTasks">
            <ClipboardList size={28} />
            <div>
              <b>No field checks yet</b>
              <p>
                Import readings or record a demo test to create verification
                tasks.
              </p>
            </div>
          </div>
        )}
        {local.tasks.map((t) => (
          <div key={t.task_id} className="foot">
            {t.source_id} · {t.reason.replaceAll("_", " ")} ·{" "}
            {t.affected_plans_count} affected plans · {t.status}{" "}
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
