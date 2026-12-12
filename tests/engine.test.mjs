import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { optimize } from "../src/engine/greedyCoverage.ts";
import { matchIndia } from "../src/engine/replay.ts";
import { validateBatch } from "../src/engine/validation.ts";
import { accessible, distanceMeters } from "../src/engine/spatial.ts";
const settings = { threshold: 10, radius: 100 };
const row = {
  source_id: "A",
  latitude: "23",
  longitude: "90",
  arsenic: "0.02",
  unit: "mg/L",
  collection_date: "2024-01-01",
};
test("rejects invalid GPS, values, duplicate IDs, missing units and demo IDs", () => {
  for (const delta of [
    { latitude: "91" },
    { longitude: "" },
    { arsenic: "-1" },
    { unit: "" },
    { source_id: "DEMO-H1" },
  ])
    assert.throws(() => validateBatch([{ ...row, ...delta }]));
  assert.throws(() => validateBatch([row, row]));
  const b = validateBatch([row]);
  assert.equal(b.measurements[0].normalized_ug_l, 20);
  assert.equal(accessible(b.sources[0]), false);
  assert.equal(distanceMeters(b.sources[0], b.sources[0]), 0);
});
test("Araihazar Haversine coverage at 100 m, 20 inspections", () => {
  const points = JSON.parse(fs.readFileSync("src/data/bd.json"));
  const sources = points.map(([source_id, latitude, longitude]) => ({
    source_id,
    latitude,
    longitude,
    source_type: "drinking_well",
  }));
  const measurements = points.map(([source_id, , , normalized_ug_l]) => ({
    source_id,
    analyte: "arsenic",
    normalized_ug_l,
  }));
  for (const [threshold, g, d, r] of [
    [10, 641, 365, 162.5],
    [50, 497, 314, 91],
  ]) {
    const result = optimize({ sources, measurements }, 20, settings, threshold);
    assert.deepEqual(
      [result.greedy, result.density, +result.random_mean.toFixed(1)],
      [g, d, r],
    );
  }
});
test("ambiguous monitoring stations are excluded", () => {
  const header = "State,Station,Latitude,Longitude,Season,As_ppb\n";
  const rows = "A,B,2,3,Pre-Monsoon,5\nA,B,2,3,Post-Monsoon,15\n";
  assert.equal(matchIndia(header + rows)[0].after, 15);
  assert.throws(() => matchIndia(header + rows + rows));
});
import { latest, stale } from "../src/engine/spatial.ts";
test("unreviewed reductions cannot clear a verified exceedance in either input order", () => {
  const high = {
    source_id: "W",
    method: "lab",
    analyte: "arsenic",
    normalized_ug_l: 80,
    verification_status: "verified",
    collection_date: "2024-01-01",
  };
  const low = {
    ...high,
    method: "user_entry",
    normalized_ug_l: 3,
    verification_status: "pending_review",
    collection_date: "2025-01-01",
  };
  for (const rows of [
    [high, low],
    [low, high],
  ])
    assert.equal(latest(rows).get("W"), high);
  assert.equal(
    latest([
      high,
      { ...high, collection_date: "2025-02-04", normalized_ug_l: 4 },
    ]).get("W").normalized_ug_l,
    4,
  );
  assert.equal(stale("", Date.now()), true);
  assert.equal(stale("2024-01-01", Date.parse("2026-06-01")), true);
});
test("restricted or unconfirmed access never qualifies for switching", () => {
  const base = {
    source_type: "drinking_well",
    operational_status: "functional",
    sharing_status: "confirmed",
    ownership: "community",
  };
  assert.equal(accessible(base), true);
  for (const change of [
    { ownership: "private_restricted" },
    { operational_status: "broken" },
    { sharing_status: "unknown" },
    { source_type: "monitoring_well" },
  ])
    assert.equal(accessible({ ...base, ...change }), false);
});
