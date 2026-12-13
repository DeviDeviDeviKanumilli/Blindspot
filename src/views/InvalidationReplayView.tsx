import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  Download,
  FileUp,
  Play,
  Printer,
  RotateCcw,
  Search,
} from "lucide-react";
import transitions from "../data/transitions.json";
import hsPaired from "../data/hs_paired_validation.json";
import caGamaMeta from "../data/ca_gama_meta.json";
import usgsMeta from "../data/usgs_wqp_meta.json";
import gemstatMeta from "../data/gemstat_gw_meta.json";
import bdMeta from "../data/bd_meta.json";
import { useEffect, useMemo, useState } from "react";
import { matchIndia } from "../engine/replay";
import type {
  Settings,
  InvalidationReport,
  VerificationTask,
} from "../types/aquifer";
import { clearDemoWorkspace, useWorkspace } from "../data/workspace";
import { applyBatch } from "../engine/invalidation";
import { csv, exportJsonBackup } from "../components/export";
import { db } from "../db/aquiferDb";
import RiskMap from "./review/RiskMap";
import CalibrationChart from "./review/CalibrationChart";
import { regionBreakdown, RISK_LIGHT, type RiskWell } from "./review/risk";
import "./review/review.css";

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

const pct = (v: number, d = 1) => `${(v * 100).toFixed(d)}%`;
const ciText = (arr: number[]) =>
  `${(arr[0] * 100).toFixed(1)}–${(arr[1] * 100).toFixed(1)}%`;
const isDemo = (t: { data_scope?: string; source_id: string }) =>
  t.data_scope === "demo" || t.source_id.startsWith("DEMO-");

const REASONS: Record<string, string> = {
  threshold_exceeded: "Reading above threshold",
  stale_test: "Test is out of date",
  missing_permission: "Confirm access to replacement",
  no_alternative: "No replacement well nearby",
  conflicting_evidence: "Conflicting readings",
  unresolved_location: "Location unconfirmed",
};
const reasonText = (r: string) => REASONS[r] ?? r.replaceAll("_", " ");

function priorityLabel(p: number) {
  return p <= 1 ? "high" : p === 2 ? "medium" : "low";
}

function Disclosure({
  title,
  hint,
  children,
  open,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
  open?: boolean;
}) {
  return (
    <details className="rv-disclosure" open={open}>
      <summary>
        <span>
          <b>{title}</b>
          {hint && <small>{hint}</small>}
        </span>
        <ChevronDown size={18} aria-hidden />
      </summary>
      <div className="rv-disclosureBody">{children}</div>
    </details>
  );
}

