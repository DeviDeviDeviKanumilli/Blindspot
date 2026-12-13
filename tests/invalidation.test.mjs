import test from "node:test";
import assert from "node:assert/strict";
import {
  needsFreshnessReassessment,
  planBatch,
  planReevaluation,
} from "../src/engine/invalidation.ts";
import { optimize } from "../src/engine/greedyCoverage.ts";
import { createSettingsCoordinator } from "../src/engine/settingsQueue.ts";

const NOW = Date.parse("2026-12-12T12:00:00Z");
const REVIEWED_AT = "2026-12-12T12:00:00.000Z";
const baseSettings = { threshold: 10, radius: 100, freshness_days: 365 };

function source(id, overrides = {}) {
  return {
    source_id: id,
    external_id: id,
    country: "Bangladesh",
    latitude: 23.78,
    longitude: 90.62,
    location_precision: "gps_field",
    source_type: "drinking_well",
    ownership: "community",
    sharing_status: "confirmed",
    operational_status: "functional",
    preferred_language: "bn",
    data_scope: "operational",
    ...overrides,
  };
}

function meas(id, source_id, ugL, overrides = {}) {
  return {
    measurement_id: id,
    source_id,
    analyte: "arsenic",
    value: ugL,
    original_unit: "µg/L",
    normalized_ug_l: ugL,
    collection_date: "2026-10-01",
    method: "lab",
    verification_status: "verified",
    dataset_id: "field-2026",
    data_scope: "operational",
    ...overrides,
  };
}

function plan(id, demandId, candId, measId, overrides = {}) {
  return {
    plan_id: id,
    demand_location_id: demandId,
    candidate_source_id: candId,
    supporting_measurement_id: measId,
    distance_m: 20,
    access_verified: true,
    geographical_status: "verified",
    status: "active",
    last_reviewed: "2026-10-02T00:00:00.000Z",
    data_scope: "operational",
    ...overrides,
  };
}

function applyPlanToSnapshot(snapshot, planned) {
  const srcMap = new Map(snapshot.sources.map((s) => [s.source_id, s]));
  for (const s of planned.sources) srcMap.set(s.source_id, s);
  const planMap = new Map(snapshot.plans.map((p) => [p.plan_id, p]));
  for (const p of planned.plans) planMap.set(p.plan_id, p);
  const taskMap = new Map(snapshot.tasks.map((t) => [t.task_id, t]));
  for (const t of planned.tasks) taskMap.set(t.task_id, t);
  return {
    sources: [...srcMap.values()],
    measurements: [...snapshot.measurements, ...planned.measurements],
    plans: [...planMap.values()],
    tasks: [...taskMap.values()],
  };
}

test("elevated result suspends affected plans, leaves unrelated unchanged, keeps replacements pending, and never silently reactivates", () => {
  const snapshot = {
    sources: [
      source("W-MAIN", { latitude: 23.78, longitude: 90.62 }),
      source("W-ALT", { latitude: 23.7802, longitude: 90.62 }),
      source("W-OTHER", { latitude: 23.79, longitude: 90.63 }),
      source("H1", { latitude: 23.7801, longitude: 90.62 }),
      source("H2", { latitude: 23.78015, longitude: 90.62 }),
      source("H3", { latitude: 23.7901, longitude: 90.63 }),
    ],
    measurements: [
      meas("m-main-1", "W-MAIN", 4),
      meas("m-alt-1", "W-ALT", 3),
      meas("m-other-1", "W-OTHER", 5),
    ],
    plans: [
      plan("P1", "H1", "W-MAIN", "m-main-1"),
      plan("P2", "H2", "W-MAIN", "m-main-1"),
      plan("P3", "H3", "W-OTHER", "m-other-1"),
    ],
    tasks: [],
  };

  const res = planBatch(
    {
      sources: [],
      measurements: [meas("m-main-2", "W-MAIN", 85, { collection_date: "2026-12-01" })],
    },
    baseSettings,
    snapshot,
    { now: NOW, reviewedAt: REVIEWED_AT },
  );

  assert.deepEqual(res.report.suspended_plan_ids.sort(), ["P1", "P2"]);
  // Unrelated plan P3 was NOT modified
  assert.equal(res.plans.some((p) => p.plan_id === "P3"), false);
  // Replacement candidates exist, are pending, and access_verified is FALSE
  assert.equal(res.report.replacements.length, 2);
  for (const rep of res.report.replacements) {
    assert.equal(rep.status, "pending");
    assert.equal(rep.access_verified, false);
    assert.equal(rep.candidate_source_id, "W-ALT");
  }
  // Suspended plans preserve history
  const p1Suspended = res.plans.find((p) => p.plan_id === "P1");
  assert.equal(p1Suspended.status, "suspended");
  assert.equal(p1Suspended.previous_supporting_measurement_id, "m-main-1");
  assert.ok(p1Suspended.status_history.length >= 2);

  // Subsequent lower verified lab test MUST NOT silently reactivate P1 or P2
  const nextSnap = applyPlanToSnapshot(snapshot, res);
  const res2 = planBatch(
    {
      sources: [],
      measurements: [meas("m-main-3", "W-MAIN", 3, { collection_date: "2026-12-10" })],
    },
    baseSettings,
    nextSnap,
    { now: NOW, reviewedAt: REVIEWED_AT },
  );
  assert.equal(res2.plans.some((p) => p.plan_id === "P1" || p.plan_id === "P2"), false);
});

