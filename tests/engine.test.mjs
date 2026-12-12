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
