import { readFileSync } from "node:fs";
import { distanceMeters } from "../src/engine/spatial.ts";
import { optimize } from "../src/engine/greedyCoverage.ts";

function readJson(rel) {
  return JSON.parse(readFileSync(new URL(rel, import.meta.url), "utf8"));
}

function makeBatch(rows, { prefix, country, method, dataset_id }) {
  const sources = rows.map(([id, lat, lon]) => ({
    source_id: prefix + id,
    external_id: String(id),
    country,
    latitude: Number(lat),
    longitude: Number(lon),
    location_precision: "survey",
    source_type: "drinking_well",
    ownership: "unknown",
    sharing_status: "unknown",
    operational_status: "unknown",
    preferred_language: "und",
  }));
  const measurements = rows.map(([id, , , val]) => ({
    measurement_id: prefix + id,
    source_id: prefix + id,
    analyte: "arsenic",
    value: Number(val),
    original_unit: "ug/L",
    normalized_ug_l: Number(val),
    collection_date: "",
    method,
    verification_status: "pending_review",
    dataset_id,
  }));
  return { sources, measurements };
}

function runMatrix(label, batch, budgets) {
  console.log(`\n=== ${label} (${batch.sources.length.toLocaleString()} records) ===`);
  const tStart = performance.now();
  let runs = 0;
  for (const demandThreshold of [10, 50]) {
    console.log(`  Demand > ${demandThreshold} ug/L (Candidate <= 10 ug/L):`);
    for (const radius of [50, 100, 200]) {
      for (const budget of budgets) {
        const t0 = performance.now();
        const r = optimize(batch, budget, { threshold: 10, radius }, demandThreshold);
        const ms = performance.now() - t0;
        runs++;
        console.log(
          `    r=${String(radius).padStart(3)}m k=${String(budget).padStart(3)}: greedy=${String(r.greedy).padStart(4)} density=${String(r.density).padStart(4)} random=${r.random_mean.toFixed(1).padStart(6)} (${ms.toFixed(1)} ms)`,
        );
      }
    }
  }
  console.log(`  Total ${runs} runs: ${(performance.now() - tStart).toFixed(1)} ms`);
}

// 1. Araihazar, Bangladesh (6,595)
const bdRaw = readJson("../src/data/bd.json");
const bdBatch = makeBatch(bdRaw, {
  prefix: "BD-",
  country: "Bangladesh",
  method: "lab",
  dataset_id: "hydroshare-arai-2021-dataset-2",
});
const bdHigh50 = bdRaw.filter((p) => p[3] > 50);
const bdCand10 = bdRaw.filter((p) => p[3] <= 10);
const nearest50 = bdHigh50.map((p) =>
  Math.min(
    ...bdCand10.map((s) =>
      distanceMeters({ latitude: p[1], longitude: p[2] }, { latitude: s[1], longitude: s[2] }),
    ),
  ),
);
console.log("Araihazar >50 ug/L nearest <=10 ug/L straight-line baseline:");
for (const radius of [50, 100, 200]) {
  const c = nearest50.filter((d) => d <= radius).length;
  console.log(`  ${radius}m: ${c} / ${bdHigh50.length} (${((100 * c) / bdHigh50.length).toFixed(1)}%)`);
}
runMatrix("Araihazar, Bangladesh (Lab)", bdBatch, [5, 10, 20, 50, 100]);

// 2. Northern Punjab, Pakistan (20,575)
const pkRaw = readJson("../src/data/pk_2724.json").map(([idx, , lat, lon, asVal]) => [
  String(idx).padStart(5, "0"),
  lat,
  lon,
  asVal,
]);
const pkBatch = makeBatch(pkRaw, {
  prefix: "PK-R",
  country: "Pakistan",
  method: "field_kit",
  dataset_id: "earthchem-2724-pakistan-punjab",
});
runMatrix("Northern Punjab, Pakistan (ITS Econo Quick Field Kit)", pkBatch, [5, 10, 20, 50, 100]);

// 3. Mandari Village, Bangladesh (236)
const mndRaw = readJson("../src/data/bgs_mandari.json").map(([sid, lat, lon, asLab]) => [
  sid,
  lat,
  lon,
  asLab,
]);
const mndBatch = makeBatch(mndRaw, {
  prefix: "MND-",
  country: "Bangladesh",
  method: "lab",
  dataset_id: "bgs-dphe-mandari-2001",
});
runMatrix("Mandari Village, Lakshmipur (BGS Lab)", mndBatch, [5, 10, 20]);

// 4. BGS National applicability summary
const bgsNatMeta = readJson("../src/data/bgs_national_meta.json");
console.log("\n=== BGS National Survey (3,534 boreholes, 61 districts) ===");
console.log(" ", bgsNatMeta.spatial_density_assessment);

// 5. HydroShare Dataset 1 paired validation
const hsPaired = readJson("../src/data/hs_paired_validation.json");
console.log("\n=== HydroShare Dataset 1 Paired Validation (n = 943) ===");
console.log("  @10 ug/L:", hsPaired.thresholds["10"]);
console.log("  @50 ug/L:", hsPaired.thresholds["50"]);