test("restricted, denied, broken, and monitoring alternatives are excluded and trigger no_alternative task", () => {
  const snapshot = {
    sources: [
      source("W-MAIN", { latitude: 23.78, longitude: 90.62 }),
      source("W-RESTRICTED", { latitude: 23.7801, longitude: 90.62, ownership: "private_restricted" }),
      source("W-DENIED", { latitude: 23.7801, longitude: 90.6201, sharing_status: "denied" }),
      source("W-BROKEN", { latitude: 23.7801, longitude: 90.6202, operational_status: "broken" }),
      source("W-MON", { latitude: 23.7801, longitude: 90.6203, source_type: "monitoring_well" }),
      source("H1", { latitude: 23.78005, longitude: 90.62 }),
    ],
    measurements: [
      meas("m-main", "W-MAIN", 4),
      meas("m-r", "W-RESTRICTED", 2),
      meas("m-d", "W-DENIED", 2),
      meas("m-b", "W-BROKEN", 2),
      meas("m-mon", "W-MON", 2),
    ],
    plans: [plan("P1", "H1", "W-MAIN", "m-main")],
    tasks: [],
  };

  const res = planBatch(
    {
      sources: [],
      measurements: [meas("m-main-high", "W-MAIN", 70, { collection_date: "2026-12-01" })],
    },
    baseSettings,
    snapshot,
    { now: NOW, reviewedAt: REVIEWED_AT },
  );

  assert.deepEqual(res.report.suspended_plan_ids, ["P1"]);
  assert.equal(res.report.replacements.length, 0);
  assert.ok(res.tasks.some((t) => t.reason === "no_alternative" && t.source_id === "W-MAIN"));
});

test("missing or approximate demand coordinates suspend plan with unresolved_location task", () => {
  const snapshot = {
    sources: [
      source("W-MAIN", { latitude: 23.78, longitude: 90.62 }),
      source("W-ALT", { latitude: 23.7801, longitude: 90.62 }),
      source("H-APPROX", { location_precision: "village_centroid" }),
      source("H-SYNTH", { location_precision: "fictional" }), // fictional precision on non-demo operational record!
    ],
    measurements: [meas("m-main", "W-MAIN", 4), meas("m-alt", "W-ALT", 3)],
    plans: [
      plan("P-MISSING", "H-MISSING", "W-MAIN", "m-main"),
      plan("P-APPROX", "H-APPROX", "W-MAIN", "m-main"),
      plan("P-SYNTH", "H-SYNTH", "W-MAIN", "m-main"),
    ],
    tasks: [],
  };

  const res = planReevaluation(baseSettings, snapshot, {
    now: NOW,
    reviewedAt: REVIEWED_AT,
  });

  assert.deepEqual(res.report.suspended_plan_ids.sort(), [
    "P-APPROX",
    "P-MISSING",
    "P-SYNTH",
  ]);
  assert.equal(res.report.replacements.length, 0);
  for (const p of res.plans) {
    assert.equal(p.geographical_status, "unresolved");
  }
  assert.equal(
    res.tasks.filter((t) => t.reason === "unresolved_location").length,
    3,
  );
});

