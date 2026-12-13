import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyAtThreshold,
  evaluateEvidence,
  formatMeasurementReading,
  isFutureDate,
  isLowerArsenicEvidence,
  latest,
  parseExactCollectionTime,
  stale,
} from "../src/engine/spatial.ts";

const NOW = Date.parse("2026-12-12T12:00:00Z");
const settings = { threshold: 10, radius: 100, freshness_days: 365 };

test("ISO timestamps reject impossible calendar dates without changing valid date or zone parsing", () => {
  assert.equal(parseExactCollectionTime("2026-02-28"), Date.parse("2026-02-28T00:00:00.000Z"));
  assert.equal(parseExactCollectionTime("2026-02-30"), null);
  assert.equal(parseExactCollectionTime("2026-02-30T00:00:00Z"), null);
  assert.equal(parseExactCollectionTime("2026-02-29T00:00:00+05:30"), null);

  for (const timestamp of [
    "2024-02-29T12:34:56Z",
    "2024-02-29T12:34:56+05:30",
    "2024-02-29T12:34:56",
    "0001-01-01T12:34:56Z",
    "0099-12-31T23:59:59+05:30",
  ]) {
    assert.equal(parseExactCollectionTime(timestamp), Date.parse(timestamp));
  }

  const now = Date.parse("2026-03-01T12:00:00Z");
  assert.equal(isFutureDate("2026-02-30T00:00:00Z", now), false);
  const evidence = evaluateEvidence(
    [
      makeMeasurement({
        measurement_id: "m-valid-date",
        normalized_ug_l: 4,
        collection_date: "2026-02-28T00:00:00Z",
      }),
      makeMeasurement({
        measurement_id: "m-impossible-date",
        normalized_ug_l: 5,
        collection_date: "2026-02-30T00:00:00Z",
      }),
    ],
    10,
    now,
  ).get("W1");
  assert.equal(evidence.verified.measurement_id, "m-valid-date");
  assert.deepEqual(evidence.quarantined, []);
});

function makeMeasurement(overrides = {}) {
  return {
    measurement_id: "m1",
    source_id: "W1",
    analyte: "arsenic",
    value: 5,
    original_unit: "µg/L",
    normalized_ug_l: 5,
    collection_date: "2026-10-01",
    method: "lab",
    verification_status: "verified",
    dataset_id: "d1",
    ...overrides,
  };
}

test("pending low measurement cannot clear verified elevated evidence in either order", () => {
  const high = makeMeasurement({
    measurement_id: "m-high",
    normalized_ug_l: 80,
    collection_date: "2026-01-10",
    method: "lab",
    verification_status: "verified",
  });
  const lowPending = makeMeasurement({
    measurement_id: "m-low",
    normalized_ug_l: 3,
    collection_date: "2026-11-01",
    method: "user_entry",
    verification_status: "pending_review",
  });

  for (const rows of [
    [high, lowPending],
    [lowPending, high],
  ]) {
    const ev = evaluateEvidence(rows, 10, NOW).get("W1");
    assert.equal(ev.verified.measurement_id, "m-high");
    assert.equal(ev.effective.measurement_id, "m-high");
    assert.equal(isLowerArsenicEvidence(ev, settings, NOW), false);
  }
});

test("lower-authority low measurement cannot clear stronger elevated evidence", () => {
  const labHigh = makeMeasurement({
    measurement_id: "m-lab",
    normalized_ug_l: 65,
    collection_date: "2026-03-01",
    method: "lab",
    verification_status: "verified",
  });
  const kitLow = makeMeasurement({
    measurement_id: "m-kit",
    normalized_ug_l: 4,
    collection_date: "2026-11-15",
    method: "field_kit",
    verification_status: "verified",
  });

  for (const rows of [
    [labHigh, kitLow],
    [kitLow, labHigh],
  ]) {
    const ev = evaluateEvidence(rows, 10, NOW).get("W1");
    assert.equal(ev.verified.measurement_id, "m-lab");
    assert.equal(ev.effective.normalized_ug_l, 65);
    assert.equal(isLowerArsenicEvidence(ev, settings, NOW), false);
  }

  // A newer equal-authority verified lab reading CAN update the verified state.
  const labLow = makeMeasurement({
    measurement_id: "m-lab-new",
    normalized_ug_l: 4,
    collection_date: "2026-11-20",
    method: "lab",
    verification_status: "verified",
  });
  const cleared = evaluateEvidence([labHigh, labLow], 10, NOW).get("W1");
  assert.equal(cleared.verified.measurement_id, "m-lab-new");
  assert.equal(isLowerArsenicEvidence(cleared, settings, NOW), true);
});

