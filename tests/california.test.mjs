import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { latest } from "../src/engine/spatial.ts";
import { optimize } from "../src/engine/greedyCoverage.ts";
import { california, californiaRecords } from "../src/data/california.ts";

test("California observations preserve station identity, dates and units", () => {
  assert.equal(california.measurements.length, 486);
  assert.equal(california.sources.length, 423);
  const ids = new Set(california.sources.map((s) => s.source_id));
  assert.equal(ids.size, 423);
  const observations = new Map(
    californiaRecords.rows.map((row) => [row.result, row]),
  );
  assert.equal(observations.size, 486);
  for (const m of california.measurements) {
    const row = observations.get(m.measurement_id);
    assert.ok(ids.has(row.id));
    assert.equal(m.source_id, row.id);
    assert.match(m.source_id, /^USGS-/);
    assert.equal(m.original_unit, "ug/L");
    assert.equal(m.normalized_ug_l, row.value);
    assert.equal(m.collection_date, row.date);
    assert.match(row.date, /^202[23]-/);
    assert.ok(row.lat > 32 && row.lat < 43 && row.lon > -125 && row.lon < -114);
  }
  const levels = latest(california.measurements);
  assert.equal(
    [...levels.values()].filter((m) => m.normalized_ug_l > 10).length,
    78,
  );
  for (const row of observations.values())
    assert.ok(levels.get(row.id).collection_date >= row.date);
});
test("Monitoring wells cannot be selected for household inspections", () => {
  assert.ok(
    california.sources.every(
      (s) =>
        s.source_type === "monitoring_well" && s.sharing_status === "unknown",
    ),
  );
  assert.deepEqual(
    optimize(california, 20, { radius: 200, threshold: 10 }).source_ids,
    [],
  );
});