test("changing threshold, freshness policy, time expiration, or source access metadata reevaluates plans", () => {
  const snapshot = {
    sources: [
      source("W-25", { latitude: 23.78, longitude: 90.62 }),
      source("W-SAFE", { latitude: 23.7801, longitude: 90.62 }),
      source("H1", { latitude: 23.78005, longitude: 90.62 }),
    ],
    measurements: [
      meas("m-25", "W-25", 25, { collection_date: "2026-10-01" }),
      meas("m-safe", "W-SAFE", 3, { collection_date: "2026-10-01" }),
    ],
    plans: [plan("P1", "H1", "W-25", "m-25")],
    tasks: [],
  };

  // At threshold 50 ug/L, P1 remains valid
  const at50 = planReevaluation(
    { threshold: 50, radius: 100, freshness_days: 365 },
    snapshot,
    { now: NOW, reviewedAt: REVIEWED_AT },
  );
  assert.equal(at50.report.suspended_plan_ids.length, 0);

  // Changing threshold to 10 ug/L immediately suspends P1 and proposes W-SAFE as pending
  const at10 = planReevaluation(
    { threshold: 10, radius: 100, freshness_days: 365 },
    snapshot,
    { now: NOW, reviewedAt: REVIEWED_AT },
  );
  assert.deepEqual(at10.report.suspended_plan_ids, ["P1"]);
  assert.equal(at10.report.replacements.length, 1);
  assert.equal(at10.report.replacements[0].status, "pending");

  // Advancing clock past 365 days expires m-25 even at threshold 50
  const expired = planReevaluation(
    { threshold: 50, radius: 100, freshness_days: 365 },
    snapshot,
    { now: Date.parse("2027-11-01T00:00:00Z"), reviewedAt: "2027-11-01T00:00:00.000Z" },
  );
  assert.deepEqual(expired.report.suspended_plan_ids, ["P1"]);
  assert.ok(expired.tasks.some((t) => t.reason === "stale_test"));

  // Changing source accessibility metadata (sharing_status -> denied) suspends P1
  const accessChanged = planBatch(
    {
      sources: [source("W-25", { latitude: 23.78, longitude: 90.62, sharing_status: "denied" })],
      measurements: [],
    },
    { threshold: 50, radius: 100, freshness_days: 365 },
    snapshot,
    { now: NOW, reviewedAt: REVIEWED_AT },
  );
  assert.deepEqual(accessChanged.report.suspended_plan_ids, ["P1"]);
  assert.ok(accessChanged.tasks.some((t) => t.reason === "missing_permission"));
});

test("measurement replay preserves reporting qualifiers and limits without duplicating reimports", () => {
  const snapshot = {
    sources: [source("W1")],
    measurements: [meas("detected", "W1", 12)],
    plans: [],
    tasks: [],
  };
  const nonDetect = meas("non-detect", "W1", 12, {
    qualifier: "<",
    censored: true,
    detection_limit_ug_l: 12,
  });
  const pending = {
    sources: [],
    measurements: [
      meas("detected-with-qualifier", "W1", 12, { qualifier: "=" }),
      nonDetect,
      { ...nonDetect, measurement_id: "different-limit", detection_limit_ug_l: 14 },
      { ...nonDetect, measurement_id: "duplicate-non-detect" },
    ],
  };
  const firstImport = planBatch(pending, baseSettings, snapshot, { now: NOW });
  assert.deepEqual(
    firstImport.measurements.map((reading) => reading.measurement_id),
    ["non-detect", "different-limit"],
  );
  const stored = applyPlanToSnapshot(snapshot, firstImport);
  const repeated = planBatch(
    { sources: [], measurements: [{ ...nonDetect, measurement_id: "reimport" }] },
    baseSettings,
    stored,
    { now: NOW },
  );
  assert.deepEqual(repeated.measurements, []);
});

