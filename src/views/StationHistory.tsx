import { liveQuery } from "dexie";
import { useEffect, useMemo, useState } from "react";
import { db } from "../db/aquiferDb";
import { planBatch } from "../engine/invalidation";
import { latestVerifiedArsenic } from "../engine/spatial";
import type { Batch, Measurement, Settings } from "../types/aquifer";
import {
  demoBatch,
  demoSnapshot,
  emptySnapshot,
} from "../components/replay/demo";
import {
  MeasurementHistory,
  PlanChanges,
  TaskQueue,
} from "../components/replay/ReplayDetails";
import "../components/replay/replay.css";

const assets = import.meta.glob<string>("../data/india-*.json", {
  eager: true,
  import: "default",
  query: "?url",
});
const periods = Object.entries(assets);
const preFiles = periods.filter(([name]) =>
  /india-pre(?:-\d+)?\.json$/.test(name),
);
const postFiles = periods.filter(([name]) =>
  /india-post(?:-\d+)?\.json$/.test(name),
);

async function loadPeriod(
  files: [string, string][],
  signal: AbortSignal,
): Promise<Batch> {
  const parts = await Promise.all(
    files.map(async ([, url]) => {
      const response = await fetch(url, { signal });
      if (!response.ok) throw new Error("Could not load seasonal data");
      return (await response.json()) as Batch;
    }),
  );
  return {
    sources: parts.flatMap((part) => part.sources),
    measurements: parts.flatMap((part) => part.measurements),
  };
}

