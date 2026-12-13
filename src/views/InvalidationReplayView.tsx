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
import hsPaired from "../data/hs_paired_validation.json";
import caGamaMeta from "../data/ca_gama_meta.json";
import usgsMeta from "../data/usgs_wqp_meta.json";
import gemstatMeta from "../data/gemstat_gw_meta.json";
import { useEffect, useMemo, useState } from "react";
import type { Settings, VerificationTask } from "../types/aquifer";
import { useWorkspace } from "../data/workspace";
import { applyBatch } from "../engine/invalidation";
import { csv } from "../components/export";
import { db } from "../db/aquiferDb";
import RiskMap from "./review/RiskMap";
import CalibrationChart from "./review/CalibrationChart";
import { regionBreakdown, RISK_LIGHT, type RiskWell } from "./review/risk";
import "./review/review.css";

const demo = "DEMO-COMMUNITY";

export async function seedDemoHouseholds() {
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
  section,
  settings,
  update,
}: {
  section: "replay" | "queue" | "calibration";
  settings: Settings;
  update?: (next: Settings) => void;
}) {
  const local = useWorkspace();
  const threshold = settings.threshold;
  const [error, say] = useState("");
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

  const [demoMode, toggleDemo] = useState(
    location.hash === "#replay/queue-demo",
  );
  const [priority, setPriority] = useState("all");
  const [undo, offerUndo] = useState("");
  const [drafts, setDrafts] = useState<
    Record<string, { note?: string; photo?: string }>
  >({});
  useEffect(() => {
    const sync = () => {
      toggleDemo(location.hash === "#replay/queue-demo");
      filter("open");
      search("");
      setPriority("all");
      offerUndo("");
      say("");
    };
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  async function visit(t: VerificationTask, action: string) {
    const status = action === "Visited" ? "completed" : "open";
    const draft = drafts[t.task_id];
    try {
      await db.transaction("rw", db.verificationTasks, async () => {
        const current = await db.verificationTasks.get(t.task_id);
        if (!current || current.status === status)
          throw Error("Task changed. Check its current status.");
        await db.verificationTasks.update(t.task_id, {
          status,
          visits: [
            ...(current.visits || []),
            {
              action,
              at: new Date().toISOString(),
              note: draft?.note || "",
              photo: draft?.photo,
            },
          ],
        });
      });
      setDrafts((prev) => ({ ...prev, [t.task_id]: {} }));
      offerUndo(status === "completed" ? t.task_id : "");
      say("");
    } catch (e) {
      say(String(e));
    }
  }
  const queue = local.tasks.filter((t) => isDemo(t) === demoMode);
  const openTasks = queue.filter((t) => t.status === "open");
  const highPriority = openTasks.filter((t) => t.priority <= 1).length;
  const undone = queue.find(
    (t) => t.task_id === undo && t.status === "completed",
  );
  const tasks = queue
    .filter((t) => priority === "all" || priorityLabel(t.priority) === priority)
    .filter(
      (t) =>
        (scope === "all" || t.status === scope) &&
        t.source_id.toLowerCase().includes(term.toLowerCase().trim()),
    )
    .sort(
      (a, b) =>
        a.source_id.localeCompare(b.source_id) || a.priority - b.priority,
    );

  const groups = new Map<string, number>();
  for (const t of tasks)
    groups.set(t.source_id, (groups.get(t.source_id) || 0) + 1);
  const sourcesById = useMemo(
    () => new Map(local.sources.map((r) => [r.source_id, r])),
    [local.sources],
  );
  const evidenceIndex = useMemo(() => {
    const byId = new Map(local.measurements.map((m) => [m.measurement_id, m]));
    const newest = new Map(
      [...local.measurements]
        .sort((a, b) => a.collection_date.localeCompare(b.collection_date))
        .map((m) => [m.source_id, m]),
    );
    return { byId, newest };
  }, [local.measurements]);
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
  ];
  async function recordDemoReading(value: number) {
    const m = (
      await db.measurements.where("source_id").equals(demo).toArray()
    ).sort((a, b) => a.collection_date.localeCompare(b.collection_date))[0];
    if (!m) return;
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
    );
  }

  // Empty-state shortcut: seed the fictional scenario and record an elevated test.
  async function runDemo() {
    setBusy(true);
    try {
      await seedDemoHouseholds();
      await recordDemoReading(85);
      filter("open");
    } catch (e) {
      say(String(e));
    } finally {
      setBusy(false);
    }
  }

  const [village, findVillage] = useState("");
  const [sort, sortBy] = useState("above");
  const [minimum, min] = useState(1);
  const [majority, major] = useState(false);
  useEffect(() => {
    const change = () => {
      if (location.hash === "#replay/top-villages") {
        major(true);
        min(5);
        findVillage("");
        setShowAllRegions(true);
        setFocus(null);
      }
    };
    change();
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  const compared = regions
    .filter(
      (r) =>
        r.place.toLowerCase().includes(village.toLowerCase()) &&
        r.n >= minimum &&
        (!majority || r.share > 0.5),
    )
    .sort((a, b) =>
      sort === "share"
        ? b.share - a.share
        : sort === "total"
          ? b.n - a.n
          : b.above - a.above,
    );
  const visibleRegions = showAllRegions ? compared : compared.slice(0, 5);
  const chosen = regions.find((r) => r.place === focus);
  const total = chosen?.n ?? wells.length,
    high = chosen?.above ?? exceeding,
    extreme = chosen?.severe ?? severe;
  const bands = { below: total - high, above: high - extreme, severe: extreme };
  const totalCrossings = crossings.reduce((s, c) => s + c.crossed, 0);
  const totalRepeat = crossings.reduce((s, c) => s + c.of, 0);
  const share = total ? high / total : 0;
  const mostlyUnsafe = regions.filter((r) => r.n >= 5 && r.share > 0.5).length;

  const thresholdControl = (
    <div className="rv-threshold">
      <span id="rv-th-label">Arsenic threshold</span>
      <div className="rv-segmented" role="group" aria-labelledby="rv-th-label">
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
  );
  return (
    <div className="rv">
      {section === "replay" && (
        <>
          <div className="rv-title">
            <div>
              <h1>Field review</h1>
              <p>
                Araihazar, Bangladesh · Historical survey · Test dates
                unavailable
              </p>
            </div>
            <div className="rv-titleSide">
              {thresholdControl}
              <a className="rv-btn secondary" href="#ingest">
                <FileUp size={16} aria-hidden />
                Import readings
              </a>
            </div>
          </div>

          <div className="flow">
            <a href="#map/bd-araihazar/plan">Plan inspections →</a>
            <a href="#replay/queue">Review checks · {openTasks.length}</a>
            <strong>
              {focus || "All villages"} · {high.toLocaleString()} of{" "}
              {total.toLocaleString()} above {threshold} µg/L ({pct(share)})
            </strong>
          </div>
          <section className="rv-aerial" aria-label="Geographic risk">
            <div className="rv-aerialMap">
              <RiskMap
                wells={wells}
                threshold={threshold}
                focus={focus}
                highlight={hovered ?? focus}
              />
              <a className="surveyJump" href="#map/bd-araihazar">
                Explore wells <ArrowRight size={14} />
              </a>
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
                  ? high.toLocaleString() +
                    " of " +
                    total.toLocaleString() +
                    " · " +
                    (focus || "All villages")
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
                  <h2>
                    {majority
                      ? "Majority above threshold"
                      : "Village comparison"}
                  </h2>
                  {focus ? (
                    <button
                      className="rv-textBtn"
                      onClick={() => setFocus(null)}
                    >
                      Show all
                    </button>
                  ) : (
                    <span>wells above</span>
                  )}
                </div>
                {showAllRegions && (
                  <div className="villageFilters">
                    <input
                      placeholder="Search villages"
                      aria-label="Search villages"
                      value={village}
                      onChange={(e) => findVillage(e.target.value)}
                    />
                    <select
                      aria-label="Sort villages"
                      value={sort}
                      onChange={(e) => sortBy(e.target.value)}
                    >
                      <option value="above">Above count</option>
                      <option value="share">Above %</option>
                      <option value="total">Total</option>
                    </select>
                    <label>
                      Min. wells{" "}
                      <input
                        type="number"
                        min="1"
                        value={minimum}
                        onChange={(e) => min(+e.target.value)}
                      />
                    </label>
                    {majority && (
                      <button
                        onClick={() => {
                          major(false);
                          min(1);
                          location.hash = "replay";
                        }}
                      >
                        Clear majority filter
                      </button>
                    )}
                  </div>
                )}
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
                        onClick={() =>
                          setFocus(focus === r.place ? null : r.place)
                        }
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
                          {pct(r.share, 0)} · {r.above}
                          <small>/{r.n}</small>
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
                <button
                  className="rv-textBtn"
                  onClick={() => {
                    setShowAllRegions(!showAllRegions);
                    major(false);
                    min(1);
                    findVillage("");
                  }}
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
            <a className="rv-read" href="#replay/overview">
              <span className="rv-readLabel">Threshold crossings</span>
              <strong>{totalCrossings.toLocaleString()}</strong>
              <span className="rv-readSub">
                of {totalRepeat.toLocaleString()} repeat-tested sites,{" "}
                {crossings.length} networks
              </span>
            </a>
          </section>
        </>
      )}
      {section === "queue" && (
        <section className="rv-section" id="queue">
          <div className="rv-sectionHead">
            <div>
              <h1>Field verification queue</h1>
              <p>
                {openTasks.length} open · {queue.length - openTasks.length}{" "}
                visited · saved on this device only
              </p>
            </div>
            <div className="rv-tools">
              <div
                className="rv-segmented"
                role="group"
                aria-label="Task status"
              >
                {(["open", "completed", "all"] as const).map((s) => (
                  <button
                    key={s}
                    aria-pressed={scope === s}
                    onClick={() => filter(s)}
                  >
                    {s === "all" ? "All" : s === "open" ? "Open" : "Visited"} ·{" "}
                    {queue.filter((t) => s === "all" || t.status === s).length}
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
                      visits: t.visits
                        ?.map((v) => v.at + " " + v.action + " " + v.note)
                        .join(" | "),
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

          <div className="queueModes">
            <a
              href="#replay/queue"
              aria-current={!demoMode ? "page" : undefined}
            >
              Live checks
            </a>
            <a
              href="#replay/queue-demo"
              aria-current={demoMode ? "page" : undefined}
            >
              Fictional demo
            </a>
            <select
              aria-label="Task priority"
              value={priority}
              onChange={(e) => setPriority(e.target.value)}
            >
              <option value="all">All priorities</option>
              {Array.from(
                new Set(queue.map((t) => priorityLabel(t.priority))),
              ).map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </div>
          {demoMode && queue.length > 0 && (
            <p className="finding">
              Fictional households ·{" "}
              {
                local.plans.filter(
                  (p) => p.data_scope === "demo" && p.status === "suspended",
                ).length
              }{" "}
              plans suspended ·{" "}
              {queue.filter((t) => t.reason === "missing_permission").length}{" "}
              access checks.{" "}
              <a href="#replay/overview">See plan history in Overview</a>
            </p>
          )}
          {undone && (
            <div className="visitNotice" role="status">
              {undone.source_id} visited · Evidence unchanged.{" "}
              <button onClick={() => visit(undone, "Undone")}>Undo</button>
            </div>
          )}
          {error && <p role="alert">{error}</p>}
          <div className="rv-panel">
            {!queue.length ? (
              <div className="rv-empty">
                <div className="rv-emptyCopy">
                  <h3>No field checks yet</h3>
                  <p>
                    A check is queued when an imported reading crosses the
                    threshold, evidence goes stale, or a household plan loses
                    the well it depends on.
                  </p>
                  <div className="rv-emptyActions">
                    <a className="rv-btn primary" href="#ingest">
                      <FileUp size={16} aria-hidden />
                      Import readings
                    </a>
                    {demoMode && (
                      <button
                        className="rv-btn secondary"
                        disabled={busy}
                        onClick={runDemo}
                      >
                        <Play size={15} aria-hidden />
                        {busy ? "Loading demo…" : "Run the demo scenario"}
                      </button>
                    )}
                  </div>
                  {demoMode && (
                    <small>
                      The demo records an 85 µg/L test on a fictional DEMO-
                      well, kept apart from real imports.
                    </small>
                  )}
                </div>
                {demoMode && (
                  <ol
                    className="rv-emptySteps"
                    aria-label="How checks are created"
                  >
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
                )}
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
                    {tasks.map((t, i) => {
                      const station = sourcesById.get(t.source_id);
                      const evidence =
                        evidenceIndex.byId.get(t.evidence_id || "") ||
                        evidenceIndex.newest.get(t.source_id);
                      const draft = drafts[t.task_id];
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
                            {tasks[i - 1]?.source_id !== t.source_id ? (
                              <span className="rv-well">
                                {t.source_id} · {groups.get(t.source_id)} checks
                              </span>
                            ) : (
                              <small>↳ {t.source_id}</small>
                            )}
                            {station && (
                              <small>
                                {station.latitude.toFixed(4)},{" "}
                                {station.longitude.toFixed(4)}
                              </small>
                            )}
                            {isDemo(t) && <span className="rv-tag">Demo</span>}
                          </td>
                          <td className="rv-reason">
                            <span>{reasonText(t.reason)}</span>
                            {t.detail && <small>{t.detail}</small>}
                            <small>
                              {evidence?.collection_date || "Date unavailable"}{" "}
                              ·{" "}
                              {evidence?.verification_status?.replaceAll(
                                "_",
                                " ",
                              ) || "Evidence unverified"}
                            </small>
                            <details>
                              <summary>
                                Field notes & history ({t.visits?.length || 0})
                              </summary>
                              {t.visits?.map((v) => (
                                <p key={v.at}>
                                  {new Date(v.at).toLocaleString()} · {v.action}{" "}
                                  {v.note}
                                  {v.photo && (
                                    <img
                                      src={v.photo}
                                      width={140}
                                      alt="Field attachment"
                                    />
                                  )}
                                </p>
                              ))}
                              <textarea
                                aria-label="Field note and outcome"
                                placeholder="Observation and outcome"
                                value={draft?.note || ""}
                                onChange={(e) =>
                                  setDrafts({
                                    ...drafts,
                                    [t.task_id]: {
                                      ...draft,
                                      note: e.target.value,
                                    },
                                  })
                                }
                              />
                              <input
                                type="file"
                                aria-label="Field photo"
                                accept="image/jpeg,image/png"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  if (!f) return;
                                  if (
                                    f.size > 3000000 ||
                                    !["image/jpeg", "image/png"].includes(
                                      f.type,
                                    )
                                  ) {
                                    say("Choose a JPEG or PNG under 3 MB");
                                    return;
                                  }
                                  const reader = new FileReader();
                                  reader.onload = () =>
                                    setDrafts((prev) => ({
                                      ...prev,
                                      [t.task_id]: {
                                        ...prev[t.task_id],
                                        photo: String(reader.result),
                                      },
                                    }));
                                  reader.readAsDataURL(f);
                                }}
                              />
                              <small>
                                {draft?.photo ? "Photo ready. " : ""}Saved on
                                this device with the next visit or reopen
                                action.
                              </small>
                            </details>
                          </td>
                          <td className="num">
                            {v === undefined ? (
                              <span className="muted">—</span>
                            ) : (
                              <span
                                className={
                                  v > threshold
                                    ? "rv-reading hot"
                                    : "rv-reading"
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
                                onClick={() => visit(t, "Visited")}
                              >
                                <Check size={15} aria-hidden />
                                Mark visited
                              </button>
                            ) : (
                              <button
                                className="rv-btn ghost sm"
                                onClick={() => visit(t, "Reopened")}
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
            Marking a well visited records the follow-up only. It never
            certifies the water as safe to drink.
          </p>
        </section>
      )}

      {section === "calibration" && (
        <section className="rv-section" id="calibration">
          <div className="rv-sectionHead">
            <div>
              <h1>Field kit accuracy</h1>
              <p>
                {hsPaired.valid_pairs} Araihazar wells tested with both the kit
                and a laboratory · kit &gt; {threshold} vs lab &gt; {threshold}{" "}
                µg/L
              </p>
            </div>
            <div className="rv-tools">
              {thresholdControl}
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
          <div className="compareKit">
            {([10, 50] as const).map((n) => {
              const bin = hsPaired.by_kit_category.find(
                (b) => b.kit_ug_l === n,
              )!;
              const st = hsPaired.thresholds[n === 10 ? "10" : "50"];
              return (
                <div key={n} data-active={n === threshold}>
                  <b>{n} µg/L kit reading</b>
                  <h2>
                    {n === 10 ? bin.lab_gt_10_count : bin.lab_gt_50_count} of{" "}
                    {bin.n} above {n} in the lab
                  </h2>
                  <p>
                    {st.fn} missed overall · {st.tp} true positives · {st.fp}{" "}
                    false positives · {st.tn} true negatives
                  </p>
                </div>
              );
            })}
          </div>
          <div className="rv-kit">
            <dl className="rv-kitStats">
              <div>
                <dt>Sensitivity</dt>
                <dd>{pct(strict.sensitivity)}</dd>
                <dd className="rv-kitNote">
                  {strict.tp} of {strict.tp + strict.fn} unsafe wells flagged
                </dd>
                <dd className="rv-ci95">
                  CI {ciText(strict.sensitivity_ci95)}
                </dd>
              </div>
              <div>
                <dt>Specificity</dt>
                <dd>{pct(strict.specificity)}</dd>
                <dd className="rv-kitNote">
                  {strict.tn} of {strict.tn + strict.fp} safe wells cleared
                </dd>
                <dd className="rv-ci95">
                  CI {ciText(strict.specificity_ci95)}
                </dd>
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
              <h3>
                Lab-confirmed share above {threshold} µg/L · 95% confidence
                intervals
              </h3>
              <CalibrationChart bins={bins} threshold={threshold} />
              <div className="rv-notes">
                <p>
                  <ArrowRight size={16} aria-hidden />
                  <span>
                    <b>Send boundary readings to the lab first.</b> Counting a
                    kit reading of exactly {threshold} µg/L as unsafe lifts
                    sensitivity to {pct(inclusive.sensitivity)} and cuts missed
                    wells from {strict.fn} to {inclusive.fn}, at a specificity
                    of {pct(inclusive.specificity)}.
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
                    <tr
                      data-active={row.kit_ug_l === threshold}
                      key={row.kit_ug_l}
                    >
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
      )}
    </div>
  );
}