test("a non-detect above the threshold requires retesting without claiming exceedance", () => {
  const snapshot = {
    sources: [source("W1"), source("W2"), source("H1", { latitude: 23.7801 })],
    measurements: [meas("low", "W1", 4)],
    plans: [plan("P1", "H1", "W1", "low")],
    tasks: [],
  };
  const nonDetect = {
    qualifier: "<",
    censored: true,
    detection_limit_ug_l: 12,
    collection_date: "2026-11-01",
  };
  const result = planBatch(
    {
      sources: [],
      measurements: [
        meas("verified-censored", "W1", 12, nonDetect),
        meas("pending-censored", "W2", Number.NaN, {
          qualifier: "ND",
          detection_limit_ug_l: 12,
          collection_date: "2026-11-01",
          verification_status: "pending_review",
        }),
      ],
    },
    baseSettings,
    snapshot,
    { now: NOW },
  );
  assert.deepEqual(result.report.suspended_plan_ids, ["P1"]);
  const suspended = result.plans.find(({ plan_id }) => plan_id === "P1");
  assert.match(suspended?.suspension_reason, /cannot establish/);
  for (const evidenceId of ["verified-censored", "pending-censored"]) {
    assert.ok(result.tasks.some(
      (task) => task.evidence_id === evidenceId && task.reason === "stale_test",
    ));
  }
  assert.equal(result.tasks.some((task) => task.reason === "threshold_exceeded"), false);
});

test("a high reporting limit does not hide a newer elevated measured result", () => {
  const snapshot = {
    sources: [source("W1")],
    measurements: [
      meas("censored", "W1", 100, {
        qualifier: "<",
        censored: true,
        detection_limit_ug_l: 100,
      }),
    ],
    plans: [],
    tasks: [],
  };
  const result = planBatch(
    {
      sources: [],
      measurements: [
        meas("detected", "W1", 20, {
          verification_status: "pending_review",
          collection_date: "2026-11-01",
        }),
      ],
    },
    baseSettings,
    snapshot,
    { now: NOW },
  );
  assert.ok(result.tasks.some(
    (task) => task.reason === "conflicting_evidence" && task.evidence_id === "detected",
  ));
});

test("idempotence, metadata preservation, coordinate conflict rejection, and demo isolation", () => {
  const existingWell = source("W1", {
    country: "Bangladesh",
    ownership: "community",
    sharing_status: "confirmed",
    operational_status: "functional",
    location_precision: "gps_field",
  });
  const demoBackup = source("DEMO-BACKUP", {
    country: "Demo",
    location_precision: "fictional",
    data_scope: "demo",
  });
  const h1 = source("H1", { latitude: 23.7801, longitude: 90.62 });

  const initial = {
    sources: [existingWell, demoBackup, h1],
    measurements: [
      meas("m-w1", "W1", 4),
      meas("m-demo", "DEMO-BACKUP", 2, { data_scope: "demo", dataset_id: "demo" }),
    ],
    plans: [plan("P1", "H1", "W1", "m-w1")],
    tasks: [],
  };

  // Less-complete pending import must NOT erase established metadata
  const lessComplete = source("W1", {
    country: "unknown",
    ownership: "unknown",
    sharing_status: "unknown",
    operational_status: "unknown",
    location_precision: "unknown",
    preferred_language: "und",
  });
  const firstImport = planBatch(
    {
      sources: [lessComplete],
      measurements: [
        meas("m-upload-1", "W1", 60, {
          collection_date: "2026-12-01",
          method: "user_entry",
          verification_status: "pending_review",
        }),
      ],
    },
    baseSettings,
    initial,
    { now: NOW, reviewedAt: REVIEWED_AT },
  );
  // Existing metadata preserved!
  assert.equal(firstImport.sources.length, 0);
  // Pending elevated result conservatively suspends P1, AND does NOT pick DEMO-BACKUP!
  assert.deepEqual(firstImport.report.suspended_plan_ids, ["P1"]);
  assert.equal(firstImport.report.replacements.length, 0);

  // Reimporting the identical measurement (even with a different measurement_id!) creates 0 new measurements, plans, or tasks
  const afterFirst = applyPlanToSnapshot(initial, firstImport);
  const duplicateImport = planBatch(
    {
      sources: [lessComplete],
      measurements: [
        meas("m-upload-random-new-id", "W1", 60, {
          collection_date: "2026-12-01",
          method: "user_entry",
          verification_status: "pending_review",
        }),
      ],
    },
    baseSettings,
    afterFirst,
    { now: NOW, reviewedAt: REVIEWED_AT },
  );
  assert.equal(duplicateImport.measurements.length, 0);
  assert.equal(duplicateImport.plans.length, 0);
  assert.equal(duplicateImport.tasks.length, 0);

  // Legitimately distinct measurement (new date) IS preserved
  const distinctImport = planBatch(
    {
      sources: [],
      measurements: [
        meas("m-upload-2", "W1", 72, {
          collection_date: "2026-12-05",
          method: "lab",
          verification_status: "verified",
        }),
      ],
    },
    baseSettings,
    afterFirst,
    { now: NOW, reviewedAt: REVIEWED_AT },
  );
  assert.equal(distinctImport.measurements.length, 1);

  // Divergent coordinates (> 1 m) on existing source_id throws cleanly
  assert.throws(
    () =>
      planBatch(
        {
          sources: [source("W1", { latitude: 23.79, longitude: 90.62 })],
          measurements: [],
        },
        baseSettings,
        afterFirst,
        { now: NOW },
      ),
    /Coordinates differ/,
  );
});