test("credible conflicting elevated measurement triggers review even with intermediate low lower-tier test", () => {
  const labLow = makeMeasurement({
    measurement_id: "m-lab",
    normalized_ug_l: 4,
    collection_date: "2026-02-01",
    method: "lab",
    verification_status: "verified",
  });
  const kitLowNewer = makeMeasurement({
    measurement_id: "m-kit-low",
    normalized_ug_l: 2,
    collection_date: "2026-08-01",
    method: "field_kit",
    verification_status: "verified",
  });
  const pendingHigh = makeMeasurement({
    measurement_id: "m-pending-high",
    normalized_ug_l: 85,
    collection_date: "2026-06-01",
    method: "user_entry",
    verification_status: "pending_review",
  });

  // Regression test for subtle bug where a newer non-winning field_kit low reading masked an earlier pending high reading
  const ev = evaluateEvidence([labLow, kitLowNewer, pendingHigh], 10, NOW).get("W1");
  assert.equal(ev.hasConflict, true);
  assert.equal(ev.conflictingElevated.measurement_id, "m-pending-high");
  assert.equal(ev.conflictingElevated.verification_status, "pending_review");
  assert.equal(isLowerArsenicEvidence(ev, settings, NOW), false);
});

test("equal-date equal-authority conflicting observations resolve conservatively and flag conflict", () => {
  const a = makeMeasurement({
    measurement_id: "m-a",
    normalized_ug_l: 4,
    collection_date: "2026-10-10",
  });
  const b = makeMeasurement({
    measurement_id: "m-b",
    normalized_ug_l: 42,
    collection_date: "2026-10-10",
  });

  for (const rows of [
    [a, b],
    [b, a],
  ]) {
    const ev = evaluateEvidence(rows, 10, NOW).get("W1");
    assert.equal(ev.verified.normalized_ug_l, 42);
    assert.equal(ev.hasConflict, true);
    assert.equal(isLowerArsenicEvidence(ev, settings, NOW), false);
  }
});

test("evidence resolution is completely invariant to input order across permutations", () => {
  const items = [
    makeMeasurement({ measurement_id: "m1", method: "lab", normalized_ug_l: 6, collection_date: "2026-04-01" }),
    makeMeasurement({ measurement_id: "m2", method: "institutional", normalized_ug_l: 22, collection_date: "2026-07-01" }),
    makeMeasurement({ measurement_id: "m3", method: "field_kit", normalized_ug_l: 3, collection_date: "2026-09-01" }),
    makeMeasurement({ measurement_id: "m4", method: "user_entry", verification_status: "pending_review", normalized_ug_l: 40, collection_date: "2026-08-01" }),
  ];

  function permute(arr) {
    if (arr.length <= 1) return [arr];
    const out = [];
    for (let i = 0; i < arr.length; i++) {
      for (const rest of permute([...arr.slice(0, i), ...arr.slice(i + 1)])) {
        out.push([arr[i], ...rest]);
      }
    }
    return out;
  }

  const perms = permute(items);
  const first = evaluateEvidence(perms[0], 10, NOW).get("W1");
  for (const p of perms.slice(1)) {
    assert.deepEqual(evaluateEvidence(p, 10, NOW).get("W1"), first);
  }
});

