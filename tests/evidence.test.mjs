import test from "node:test";
import assert from "node:assert/strict";
import {
  evaluateEvidence,
  isLowerArsenicEvidence,
  latest,
  stale,
} from "../src/engine/spatial.ts";

const NOW = Date.parse("2026-12-12T12:00:00Z");
const settings = { threshold: 10, radius: 100, freshness_days: 365 };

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