test("P0 #4 & P1 #6: freshness lifecycle triggers and independent same-day sample_event_id preservation", () => {
  // Startup (null), UTC day rollover, and >=1h elapsed all trigger reassessment
  const t0 = Date.parse("2026-12-12T23:30:00Z");
  assert.equal(needsFreshnessReassessment(null, t0), true);
  assert.equal(needsFreshnessReassessment(t0, t0 + 10 * 60_000), false);
  assert.equal(needsFreshnessReassessment(t0, t0 + 61 * 60_000), true);
  // 40 minutes later crosses UTC midnight into 2026-12-13
  assert.equal(needsFreshnessReassessment(t0, Date.parse("2026-12-13T00:10:00Z")), true);

  // Independent replicate samples on the same date with distinct sample_event_id
  // MUST both be preserved even when concentration and method are identical.
  const snap = {
    sources: [source("survey-a:W1")],
    measurements: [
      meas("m-rep-1", "survey-a:W1", 4, {
        collection_date: "2026-11-01",
        sample_event_id: "BOTTLE-A",
      }),
    ],
    plans: [],
    tasks: [],
  };
  const dup = planBatch(
    {
      sources: [],
      measurements: [
        meas("m-rep-1-reimport", "survey-a:W1", 4, {
          collection_date: "2026-11-01",
          sample_event_id: "BOTTLE-A",
        }),
      ],
    },
    baseSettings,
    snap,
    { now: NOW, reviewedAt: REVIEWED_AT },
  );
  assert.equal(dup.measurements.length, 0);

  const independentReplicate = planBatch(
    {
      sources: [],
      measurements: [
        meas("m-rep-2", "survey-a:W1", 4, {
          collection_date: "2026-11-01",
          sample_event_id: "BOTTLE-B",
        }),
      ],
    },
    baseSettings,
    snap,
    { now: NOW, reviewedAt: REVIEWED_AT },
  );
  assert.equal(independentReplicate.measurements.length, 1);
});

