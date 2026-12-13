import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { latestArsenic } from "../src/engine/spatial.ts";
import { optimizeHistoricalSurvey } from "../src/engine/greedyCoverage.ts";
import { planBatch } from "../src/engine/invalidation.ts";
import { demoBatch, demoSnapshot } from "../src/components/replay/demo.ts";

const settings = { threshold: 10, radius: 100 };
function load(prefix) {
  const parts = [1, 2, 3].map((i) =>
    JSON.parse(fs.readFileSync("src/data/" + prefix + "-0" + i + ".json")),
  );
  return {
    sources: parts.flatMap((p) => p.sources),
    measurements: parts.flatMap((p) => p.measurements),
  };
}

test("historical coverage uses the year-marked cohort", () => {
  const batch = load("bangladesh");
  assert.equal(batch.sources.length, 6593);
  const result = optimizeHistoricalSurvey(batch, 20, settings);
  assert.deepEqual(
    [result.greedy, result.density, +result.random_mean.toFixed(1)],
    [497, 314, 91],
  );
});

test("station replay matches aggregate transitions at both thresholds", () => {
  const pre = latestArsenic(load("india-pre").measurements);
  const post = latestArsenic(load("india-post").measurements);
  assert.equal(pre.size, 2007);
  assert.equal(post.size, 2007);
  for (const [threshold, up, down] of [
    [10, 13, 53],
    [50, 6, 19],
  ]) {
    let rise = 0,
      fall = 0;
    for (const [id, m] of pre) {
      const a = m.normalized_ug_l,
        b = post.get(id).normalized_ug_l;
      if (a <= threshold && b > threshold) rise++;
      if (b <= threshold && a > threshold) fall++;
    }
    assert.deepEqual([rise, fall], [up, down]);
  }
});

test("suspension retains evidence and excludes unconfirmed backups", () => {
  const result = planBatch(demoBatch, settings, demoSnapshot);
  assert.equal(result.report.suspended_plan_ids.length, 2);
  assert.ok(result.report.replacements.length);
  const visits = result.tasks.filter((t) => t.reason === "verify_alternative");
  assert.equal(visits.length, 1);
  assert.equal(
    visits[0].affected_plans_count,
    result.report.replacements.length,
  );
  assert.ok(result.report.replacements.every((p) => p.status === "pending"));
  const sources = demoSnapshot.sources.map((s) =>
    s.source_id === "demo-backup" ? { ...s, sharing_status: "unknown" } : s,
  );
  assert.equal(
    planBatch(demoBatch, settings, { ...demoSnapshot, sources }).report
      .replacements.length,
    0,
  );
  const plans = new Map(
    [...demoSnapshot.plans, ...result.plans].map((p) => [p.plan_id, p]),
  );
  const repeat = planBatch(demoBatch, settings, {
    ...demoSnapshot,
    plans: [...plans.values()],
    tasks: result.tasks,
    measurements: [...demoSnapshot.measurements, ...result.measurements],
  });
  assert.equal(repeat.report.suspended_plan_ids.length, 0);
  assert.equal(repeat.measurements.length, 0);
});

test("lower authority cannot clear lab evidence in either input order", () => {
  const lab = demoBatch.measurements[0];
  const field = {
    ...lab,
    method: "field_kit",
    collection_date: "2099-01-01",
    normalized_ug_l: 1,
  };
  for (const rows of [
    [field, lab],
    [lab, field],
  ])
    assert.equal(latestArsenic(rows).get(lab.source_id), lab);
});