export default function InvalidationReplayView({
  settings,
}: {
  settings: Settings;
}) {
  const [imported, setImported] = useState(false);
  const [direction, setDirection] = useState<"all" | "up" | "down">("all");
  const [simulated, setSimulated] = useState(false);
  const [live, setLive] = useState(emptySnapshot);
  const [liveStatus, setLiveStatus] = useState<"loading" | "ready" | "failed">(
    "loading",
  );
  const [chosenSource, setChosenSource] = useState("");
  const [season, setSeason] = useState<{ pre: Batch; post: Batch } | null>(
    null,
  );
  const [seasonError, setSeasonError] = useState(false);
  const { threshold } = settings;
  const pre = season?.pre;
  const post = season?.post;

  useEffect(() => {
    if (!preFiles.length || !postFiles.length) return;
    const controller = new AbortController();
    Promise.all([
      loadPeriod(preFiles, controller.signal),
      loadPeriod(postFiles, controller.signal),
    ])
      .then(([pre, post]) => {
        if (!controller.signal.aborted) setSeason({ pre, post });
      })
      .catch(() => {
        if (!controller.signal.aborted) setSeasonError(true);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const subscription = liveQuery(() =>
      db.transaction(
        "r",
        db.waterSources,
        db.measurements,
        db.interventionPlans,
        db.verificationTasks,
        async () => ({
          sources: await db.waterSources.toArray(),
          measurements: await db.measurements.toArray(),
          plans: await db.interventionPlans.toArray(),
          tasks: await db.verificationTasks.toArray(),
        }),
      ),
    ).subscribe({
      next: (snapshot) => {
        setLive(snapshot);
        setLiveStatus("ready");
      },
      error: () => setLiveStatus("failed"),
    });
    return () => subscription.unsubscribe();
  }, []);

  const historical = useMemo(() => {
    if (!pre || !post) return null;
    const before = latestVerifiedArsenic(pre.measurements);
    const after = latestVerifiedArsenic(post.measurements);
    const sites = new Map(
      pre.sources.map((source) => [source.source_id, source]),
    );
    const context = new Map<string, Measurement[]>();
    for (const reading of post.measurements) {
      if (/^(as|arsenic)$/i.test(reading.analyte.trim())) continue;
      const readings = context.get(reading.source_id) ?? [];
      readings.push(reading);
      context.set(reading.source_id, readings);
    }
    let pairs = 0;
    const crossings = [];
    for (const [id, earlier] of before) {
      const later = after.get(id);
      if (!later) continue;
      pairs++;
      const upward =
        earlier.normalized_ug_l <= threshold &&
        later.normalized_ug_l > threshold;
      if (
        upward ||
        (earlier.normalized_ug_l > threshold &&
          later.normalized_ug_l <= threshold)
      ) {
        crossings.push({
          id: sites.get(id)?.external_id ?? id,
          earlier,
          later,
          upward,
        });
      }
    }
    crossings.sort(
      (a, b) => Number(b.upward) - Number(a.upward) || a.id.localeCompare(b.id),
    );
    const upward = crossings.filter((entry) => entry.upward).length;
    return { pairs, crossings, upward, context };
  }, [pre, post, threshold]);

  const seasonResult = useMemo(
    () =>
      imported && pre && post
        ? planBatch(post, settings, { ...emptySnapshot, ...pre })
        : null,
    [imported, post, pre, settings],
  );
  const simulation = useMemo(
    () => (simulated ? planBatch(demoBatch, settings, demoSnapshot) : null),
    [settings, simulated],
  );
  const history = [
    ...demoSnapshot.measurements,
    ...(simulation?.measurements ?? []),
  ];
  const sourceLabels = new Map(
    live.sources.map((source) => [source.source_id, source.external_id]),
  );
  const demoLabels = new Map(
    demoSnapshot.sources.map((source) => [
      source.source_id,
      source.external_id,
    ]),
  );
  const liveSourceIds = [
    ...new Set(live.measurements.map((reading) => reading.source_id)),
  ];
  const selectedSource = liveSourceIds.includes(chosenSource)
    ? chosenSource
    : liveSourceIds[0];
  const visible =
    historical?.crossings.filter(
      (entry) => direction === "all" || entry.upward === (direction === "up"),
    ) ?? [];

  return (
    <section className="aquifer-replay">
      <div className="ar-intro">
        <h1>Replay water-quality changes</h1>
        <p>
          Compare seasonal readings and inspect what changes when a plan’s
          supporting evidence is superseded.
        </p>
      </div>

      <section className="ar-panel" aria-labelledby="ar-india">
        <div className="ar-heading">
          <div>
            <span className="ar-tag">
              Historical survey · demonstration only
            </span>
            <h2 id="ar-india">India monsoon replay</h2>
          </div>
          {historical && (
            <button type="button" onClick={() => setImported(!imported)}>
              {imported
                ? "Reset to pre-monsoon"
                : "Replay post-monsoon readings"}
            </button>
          )}
        </div>
        {historical ? (
          <>
            <p className="ar-provenance">
              Central Ground Water Board · 2024 groundwater monitoring.{" "}
              <a href="https://cgwb.gov.in/en/ground-water-quality">
                Source data
              </a>
              {" · "}
              <a href="https://github.com/josharu/Ground-Water-Analysis-in-India/blob/main/data/processed/CGWB_Groundwater_Quality_2024_Cleaned.csv">
                Processed CSV
              </a>
            </p>
            <dl className="ar-metrics" aria-live="polite">
              <div>
                <dt>Stations tested in both seasons</dt>
                <dd>{historical.pairs.toLocaleString()}</dd>
              </div>
              <div>
                <dt>Threshold</dt>
                <dd>
                  {threshold} <span>µg/L</span>
                </dd>
              </div>
              {imported && (
                <>
                  <div>
                    <dt>Upward crossings</dt>
                    <dd>{historical.upward}</dd>
                  </div>
                  <div>
                    <dt>Downward crossings</dt>
                    <dd>{historical.crossings.length - historical.upward}</dd>
                  </div>
                </>
              )}
            </dl>
            {!imported && (
              <p>
                Pre-monsoon readings are loaded. Replay the later readings to
                reveal changes in classification.
              </p>
            )}
            {imported && (
              <>
                <p>
                  These are monitoring stations. Verify current conditions
                  locally before using historical results for field decisions.
                </p>
                <label className="ar-filter">
                  Crossing direction
                  <select
                    value={direction}
                    onChange={(event) => {
                      const value = event.currentTarget.value;
                      setDirection(
                        value === "up" || value === "down" ? value : "all",
                      );
                    }}
                  >
                    <option value="all">All directions</option>
                    <option value="up">Upward</option>
                    <option value="down">Downward</option>
                  </select>
                </label>
                {visible.length ? (
                  <div
                    className="ar-scroll"
                    tabIndex={0}
                    aria-label="Seasonal threshold crossings"
                  >
                    <table>
                      <thead>
                        <tr>
                          <th scope="col">Station</th>
                          <th scope="col">Pre-monsoon arsenic</th>
                          <th scope="col">Post-monsoon arsenic</th>
                          <th scope="col">Crossing</th>
                          <th scope="col">Other post-monsoon results</th>
                        </tr>
                      </thead>
                      <tbody>
                        {visible.map(({ id, earlier, later, upward }) => (
                          <tr key={later.source_id}>
                            <th scope="row">{id}</th>
                            <td>
                              {earlier.normalized_ug_l} µg/L{" "}
                              <small>{earlier.collection_date}</small>
                            </td>
                            <td>
                              {later.normalized_ug_l} µg/L{" "}
                              <small>{later.collection_date}</small>
                            </td>
                            <td>
                              <span
                                className={upward ? "ar-alert" : "ar-neutral"}
                              >
                                {upward ? "Upward" : "Downward"}
                              </span>
                            </td>
                            <td>
                              {historical.context
                                .get(later.source_id)
                                ?.map((reading) => (
                                  <small key={reading.measurement_id}>
                                    {reading.analyte} {reading.value}{" "}
                                    {reading.original_unit}
                                  </small>
                                )) ?? "Unavailable"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p>No crossings in this direction.</p>
                )}
                {seasonResult && (
                  <TaskQueue
                    tasks={seasonResult.report.tasks}
                    labels={
                      new Map(
                        pre?.sources.map((source) => [
                          source.source_id,
                          source.external_id,
                        ]),
                      )
                    }
                  />
                )}
              </>
            )}
          </>
        ) : (
          <p role="status">
            {preFiles.length && postFiles.length
              ? seasonError
                ? "Seasonal records could not be loaded."
                : "Loading seasonal records…"
              : "The paired India data files are unavailable in this build. The plan simulation below is available."}
          </p>
        )}
      </section>

      <section className="ar-panel" aria-labelledby="ar-simulation">
        <div className="ar-heading">
          <div>
            <span className="ar-tag">Simulated household plans</span>
            <h2 id="ar-simulation">Test a new elevated reading</h2>
          </div>
          <button type="button" onClick={() => setSimulated(!simulated)}>
            {simulated ? "Reset simulation" : "Apply simulated 85 µg/L result"}
          </button>
        </div>
        {simulation ? (
          <>
            <dl className="ar-metrics" aria-live="polite">
              <div>
                <dt>Plans suspended</dt>
                <dd>{simulation.report.suspended_plan_ids.length}</dd>
              </div>
              <div>
                <dt>Alternatives queued</dt>
                <dd>{simulation.report.replacements.length}</dd>
              </div>
              <div>
                <dt>Processing time</dt>
                <dd>
                  {simulation.report.elapsed_ms.toFixed(1)} <span>ms</span>
                </dd>
              </div>
            </dl>
            <PlanChanges plans={simulation.plans} labels={demoLabels} />
            <TaskQueue tasks={simulation.report.tasks} labels={demoLabels} />
          </>
        ) : (
          <p>
            Two example household plans use the same community well. Apply a
            later result to see how each plan is handled.
          </p>
        )}
        <MeasurementHistory
          measurements={history.filter(
            (reading) => reading.source_id === "demo-community",
          )}
        />
      </section>

      <section className="ar-panel" aria-labelledby="ar-local">
        <h2 id="ar-local">Local field records</h2>
        <p>
          Approved batches update this workspace’s local measurement history,
          plans and verification queue.
        </p>
        {liveStatus === "loading" && (
          <p role="status">Loading local records…</p>
        )}
        {liveStatus === "failed" && (
          <p role="alert">
            Local records could not be read. Check whether browser storage is
            available.
          </p>
        )}
        {liveStatus === "ready" && (
          <>
            <PlanChanges
              plans={live.plans.filter((plan) => plan.status !== "active")}
              labels={sourceLabels}
            />
            <TaskQueue
              tasks={live.tasks.filter((task) => task.status === "open")}
              labels={sourceLabels}
            />
            {selectedSource && (
              <>
                <label className="ar-filter">
                  Measurement history by source
                  <select
                    value={selectedSource}
                    onChange={(event) =>
                      setChosenSource(event.currentTarget.value)
                    }
                  >
                    {liveSourceIds.map((id) => (
                      <option value={id} key={id}>
                        {sourceLabels.get(id) ?? id}
                      </option>
                    ))}
                  </select>
                </label>
                <MeasurementHistory
                  measurements={live.measurements.filter(
                    (reading) => reading.source_id === selectedSource,
                  )}
                />
              </>
            )}
          </>
        )}
      </section>
    </section>
  );
}