export default function Replay({
  settings,
  update,
}: {
  settings: Settings;
  update?: (next: Settings) => void;
}) {
  const local = useWorkspace();
  const threshold = settings.threshold;
  const [pairs, set] = useState<ReturnType<typeof matchIndia>>([]),
    [run, start] = useState(false),
    [error, say] = useState("");
  const [report, show] = useState<InvalidationReport>(),
    [level, edit] = useState("85");
  const [scope, filter] = useState<"all" | "open" | "completed">("open"),
    [term, search] = useState("");
  const [wells, setWells] = useState<RiskWell[]>([]);
  const [focus, setFocus] = useState<string | null>(null);
  const [showAllRegions, setShowAllRegions] = useState(false);
  const [hovered, setHovered] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Araihazar historical laboratory survey, loaded lazily (shared chunk with the map).
  useEffect(() => {
    let live = true;
    Promise.all([import("../data/bd.json"), import("../data/villages.json")])
      .then(([rowsMod, villagesMod]) => {
        if (!live) return;
        const rows = rowsMod.default as [string, number, number, number][];
        const villages = villagesMod.default as Record<string, string>;
        setWells(
          rows.map(([id, lat, lng, value]) => ({
            id: `BD-${id}`,
            lat,
            lng,
            value,
            place: villages[`BD-${id}`] || "Unrecorded",
          })),
        );
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  const regions = useMemo(
    () => regionBreakdown(wells, threshold),
    [wells, threshold],
  );
  const exceeding = useMemo(
    () => wells.filter((w) => w.value > threshold).length,
    [wells, threshold],
  );
  const severe = useMemo(
    () => wells.filter((w) => w.value > 50).length,
    [wells],
  );

  const latestReading = useMemo(() => {
    const byId = new Map<string, number>();
    const latest = new Map<string, { date: string; v: number }>();
    for (const m of local.measurements) {
      byId.set(m.measurement_id, m.normalized_ug_l);
      const prev = latest.get(m.source_id);
      if (!prev || m.collection_date >= prev.date)
        latest.set(m.source_id, {
          date: m.collection_date,
          v: m.normalized_ug_l,
        });
    }
    return (t: VerificationTask) =>
      (t.evidence_id ? byId.get(t.evidence_id) : undefined) ??
      latest.get(t.source_id)?.v;
  }, [local.measurements]);

  const openTasks = local.tasks.filter((t) => t.status === "open");
  const highPriority = openTasks.filter((t) => t.priority <= 1).length;
  const tasks = local.tasks
    .filter(
      (t) =>
        (scope === "all" || t.status === scope) &&
        t.source_id.toLowerCase().includes(term.toLowerCase().trim()),
    )
    .sort(
      (a, b) =>
        (a.status === b.status ? 0 : a.status === "open" ? -1 : 1) ||
        a.priority - b.priority ||
        a.source_id.localeCompare(b.source_id),
    );

  const summary = threshold === 50 ? transitions["50"] : transitions["10"];
  const meta = transitions.meta;
  const changes = pairs.filter(
    (p) => p.before > threshold !== p.after > threshold,
  );
  const upward = changes.filter((p) => p.after > threshold);
  const ready = local.sources.some((s) => s.source_id === demo);
  const history = local.measurements
    .filter((m) => m.source_id === demo)
    .sort((a, b) => a.collection_date.localeCompare(b.collection_date));
  const demoPlans = local.plans.filter(
    (p) => p.data_scope === "demo" || p.demand_location_id.startsWith("DEMO-"),
  );
  const suspendedDemo = demoPlans.filter(
    (p) => p.status === "suspended",
  ).length;

  const strict =
    threshold === 50 ? hsPaired.thresholds["50"] : hsPaired.thresholds["10"];
  const inclusive =
    threshold === 50
      ? hsPaired.thresholds["50_kit_ge"]
      : hsPaired.thresholds["10_kit_ge"];
  const bins = hsPaired.by_kit_category.map((row) => ({
    kit: row.kit_ug_l,
    n: row.n,
    rate: threshold === 50 ? row.lab_gt_50_rate : row.lab_gt_10_rate,
    ci: (threshold === 50 ? row.lab_gt_50_ci95 : row.lab_gt_10_ci95) as [
      number,
      number,
    ],
    count: threshold === 50 ? row.lab_gt_50_count : row.lab_gt_10_count,
  }));

  const crossings = [
    {
      name: "California GAMA municipal",
      kind: "Untreated public-supply wells",
      crossed:
        caGamaMeta.temporal_crossings_municipal[threshold === 50 ? "50" : "10"]
          .any_consecutive,
      of: caGamaMeta.multi_date_municipal_wells,
      href: "#map/us-ca-gama",
    },
    {
      name: "UNEP GEMStat",
      kind: `Groundwater stations · ${gemstatMeta.country_count} countries`,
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
      kind: "Monitoring stations · pre → post monsoon",
      crossed: pairs.length ? changes.length : summary.up + summary.down,
      of: pairs.length || summary.total,
      href: "#replay/india",
    },
  ];
  const maxShare = Math.max(...crossings.map((c) => c.crossed / c.of));

  async function recordDemoReading(value: number) {
    const m = (
      await db.measurements.where("source_id").equals(demo).toArray()
    ).sort((a, b) => a.collection_date.localeCompare(b.collection_date))[0];
    if (!m) return;
    show(
      await applyBatch(
        {
          sources: [],
          measurements: [
            {
              ...m,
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

  async function submit() {
    const num = Number(level);
    if (!Number.isFinite(num) || num < 0) return;
    await recordDemoReading(num);
  }

  // Empty-state shortcut: seed the fictional scenario and record an elevated test.
  async function runDemo() {
    setBusy(true);
    try {
      await seed();
      await recordDemoReading(85);
      filter("open");
    } catch (e) {
      say(String(e));
    } finally {
      setBusy(false);
    }
  }

  async function resetDemo() {
    await clearDemoWorkspace();
    show(undefined);
    say("");
  }

  const visibleRegions = showAllRegions ? regions : regions.slice(0, 5);
  const bands = {
    below: wells.length - exceeding,
    above: exceeding - severe,
    severe,
  };
  const totalCrossings = crossings.reduce((s, c) => s + c.crossed, 0);
  const totalRepeat = crossings.reduce((s, c) => s + c.of, 0);
  const share = wells.length ? exceeding / wells.length : 0;
  const mostlyUnsafe = regions.filter((r) => r.n >= 5 && r.share > 0.5).length;

  return (
    <div className="rv">
      <div className="rv-title">
        <div>
          <h1>
            Arsenic review
          </h1>
          <p>
            Historical well results and follow-up testing
          </p>
        </div>
        <div className="rv-titleSide">
          <div className="rv-threshold">
            <span id="rv-th-label">Arsenic threshold</span>
            <div
              className="rv-segmented"
              role="group"
              aria-labelledby="rv-th-label"
            >
              {([10, 50] as const).map((v) => (
                <button
                  key={v}
                  aria-pressed={threshold === v}
                  disabled={!update}
                  onClick={() => update?.({ ...settings, threshold: v })}
                >
                  {v} µg/L
                </button>
              ))}
            </div>
            <small>
              {threshold === 10 ? "WHO guideline" : "Bangladesh standard"}
            </small>
          </div>
          <a className="rv-btn secondary" href="#ingest">
            <FileUp size={16} aria-hidden />
            Import readings
          </a>
        </div>
      </div>

      <section className="rv-aerial" aria-label="Geographic risk">
        <div className="rv-aerialMap">
          <RiskMap
            wells={wells}
            threshold={threshold}
            focus={focus}
            highlight={hovered ?? focus}
          />
          <div className="rv-mapTag">
            <b>Araihazar, Bangladesh</b>
            <span>
              Historical survey · test dates unavailable
            </span>
          </div>
          <ul className="rv-mapLegend" aria-label="Legend">
            <li>
              <i style={{ background: RISK_LIGHT.below }} />≤ {threshold}
            </li>
            {threshold < 50 && (
              <li>
                <i style={{ background: RISK_LIGHT.above }} />
                &gt;{threshold} to 50
              </li>
            )}
            <li>
              <i style={{ background: RISK_LIGHT.severe }} />
              &gt; 50 µg/L
            </li>
          </ul>
        </div>
        <aside className="rv-ledger">
          <p className="rv-ledgerLabel">Wells above {threshold} µg/L</p>
          <p className="rv-hero">
            {wells.length ? Math.round(share * 100) : "—"}
            <em>%</em>
          </p>
          <p className="rv-ledgerSub">
            {wells.length
              ? `${exceeding.toLocaleString()} of ${wells.length.toLocaleString()} surveyed wells`
              : "Loading survey…"}
          </p>
          <div className="rv-dist" aria-hidden={!wells.length}>
            <div className="rv-distBar">
              {(["below", "above", "severe"] as const).map((b) =>
                bands[b] > 0 ? (
                  <span
                    key={b}
                    style={{
                      flexGrow: bands[b],
                      background: RISK_LIGHT[b],
                    }}
                  />
                ) : null,
              )}
            </div>
            <dl className="rv-distKey">
              <div>
                <dt>≤ {threshold}</dt>
                <dd>{bands.below.toLocaleString()}</dd>
              </div>
              {threshold < 50 && (
                <div>
                  <dt>&gt;{threshold} to 50</dt>
                  <dd>{bands.above.toLocaleString()}</dd>
                </div>
              )}
              <div>
                <dt>&gt; 50</dt>
                <dd>{bands.severe.toLocaleString()}</dd>
              </div>
            </dl>
          </div>
          <div className="rv-villages" id="top-villages">
            <div className="rv-villagesHead">
              <h2>Village comparison</h2>
              {focus ? (
                <button className="rv-textBtn" onClick={() => setFocus(null)}>
                  Show all
                </button>
              ) : (
                <span>wells above</span>
              )}
            </div>
            <ol
              className="rv-villageList"
              data-all={showAllRegions}
              onMouseLeave={() => setHovered(null)}
            >
              {visibleRegions.map((r) => (
                <li key={r.place}>
                  <button
                    aria-pressed={focus === r.place}
                    onMouseEnter={() => setHovered(r.place)}
                    onFocus={() => setHovered(r.place)}
                    onBlur={() => setHovered(null)}
                    onClick={() => setFocus(focus === r.place ? null : r.place)}
                  >
                    <span className="rv-vName">{r.place}</span>
                    <span className="rv-vBar" aria-hidden>
                      <span
                        style={{
                          width: `${r.share * 100}%`,
                          background:
                            r.severe > r.above / 2
                              ? RISK_LIGHT.severe
                              : RISK_LIGHT.above,
                        }}
                      />
                    </span>
                    <span className="rv-vNum">
                      {r.above}
                      <small>/{r.n}</small>
                    </span>
                  </button>
                </li>
              ))}
            </ol>
            <button
              className="rv-textBtn"
              onClick={() => setShowAllRegions((v) => !v)}
            >
              {showAllRegions
                ? "Top villages only"
                : `All ${regions.length} villages`}
            </button>
          </div>
        </aside>
      </section>

      <section className="rv-readout" aria-label="Summary">
        <a className="rv-read" href="#replay/queue">
          <span className="rv-readLabel">Open field checks</span>
          <strong>{openTasks.length}</strong>
          <span className="rv-readSub">
            {openTasks.length
              ? `${highPriority} high priority`
              : "Nothing waiting"}
            <ArrowRight size={14} aria-hidden />
          </span>
        </a>
        <a className="rv-read" href="#replay/calibration">
          <span className="rv-readLabel">Field-kit sensitivity</span>
          <strong>{pct(strict.sensitivity)}</strong>
          <span className="rv-readSub">
            {strict.fn} unsafe wells missed of {strict.tp + strict.fn}
          </span>
        </a>
        <a className="rv-read" href="#replay/top-villages">
          <span className="rv-readLabel">Majority above threshold</span>
          <strong className="hot">{mostlyUnsafe}</strong>
          <span className="rv-readSub">
            villages with over half of wells above {threshold} µg/L
          </span>
        </a>
        <a className="rv-read" href="#replay/trends">
          <span className="rv-readLabel">Threshold crossings</span>
          <strong>{totalCrossings.toLocaleString()}</strong>
          <span className="rv-readSub">
            of {totalRepeat.toLocaleString()} repeat-tested sites, 4 networks
          </span>
        </a>
      </section>

      <section className="rv-section" id="queue">
        <div className="rv-sectionHead">
          <div>
            <h2>Field verification queue</h2>
            <p>
              {openTasks.length} open · {local.tasks.length - openTasks.length}{" "}
              visited · saved on this device only
            </p>
          </div>
          <div className="rv-tools">
            <div className="rv-segmented" role="group" aria-label="Task status">
              {(["open", "completed", "all"] as const).map((s) => (
                <button
                  key={s}
                  aria-pressed={scope === s}
                  onClick={() => filter(s)}
                >
                  {s === "all" ? "All" : s === "open" ? "Open" : "Visited"}
                </button>
              ))}
            </div>
            <label className="rv-search">
              <Search size={15} aria-hidden />
              <input
                aria-label="Find task"
                placeholder="Find well ID"
                value={term}
                onChange={(e) => search(e.target.value)}
              />
            </label>
            <button
              className="rv-btn secondary"
              disabled={!tasks.length}
              onClick={() =>
                csv(
                  "fieldwork-queue",
                  tasks.map((t) => ({
                    ...t,
                    data_scope:
                      t.data_scope ?? (isDemo(t) ? "demo" : "operational"),
                    note: "Task completion tracks follow-up only and does not certify drinking-water safety",
                  })),
                )
              }
            >
              <Download size={16} aria-hidden />
              Export
            </button>
            <button
              className="rv-btn secondary"
              disabled={!tasks.length}
              onClick={() => window.print()}
            >
              <Printer size={16} aria-hidden />
              Print
            </button>
          </div>
        </div>

        <div className="rv-panel">
          {!local.tasks.length ? (
            <div className="rv-empty">
              <div className="rv-emptyCopy">
                <h3>No field checks yet</h3>
                <p>
                  A check is queued when an imported reading crosses the
                  threshold, evidence goes stale, or a household plan loses the
                  well it depends on.
                </p>
                <div className="rv-emptyActions">
                  <a className="rv-btn primary" href="#ingest">
                    <FileUp size={16} aria-hidden />
                    Import readings
                  </a>
                  <button
                    className="rv-btn secondary"
                    disabled={busy}
                    onClick={runDemo}
                  >
                    <Play size={15} aria-hidden />
                    {busy ? "Loading demo…" : "Run the demo scenario"}
                  </button>
                </div>
                <small>
                  The demo records an 85 µg/L test on a fictional DEMO- well,
                  kept apart from real imports.
                </small>
              </div>
              <ol className="rv-emptySteps" aria-label="How checks are created">
                <li>
                  <b>New reading</b>
                  <span>85 µg/L on a community well</span>
                </li>
                <li>
                  <b>Plans suspended</b>
                  <span>3 households lose their safe source</span>
                </li>
                <li>
                  <b>Checks queued</b>
                  <span>
                    confirm the reading, verify access to a replacement
                  </span>
                </li>
              </ol>
            </div>
          ) : !tasks.length ? (
            <div className="rv-empty compact">
              <p>
                No{" "}
                {scope === "all" ? "" : scope === "open" ? "open" : "visited"}{" "}
                checks{term ? ` match “${term}”` : ""}.
              </p>
            </div>
          ) : (
            <div className="rv-tableWrap">
              <table className="rv-table rv-tasks">
                <thead>
                  <tr>
                    <th>Priority</th>
                    <th>Well</th>
                    <th>Why</th>
                    <th className="num">Reading</th>
                    <th className="num">Plans</th>
                    {scope !== "open" && <th>Status</th>}
                    <th className="act">
                      <span className="sr">Action</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {tasks.map((t) => {
                    const p = priorityLabel(t.priority);
                    const v = latestReading(t);
                    return (
                      <tr key={t.task_id} data-status={t.status}>
                        <td>
                          <span className={`rv-prio p-${p}`}>
                            <i aria-hidden />
                            {p[0].toUpperCase() + p.slice(1)}
                          </span>
                        </td>
                        <td>
                          <span className="rv-well">{t.source_id}</span>
                          {isDemo(t) && <span className="rv-tag">Demo</span>}
                        </td>
                        <td className="rv-reason">
                          <span>{reasonText(t.reason)}</span>
                          {t.detail && <small>{t.detail}</small>}
                        </td>
                        <td className="num">
                          {v === undefined ? (
                            <span className="muted">—</span>
                          ) : (
                            <span
                              className={
                                v > threshold ? "rv-reading hot" : "rv-reading"
                              }
                            >
                              {v.toLocaleString()} <small>µg/L</small>
                            </span>
                          )}
                        </td>
                        <td className="num">{t.affected_plans_count}</td>
                        {scope !== "open" && (
                          <td>
                            <span className={`rv-status ${t.status}`}>
                              {t.status === "open"
                                ? "Awaiting visit"
                                : "Visited"}
                            </span>
                          </td>
                        )}
                        <td className="act">
                          {t.status === "open" ? (
                            <button
                              className={`rv-btn ${p === "high" ? "primary" : "secondary"} sm`}
                              onClick={() =>
                                db.verificationTasks.update(t.task_id, {
                                  status: "completed",
                                })
                              }
                            >
                              <Check size={15} aria-hidden />
                              Mark visited
                            </button>
                          ) : (
                            <button
                              className="rv-btn ghost sm"
                              onClick={() =>
                                db.verificationTasks.update(t.task_id, {
                                  status: "open",
                                })
                              }
                            >
                              <RotateCcw size={14} aria-hidden />
                              Reopen
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <p className="rv-footnote">
          Marking a well visited records the follow-up only. It never certifies
          the water as safe to drink.
        </p>
      </section>

      <section className="rv-section" id="calibration">
        <div className="rv-sectionHead">
          <div>
            <h2>Field kit accuracy</h2>
            <p>
              {hsPaired.valid_pairs} Araihazar wells tested with both the kit
              and a laboratory · kit &gt; {threshold} vs lab &gt; {threshold}{" "}
              µg/L
            </p>
          </div>
          <div className="rv-tools">
            <button
              className="rv-btn secondary"
              onClick={() =>
                csv(
                  "hydroshare-dataset1-kit-calibration",
                  hsPaired.by_kit_category.map((row) => ({
                    dataset_id: hsPaired.dataset_id,
                    kit_category_ug_l: row.kit_ug_l,
                    sample_size: row.n,
                    lab_median_ug_l: row.lab_median_ug_l,
                    lab_gt_10_pct: (row.lab_gt_10_rate * 100).toFixed(1),
                    lab_gt_10_ci95: `${(row.lab_gt_10_ci95[0] * 100).toFixed(1)}%-${(row.lab_gt_10_ci95[1] * 100).toFixed(1)}%`,
                    lab_gt_50_pct: (row.lab_gt_50_rate * 100).toFixed(1),
                    lab_gt_50_ci95: `${(row.lab_gt_50_ci95[0] * 100).toFixed(1)}%-${(row.lab_gt_50_ci95[1] * 100).toFixed(1)}%`,
                    provenance: hsPaired.citation,
                    license: hsPaired.license,
                    warning: hsPaired.transferability_warning,
                  })),
                )
              }
            >
              <Download size={16} aria-hidden />
              Calibration CSV
            </button>
          </div>
        </div>
        <div className="rv-kit">
          <dl className="rv-kitStats">
            <div>
              <dt>Sensitivity</dt>
              <dd>{pct(strict.sensitivity)}</dd>
              <dd className="rv-kitNote">
                {strict.tp} of {strict.tp + strict.fn} unsafe wells flagged
              </dd>
              <dd className="rv-ci95">CI {ciText(strict.sensitivity_ci95)}</dd>
            </div>
            <div>
              <dt>Specificity</dt>
              <dd>{pct(strict.specificity)}</dd>
              <dd className="rv-kitNote">
                {strict.tn} of {strict.tn + strict.fp} safe wells cleared
              </dd>
              <dd className="rv-ci95">CI {ciText(strict.specificity_ci95)}</dd>
            </div>
            <div>
              <dt>False-negative rate</dt>
              <dd className="hot">{pct(strict.fnr)}</dd>
              <dd className="rv-kitNote">{strict.fn} unsafe wells missed</dd>
              <dd className="rv-ci95">CI {ciText(strict.fnr_ci95)}</dd>
            </div>
            <div>
              <dt>Positive predictive value</dt>
              <dd>{pct(strict.ppv)}</dd>
              <dd className="rv-kitNote">kit positives the lab confirmed</dd>
              <dd className="rv-ci95">
                CI {ciText(strict.ppv_ci95)} · NPV {pct(strict.npv)}
              </dd>
            </div>
          </dl>
          <div className="rv-kitChart">
            <CalibrationChart bins={bins} threshold={threshold} />
            <div className="rv-notes">
              <p>
                <ArrowRight size={16} aria-hidden />
                <span>
                  <b>Send boundary readings to the lab first.</b> Counting a kit
                  reading of exactly {threshold} µg/L as unsafe lifts
                  sensitivity to {pct(inclusive.sensitivity)} and cuts missed
                  wells from {strict.fn} to {inclusive.fn}, at a specificity of{" "}
                  {pct(inclusive.specificity)}.
                </span>
              </p>
              <p className="warn">
                <AlertTriangle size={16} aria-hidden />
                <span>
                  <b>Valid for this kit and site only.</b> Do not apply these
                  rates to other kits or regions without a local paired lab
                  validation.
                </span>
              </p>
            </div>
          </div>
        </div>
        <Disclosure
          title="Per-reading lab outcomes"
          hint="All bins, both thresholds, Wilson 95% intervals"
        >
          <div className="rv-tableWrap">
            <table className="rv-table">
              <thead>
                <tr>
                  <th>Kit reading (µg/L)</th>
                  <th className="num">Wells</th>
                  <th className="num">Lab median (µg/L)</th>
                  <th className="num">Lab &gt; 10 µg/L</th>
                  <th className="num">Lab &gt; 50 µg/L</th>
                </tr>
              </thead>
              <tbody>
                {hsPaired.by_kit_category.map((row) => (
                  <tr key={row.kit_ug_l}>
                    <td>
                      <b>{row.kit_ug_l}</b>
                    </td>
                    <td className="num">{row.n}</td>
                    <td className="num">{row.lab_median_ug_l}</td>
                    <td className="num">
                      {row.lab_gt_10_count} ({pct(row.lab_gt_10_rate)}){" "}
                      <small>{ciText(row.lab_gt_10_ci95)}</small>
                    </td>
                    <td className="num">
                      {row.lab_gt_50_count} ({pct(row.lab_gt_50_rate)}){" "}
                      <small>{ciText(row.lab_gt_50_ci95)}</small>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Disclosure>
      </section>

      <section className="rv-split" id="trends">
        <div className="rv-section">
          <div className="rv-sectionHead">
            <div>
              <h2>Changes over time</h2>
              <p>
                Repeat-tested sites whose consecutive results crossed{" "}
                {threshold} µg/L
              </p>
            </div>
          </div>
          <ul className="rv-crossings">
            {crossings.map((c) => (
              <li key={c.name}>
                <a href={c.href}>{c.name}</a>
                <span className="rv-crossKind">{c.kind}</span>
                <span className="rv-crossBar" aria-hidden>
                  <span
                    style={{ width: `${(c.crossed / c.of / maxShare) * 100}%` }}
                  />
                </span>
                <span className="rv-crossNum">
                  <b>{pct(c.crossed / c.of)}</b>
                  {c.crossed.toLocaleString()} of {c.of.toLocaleString()}
                </span>
              </li>
            ))}
          </ul>
          <Disclosure
            title="India monsoon replay"
            hint={
              pairs.length
                ? "Station rows from your CSV"
                : "Aggregate bundled · open the CSV for station rows"
            }
          >
            <div className="rv-replayBody">
              <dl className="rv-mini">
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
                {run && (
                  <div>
                    <dt>Up · down</dt>
                    <dd>
                      {pairs.length ? upward.length : summary.up} ·{" "}
                      {pairs.length
                        ? changes.length - upward.length
                        : summary.down}
                    </dd>
                  </div>
                )}
              </dl>
              <label className="rv-file">
                <span>Complete 2024 CSV (stays on this device)</span>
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
              {error && (
                <p role="alert" className="rv-error">
                  {error}
                </p>
              )}
              <div className="rv-row">
                <button
                  className="rv-btn secondary"
                  disabled={run}
                  onClick={() => start(true)}
                >
                  {pairs.length
                    ? "Replay station transitions"
                    : "Show seasonal transitions"}
                </button>
                {run && (
                  <button
                    className="rv-btn secondary"
                    disabled={!changes.length}
                    title={
                      changes.length
                        ? undefined
                        : "Open the CSV to export station rows"
                    }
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
                    <Download size={16} aria-hidden />
                    Station review CSV
                  </button>
                )}
              </div>
              <p className="rv-footnote">
                <a
                  href={meta.processed_csv_url}
                  target="_blank"
                  rel="noreferrer"
                >
                  Processed 2024 CSV
                </a>{" "}
                ·{" "}
                <a href={meta.official_url} target="_blank" rel="noreferrer">
                  CGWB source
                </a>
              </p>
            </div>
          </Disclosure>
        </div>

        <div className="rv-section">
          <div className="rv-sectionHead">
            <div>
              <h2>Threshold crossings</h2>
              <p>Fictional households in an isolated DEMO- namespace</p>
            </div>
            {ready && (
              <div className="rv-tools">
                <button
                  className="rv-btn ghost sm"
                  onClick={() => resetDemo().catch((e) => say(String(e)))}
                >
                  <RotateCcw size={14} aria-hidden />
                  Reset
                </button>
              </div>
            )}
          </div>
          <p className="rv-sentence">
            <b>3</b> households depend on one community well.{" "}
            {suspendedDemo ? (
              <>
                <b className="hot">{suspendedDemo}</b> plans suspended,{" "}
                <b>{demoPlans.filter((p) => p.status === "pending").length}</b>{" "}
                replacements waiting for an access check.
              </>
            ) : (
              "No plans suspended yet."
            )}
          </p>
          {!ready ? (
            <div className="rv-demoIntro">
              <p>
                Record a high reading on a community well and watch the
                households that depend on it lose their plan, with replacements
                held until someone verifies access.
              </p>
              <button
                className="rv-btn secondary"
                onClick={() => seed().catch((e) => say(String(e)))}
              >
                Load demo households
              </button>
            </div>
          ) : (
            <div className="rv-demo">
              <div className="rv-history">
                <span>Community well history</span>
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
              <div className="rv-row">
                <label className="rv-numField">
                  <span>New demo reading</span>
                  <span className="rv-numInput">
                    <input
                      type="number"
                      min="0"
                      value={level}
                      onChange={(e) => edit(e.target.value)}
                    />
                    <em>µg/L</em>
                  </span>
                </label>
                <button
                  className="rv-btn primary"
                  disabled={!level || !Number.isFinite(+level) || +level < 0}
                  onClick={() => submit().catch((e) => say(String(e)))}
                >
                  Record test
                </button>
              </div>
              {report && (
                <p role="status" className="rv-statusLine">
                  {report.suspended_plan_ids.length} newly suspended ·{" "}
                  {report.replacements.length} replacement
                  {report.replacements.length === 1 ? "" : "s"} pending
                </p>
              )}
              <ul className="rv-plans">
                {demoPlans.map((p) => (
                  <li key={p.plan_id}>
                    <span className="rv-well">
                      {p.demand_location_id}{" "}
                      <ArrowRight size={12} aria-hidden />{" "}
                      {p.candidate_source_id}
                    </span>
                    <span className={`rv-status plan-${p.status}`}>
                      {p.status}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </section>

      <section className="rv-section rv-evidence">
        <div className="rv-sectionHead">
          <div>
            <h2>Evidence and limits</h2>
            <p>What each source measures and how the figures were computed</p>
          </div>
        </div>
        <p className="rv-safety">
          <AlertTriangle size={18} aria-hidden />
          <span>
            <b>
              Historical and screening data cannot establish that water is safe
              to drink today.
            </b>{" "}
            Aquifer ranks wells for re-testing; it does not issue drinking-water
            recommendations.
          </span>
        </p>
        <div className="rv-discGroup">
          <Disclosure
            title="Source distinctions"
            hint="What each dataset actually measures"
          >
            <ul className="rv-list">
              <li>
                <b>Araihazar lab survey.</b> {bdMeta.date_note}
              </li>
              <li>
                <b>California GAMA/DDW.</b> Untreated ambient groundwater;
                utilities may treat or blend water before it reaches a tap.
              </li>
              <li>
                <b>USGS WQX 3.0 (NWIS).</b> Monitoring and observation wells,
                not household drinking wells.
              </li>
              <li>
                <b>India CGWB 2024.</b> Monitoring stations only, not verified
                household wells.
              </li>
              <li>
                <b>Demo households.</b> Fictional DEMO- records kept apart from
                real imports. Replacement wells are never auto-approved.
              </li>
            </ul>
          </Disclosure>
          <Disclosure
            title="Confidence intervals and validation"
            hint="Wilson 95% intervals and threshold rules"
          >
            <ul className="rv-list">
              <li>
                Kit reliability uses the strict rule kit &gt; {threshold} vs lab
                &gt; {threshold} µg/L (TP {strict.tp}, FN {strict.fn}, TN{" "}
                {strict.tn}, FP {strict.fp}). Every rate carries a Wilson score
                95% interval.
              </li>
              <li>
                Inclusive boundary rule (kit ≥ {threshold}): sensitivity{" "}
                {pct(inclusive.sensitivity)}, specificity{" "}
                {pct(inclusive.specificity)} (FN {inclusive.fn}, FP{" "}
                {inclusive.fp}).
              </li>
              <li>
                Crossings count sites whose consecutive determinate results fall
                on opposite sides of the threshold; indeterminate non-detects
                are excluded.
              </li>
              <li>
                {hsPaired.citation} ({hsPaired.license}).
              </li>
            </ul>
          </Disclosure>
          <Disclosure
            title="Dataset limitations"
            hint="Detection limits, transferability, storage"
          >
            <ul className="rv-list">
              <li>{hsPaired.transferability_warning}</li>
              <li>{hsPaired.lab_detection_note}</li>
              <li>
                India CGWB: {meta.pre_monsoon_zero_count} pre-monsoon and{" "}
                {meta.post_monsoon_zero_count} post-monsoon values are reported
                as 0.0 ppb, likely below the detection limit.
              </li>
              <li>
                Workspace data lives in this browser only, with no cross-device
                sync or shared audit log.{" "}
                <button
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
          </Disclosure>
        </div>
      </section>
    </div>
  );
}