test("P0 #5: optimize strictly separates pending_screening from operational eligibility and isolates historical/demo/indeterminate records", () => {
  const batch = {
    sources: [
      source("local:DEMAND", { latitude: 23.78, longitude: 90.62 }),
      source("local:PEND-CAND", {
        latitude: 23.7801,
        longitude: 90.62,
        sharing_status: "unknown",
        operational_status: "unknown",
      }),
      source("local:INDET-CAND", {
        latitude: 23.78012,
        longitude: 90.62,
        sharing_status: "confirmed",
        operational_status: "functional",
      }),
      source("DEMO-CAND", {
        latitude: 23.78015,
        longitude: 90.62,
        data_scope: "demo",
      }),
      source("PK-R00001", {
        latitude: 23.78018,
        longitude: 90.62,
        data_scope: "historical",
      }),
    ],
    measurements: [
      meas("m-d", "local:DEMAND", 80, { verification_status: "pending_review" }),
      meas("m-p", "local:PEND-CAND", 3, { verification_status: "pending_review" }),
      meas("m-ind", "local:INDET-CAND", 12, {
        verification_status: "verified",
        censored: true,
        qualifier: "<",
        detection_limit_ug_l: 12,
      }),
      meas("m-demo", "DEMO-CAND", 2, { data_scope: "demo" }),
      meas("m-pk", "PK-R00001", 2, { data_scope: "historical" }),
    ],
  };

  // Pending screening mode finds local:PEND-CAND, ignores DEMO-CAND, PK-R00001, and indeterminate <12
  const screening = optimize(batch, 5, baseSettings, {
    mode: "pending_screening",
    now: NOW,
  });
  assert.deepEqual(screening.source_ids, ["local:PEND-CAND"]);
  assert.equal(screening.greedy, 1);

  // Operational mode MUST return 0 candidates (pending is NOT operationally eligible; <12 is indeterminate at 10)
  const operational = optimize(batch, 5, baseSettings, {
    mode: "operational",
    now: NOW,
  });
  assert.deepEqual(operational.source_ids, []);
  assert.equal(operational.greedy, 0);
});

test("receipt time does not turn a repeated field import into conflicting evidence", () => {
  const sample = meas("same", "W", 5);
  const previous = { ...sample, imported_at: "2026-11-01T12:00:00Z" };
  const snapshot = { sources: [source("W")], measurements: [previous], plans: [], tasks: [] };
  const repeat = { ...sample, imported_at: REVIEWED_AT };
  const submit = measurement => planBatch({sources: [], measurements:[measurement]}, baseSettings, snapshot, {now:NOW,reviewedAt:REVIEWED_AT});
  assert.equal(submit(repeat).measurements.length, 0);
  assert.throws(() => submit({...repeat,value:85}), /different values/);
});

test("settings coordinator commits earlier transaction even when a later queued transaction fails, and serializes batch imports", async () => {
  const initial = { threshold: 10, radius: 100, freshness_days: 365 };
  const coordinator = createSettingsCoordinator(initial);
  const uiStates = [];
  const notices = [];
  const executionOrder = [];

  let releaseFirst;
  const firstGate = new Promise((r) => {
    releaseFirst = r;
  });

  const p1 = coordinator.updateSettings(
    { ...initial, threshold: 50 },
    async (next) => {
      executionOrder.push("settings-1-start");
      await firstGate;
      executionOrder.push("settings-1-commit");
      return { settings: next, report: { suspended: 0 } };
    },
    {
      onCommit: (committed, _report, isLatest) => {
        uiStates.push(committed);
        if (isLatest) notices.push("saved-1");
      },
      onError: () => notices.push("err-1"),
    },
  );

  const p2 = coordinator.updateSettings(
    { ...initial, threshold: 50, radius: 200 },
    async () => {
      executionOrder.push("settings-2-fail");
      throw new Error("IndexedDB quota exceeded");
    },
    {
      onCommit: (committed) => uiStates.push(committed),
      onError: (_err, isLatest) => {
        if (isLatest) notices.push("err-2");
      },
    },
  );

  let importObservedSettings = null;
  const p3 = coordinator.runWithCommittedSettings(async (committed) => {
    executionOrder.push("import-run");
    importObservedSettings = committed;
    return "ok";
  });

  releaseFirst();
  await Promise.all([p1, p2, p3]);

  assert.deepEqual(coordinator.getSettings(), { threshold: 50, radius: 100, freshness_days: 365 });
  assert.deepEqual(uiStates.at(-1), { threshold: 50, radius: 100, freshness_days: 365 });
  assert.deepEqual(importObservedSettings, { threshold: 50, radius: 100, freshness_days: 365 });
  assert.deepEqual(notices, ["err-2"]);
  assert.deepEqual(executionOrder, [
    "settings-1-start",
    "settings-1-commit",
    "settings-2-fail",
    "import-run",
  ]);
});
