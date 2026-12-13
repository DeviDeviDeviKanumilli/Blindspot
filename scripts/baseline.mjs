import { readFileSync } from "node:fs";
import { distanceMeters } from "../src/engine/spatial.ts";
import { optimize } from "../src/engine/greedyCoverage.ts";

const raw = JSON.parse(
  readFileSync(new URL("../src/data/bd.json", import.meta.url), "utf8"),
);
const points = raw.map(([id, latitude, longitude, value]) => ({
  source_id: "BD-" + id,
  external_id: String(id),
  country: "Bangladesh",
  latitude: Number(latitude),
  longitude: Number(longitude),
  location_precision: "survey",
  source_type: "drinking_well",
  ownership: "unknown",
  sharing_status: "unknown",
  operational_status: "unknown",
  preferred_language: "bn",
  value: Number(value),
}));

const batch = {
  sources: points,
  measurements: points.map((p) => ({
    measurement_id: p.source_id,
    source_id: p.source_id,
    analyte: "arsenic",
    value: p.value,
    original_unit: "ppb",
    normalized_ug_l: p.value,
    collection_date: "",
    method: "lab",
    verification_status: "pending_review",
    dataset_id: "hydroshare-arai-2021-dataset-2",
  })),
};

const high50 = points.filter((p) => p.value > 50);
const high10 = points.filter((p) => p.value > 10);
const cand10 = points.filter((p) => p.value <= 10);
const nearest50 = high50.map((p) =>
  Math.min(...cand10.map((s) => distanceMeters(p, s))),
);

console.log("Canonical Araihazar dataset:", {
  total: points.length,
  above50: high50.length,
  above10: high10.length,
  atOrBelow10: cand10.length,
});

console.log("\nStraight-line nearest lower-arsenic (<=10 ug/L) well for >50 ug/L wells:");
for (const radius of [50, 100, 200]) {
  const covered = nearest50.filter((d) => d <= radius).length;
  console.log(
    `  ${radius}m: ${covered} / ${high50.length} (${((covered / high50.length) * 100).toFixed(1)}%)`,
  );
}

console.log("\nCanonical optimizer benchmarks (candidate <= 10 ug/L, deterministic source_id tie-break):");
for (const demandThreshold of [10, 50]) {
  console.log(`\nDemand > ${demandThreshold} ug/L:`);
  for (const radius of [50, 100, 200]) {
    for (const budget of [5, 10, 20, 50, 100]) {
      const r = optimize(batch, budget, { threshold: 10, radius }, demandThreshold);
      console.log(
        `  r=${String(radius).padStart(3)}m k=${String(budget).padStart(3)}: greedy=${String(r.greedy).padStart(4)} density=${String(r.density).padStart(4)} random=${r.random_mean.toFixed(1).padStart(6)}`,
      );
    }
  }
}