test("unknown dates, seasonal labels, stale evidence, and future dates cannot authorize operational plans", () => {
  assert.equal(stale("", NOW, 365), true);
  assert.equal(stale("unknown", NOW, 365), true);
  assert.equal(stale("2024 pre-monsoon", NOW, 365), true);
  assert.equal(stale("2026-02-30", NOW, 365), true);
  // Boundary: 365 days before 2026-12-12 is 2025-12-12 -> stale (>= 365d)
  assert.equal(stale("2025-12-12", NOW, 365), true);
  assert.equal(stale("2025-12-13", NOW, 365), false);
  // Custom 180-day policy
  assert.equal(stale("2026-06-01", NOW, 180), true);
  assert.equal(stale("2026-08-01", NOW, 180), false);
  // Future date
  assert.equal(stale("2026-12-20", NOW, 365), true);

  for (const badDate of ["", "unknown", "2024 post-monsoon", "2024-01-01", "2027-01-01"]) {
    const m = makeMeasurement({ measurement_id: "m-" + badDate, collection_date: badDate, normalized_ug_l: 3 });
    const ev = evaluateEvidence([m], 10, NOW).get("W1");
    assert.equal(isLowerArsenicEvidence(ev, settings, NOW), false, `Date ${badDate} should not authorize`);
    if (badDate === "2027-01-01") {
      assert.equal(ev.quarantined.length, 1);
      assert.equal(ev.verified, undefined);
      assert.equal(latest([m], 10, NOW).get("W1"), undefined);
    }
  }
});

test("P0 #2 regression: newer lower-authority low reading cannot mask an earlier lower-authority elevated conflict", () => {
  const labLow = makeMeasurement({
    measurement_id: "m-lab-jan",
    normalized_ug_l: 5,
    collection_date: "2026-01-15",
    method: "lab",
    verification_status: "verified",
  });
  const kitHigh = makeMeasurement({
    measurement_id: "m-kit-jun",
    normalized_ug_l: 100,
    collection_date: "2026-06-15",
    method: "field_kit",
    verification_status: "verified",
  });
  const kitLowLater = makeMeasurement({
    measurement_id: "m-kit-jul",
    normalized_ug_l: 5,
    collection_date: "2026-07-15",
    method: "field_kit",
    verification_status: "verified",
  });

  // Across all 6 input permutations, verified field_kit=5 CANNOT erase field_kit=100 conflict
  const perms = [
    [labLow, kitHigh, kitLowLater],
    [labLow, kitLowLater, kitHigh],
    [kitHigh, labLow, kitLowLater],
    [kitHigh, kitLowLater, labLow],
    [kitLowLater, labLow, kitHigh],
    [kitLowLater, kitHigh, labLow],
  ];
  for (const rows of perms) {
    const ev = evaluateEvidence(rows, 10, NOW).get("W1");
    assert.equal(ev.verified.measurement_id, "m-lab-jan");
    assert.equal(ev.hasConflict, true);
    assert.equal(ev.conflictingElevated?.measurement_id, "m-kit-jun");
    assert.equal(isLowerArsenicEvidence(ev, settings, NOW), false);
  }

  // Same for pending_review: pending=100 followed by pending=3 must remain flagged
  const pendingHigh = makeMeasurement({
    measurement_id: "m-pend-jun",
    normalized_ug_l: 100,
    collection_date: "2026-06-15",
    method: "user_entry",
    verification_status: "pending_review",
  });
  const pendingLow = makeMeasurement({
    measurement_id: "m-pend-jul",
    normalized_ug_l: 3,
    collection_date: "2026-07-15",
    method: "user_entry",
    verification_status: "pending_review",
  });
  const evPend = evaluateEvidence([labLow, pendingHigh, pendingLow], 10, NOW).get("W1");
  assert.equal(evPend.hasConflict, true);
  assert.equal(evPend.conflictingElevated?.measurement_id, "m-pend-jun");
  assert.equal(isLowerArsenicEvidence(evPend, settings, NOW), false);

  // ONLY a strictly newer verified reading at >= top authority (lab) resolves the conflict
  const labCleared = makeMeasurement({
    measurement_id: "m-lab-aug",
    normalized_ug_l: 4,
    collection_date: "2026-08-15",
    method: "lab",
    verification_status: "verified",
  });
  const evCleared = evaluateEvidence(
    [labLow, kitHigh, kitLowLater, labCleared],
    10,
    NOW,
  ).get("W1");
  assert.equal(evCleared.verified.measurement_id, "m-lab-aug");
  assert.equal(evCleared.hasConflict, false);
  assert.equal(evCleared.conflictingElevated, undefined);
  assert.equal(isLowerArsenicEvidence(evCleared, settings, NOW), true);
});

test("P0 #1 censoring: classifyAtThreshold handles detected, determinate non-detect, and indeterminate non-detect", () => {
  const detectedHigh = makeMeasurement({ normalized_ug_l: 12, censored: false, qualifier: "=" });
  const detectedLow = makeMeasurement({ normalized_ug_l: 8, censored: false, qualifier: "=" });
  const ndLowDl = makeMeasurement({
    normalized_ug_l: 2,
    censored: true,
    qualifier: "<",
    detection_limit_ug_l: 2,
  });
  const ndHighDl = makeMeasurement({
    normalized_ug_l: 12,
    censored: true,
    qualifier: "<",
    detection_limit_ug_l: 12,
  });
  const ndMissingDl = makeMeasurement({
    normalized_ug_l: Number.NaN,
    censored: true,
    qualifier: "ND",
    detection_limit_ug_l: null,
  });

  assert.equal(classifyAtThreshold(detectedHigh, 10), "exceeds");
  assert.equal(classifyAtThreshold(detectedLow, 10), "at_or_below");
  assert.equal(classifyAtThreshold(ndLowDl, 10), "at_or_below");
  assert.equal(classifyAtThreshold(ndHighDl, 10), "indeterminate");
  assert.equal(classifyAtThreshold(ndHighDl, 50), "at_or_below");
  assert.equal(classifyAtThreshold(ndMissingDl, 10), "indeterminate");
  assert.equal(classifyAtThreshold(ndMissingDl, 50), "indeterminate");

  // Indeterminate non-detect at 10 ug/L MUST NOT authorize lower-arsenic evidence at 10 ug/L,
  // but CAN satisfy threshold 50 ug/L when fresh & verified.
  const evHighDl10 = evaluateEvidence([ndHighDl], 10, NOW).get("W1");
  assert.equal(isLowerArsenicEvidence(evHighDl10, { ...settings, threshold: 10 }, NOW), false);
  const evHighDl50 = evaluateEvidence([ndHighDl], 50, NOW).get("W1");
  assert.equal(isLowerArsenicEvidence(evHighDl50, { ...settings, threshold: 50 }, NOW), true);
});

test("formatMeasurementReading preserves censoring and never renders NaN µg/L", () => {
  const cases = [
    [makeMeasurement({ normalized_ug_l: 42 }), 10, "42 µg/L", "exceeds"],
    [
      makeMeasurement({
        normalized_ug_l: Number.NaN,
        censored: true,
        qualifier: "<",
        detection_limit_ug_l: 0.5,
      }),
      10,
      "< 0.5 µg/L",
      "at_or_below",
    ],
    [
      makeMeasurement({
        normalized_ug_l: Number.NaN,
        censored: true,
        qualifier: "<",
        detection_limit_ug_l: 30,
      }),
      10,
      "< 30 µg/L (indeterminate)",
      "indeterminate",
    ],
    [
      makeMeasurement({
        normalized_ug_l: Number.NaN,
        censored: true,
        qualifier: "<",
        detection_limit_ug_l: 30,
      }),
      50,
      "< 30 µg/L",
      "at_or_below",
    ],
    [
      makeMeasurement({
        normalized_ug_l: Number.NaN,
        censored: true,
        qualifier: "ND",
        detection_limit_ug_l: null,
      }),
      10,
      "ND (no DL · indeterminate)",
      "indeterminate",
    ],
    [
      makeMeasurement({
        normalized_ug_l: Number.NaN,
        censored: false,
      }),
      10,
      "Indeterminate",
      "indeterminate",
    ],
  ];

  for (const [m, thr, expectedText, expectedClass] of cases) {
    const out = formatMeasurementReading(m, thr);
    assert.equal(out.text, expectedText);
    assert.equal(out.classification, expectedClass);
    assert.ok(!out.text.includes("NaN"), `must never render NaN: ${out.text}`);
  }
});
