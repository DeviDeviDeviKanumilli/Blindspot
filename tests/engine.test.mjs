import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { optimize } from "../src/engine/greedyCoverage.ts";
import { matchIndia } from "../src/engine/replay.ts";
import {
  accessible,
  distanceMeters,
  indexNearby,
} from "../src/engine/spatial.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BD_PATH = path.join(ROOT, "src/data/bd.json");

function referenceHaversine(a, b) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.latitude)) *
      Math.cos(toRad(b.latitude)) *
      Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(s), Math.sqrt(Math.max(0, 1 - s)));
}

test("distanceMeters agrees with independent reference across global edge cases", () => {
  const pairs = [
    [
      { latitude: 23.78, longitude: 90.62 },
      { latitude: 23.78, longitude: 90.62 },
    ],
    [
      { latitude: 23.78, longitude: 90.62 },
      { latitude: 23.7809, longitude: 90.62 },
    ],
    [
      { latitude: 0, longitude: 179.999 },
      { latitude: 0, longitude: -179.999 },
    ],
    [
      { latitude: 89.999, longitude: 0 },
      { latitude: 89.999, longitude: 180 },
    ],
    [
      { latitude: -89.999, longitude: 45 },
      { latitude: -89.999, longitude: -135 },
    ],
    [
      { latitude: 0, longitude: 0 },
      { latitude: 0, longitude: 180 },
    ],
  ];
  for (const [a, b] of pairs) {
    const d = distanceMeters(a, b);
    const ref = referenceHaversine(a, b);
    assert.ok(
      Math.abs(d - ref) < 1e-6,
      `Expected ${d} to match ${ref}`,
    );
  }
});

test("3D spatial index matches brute force at mid-latitudes, poles, and antimeridian", () => {
  const pts = [
    // Araihazar cluster
    { id: "a1", latitude: 23.78, longitude: 90.62 },
    { id: "a2", latitude: 23.7805, longitude: 90.6204 },
    { id: "a3", latitude: 23.782, longitude: 90.621 },
    // Antimeridian pair (~222 m apart across ±180)
    { id: "d1", latitude: 0, longitude: 179.9995 },
    { id: "d2", latitude: 0, longitude: -179.9995 },
    // North pole pair (~222 m apart across 180 deg lon)
    { id: "p1", latitude: 89.999, longitude: 10 },
    { id: "p2", latitude: 89.999, longitude: -170 },
    // South pole pair
    { id: "s1", latitude: -89.9995, longitude: 0 },
    { id: "s2", latitude: -89.9995, longitude: 180 },
  ];

  for (const radius of [50, 100, 200, 300]) {
    const query = indexNearby(pts, radius);
    for (const origin of pts) {
      const indexed = query(origin)
        .map((p) => p.id)
        .sort();
      const brute = pts
        .filter((p) => distanceMeters(origin, p) <= radius)
        .map((p) => p.id)
        .sort();
      assert.deepEqual(indexed, brute);
    }
  }
});

test("exact analytical random expectation matches exhaustive enumeration on small fixture", () => {
  // 4 candidates, 5 demand points with varying overlaps
  const sources = [
    { source_id: "C1", country: "X", latitude: 0, longitude: 0, source_type: "drinking_well", sharing_status: "unknown", operational_status: "unknown", ownership: "unknown", location_precision: "gps", external_id: "C1", preferred_language: "en" },
    { source_id: "C2", country: "X", latitude: 0, longitude: 0.0005, source_type: "drinking_well", sharing_status: "unknown", operational_status: "unknown", ownership: "unknown", location_precision: "gps", external_id: "C2", preferred_language: "en" },
    { source_id: "C3", country: "X", latitude: 0, longitude: 0.002, source_type: "drinking_well", sharing_status: "unknown", operational_status: "unknown", ownership: "unknown", location_precision: "gps", external_id: "C3", preferred_language: "en" },
    { source_id: "C4", country: "X", latitude: 0, longitude: 0.01, source_type: "drinking_well", sharing_status: "unknown", operational_status: "unknown", ownership: "unknown", location_precision: "gps", external_id: "C4", preferred_language: "en" },
    // Demands
    { source_id: "D1", country: "X", latitude: 0, longitude: 0.0002, source_type: "drinking_well", sharing_status: "unknown", operational_status: "unknown", ownership: "unknown", location_precision: "gps", external_id: "D1", preferred_language: "en" },
    { source_id: "D2", country: "X", latitude: 0, longitude: 0.0003, source_type: "drinking_well", sharing_status: "unknown", operational_status: "unknown", ownership: "unknown", location_precision: "gps", external_id: "D2", preferred_language: "en" },
    { source_id: "D3", country: "X", latitude: 0, longitude: 0.0007, source_type: "drinking_well", sharing_status: "unknown", operational_status: "unknown", ownership: "unknown", location_precision: "gps", external_id: "D3", preferred_language: "en" },
    { source_id: "D4", country: "X", latitude: 0, longitude: 0.0021, source_type: "drinking_well", sharing_status: "unknown", operational_status: "unknown", ownership: "unknown", location_precision: "gps", external_id: "D4", preferred_language: "en" },
    { source_id: "D5", country: "X", latitude: 0, longitude: 0.02, source_type: "drinking_well", sharing_status: "unknown", operational_status: "unknown", ownership: "unknown", location_precision: "gps", external_id: "D5", preferred_language: "en" },
  ];
  const measurements = sources.map((s) => ({
    measurement_id: `m-${s.source_id}`,
    source_id: s.source_id,
    analyte: "arsenic",
    value: s.source_id.startsWith("C") ? 5 : 80,
    original_unit: "µg/L",
    normalized_ug_l: s.source_id.startsWith("C") ? 5 : 80,
    collection_date: "2026-01-01",
    method: "lab",
    verification_status: "verified",
    dataset_id: "fixture",
  }));

  const cands = sources.filter((s) => s.source_id.startsWith("C"));
  const dems = sources.filter((s) => s.source_id.startsWith("D"));
  const radius = 100;

  // Exhaustively enumerate all C(4, k) subsets for k = 1, 2, 3, 4
  function combinations(arr, k) {
    if (k === 0) return [[]];
    if (arr.length < k) return [];
    const [first, ...rest] = arr;
    return [
      ...combinations(rest, k - 1).map((c) => [first, ...c]),
      ...combinations(rest, k),
    ];
  }

  for (const k of [1, 2, 3, 4]) {
    const subsets = combinations(cands, k);
    let totalCovered = 0;
    let exactOptimal = 0;
    for (const subset of subsets) {
      const cov = new Set();
      for (const c of subset) {
        for (const d of dems) {
          if (distanceMeters(c, d) <= radius) cov.add(d.source_id);
        }
      }
      totalCovered += cov.size;
      exactOptimal = Math.max(exactOptimal, cov.size);
    }
    const expectedMean = totalCovered / subsets.length;
    const res = optimize({ sources, measurements }, k, { threshold: 10, radius });
    assert.ok(
      Math.abs(res.random_mean - expectedMean) < 1e-12,
      `k=${k}: analytical ${res.random_mean} !== exhaustive ${expectedMean}`,
    );
    assert.equal(new Set(res.source_ids).size, res.source_ids.length);
    assert.ok(res.greedy <= exactOptimal);
    assert.ok(res.greedy >= exactOptimal * (1 - 1 / Math.E) - 1e-9);
  }
});

test("optimizer handles edge cases, cross-country exclusion, and input-order invariance", () => {
  const baseSource = {
    location_precision: "gps",
    source_type: "drinking_well",
    ownership: "unknown",
    sharing_status: "unknown",
    operational_status: "unknown",
    preferred_language: "en",
  };
  const sources = [
    { ...baseSource, source_id: "C-BD", external_id: "C-BD", country: "Bangladesh", latitude: 23.78, longitude: 90.62 },
    { ...baseSource, source_id: "D-IN", external_id: "D-IN", country: "India", latitude: 23.7801, longitude: 90.62 },
    { ...baseSource, source_id: "D-BD", external_id: "D-BD", country: "Bangladesh", latitude: 23.7801, longitude: 90.62 },
    { ...baseSource, source_id: "BAD-COORD", external_id: "BAD-COORD", country: "Bangladesh", latitude: 999, longitude: 90.62 },
  ];
  const measurements = [
    { measurement_id: "m1", source_id: "C-BD", analyte: "arsenic", value: 4, original_unit: "µg/L", normalized_ug_l: 4, collection_date: "", method: "lab", verification_status: "verified", dataset_id: "t" },
    { measurement_id: "m2", source_id: "D-IN", analyte: "arsenic", value: 90, original_unit: "µg/L", normalized_ug_l: 90, collection_date: "", method: "lab", verification_status: "verified", dataset_id: "t" },
    { measurement_id: "m3", source_id: "D-BD", analyte: "arsenic", value: 90, original_unit: "µg/L", normalized_ug_l: 90, collection_date: "", method: "lab", verification_status: "verified", dataset_id: "t" },
    { measurement_id: "m4", source_id: "BAD-COORD", analyte: "arsenic", value: 90, original_unit: "µg/L", normalized_ug_l: 90, collection_date: "", method: "lab", verification_status: "verified", dataset_id: "t" },
  ];

  // Cross-country demand D-IN is NOT covered by C-BD; invalid coord excluded
  const res = optimize({ sources, measurements }, 10, { threshold: 10, radius: 100 });
  assert.equal(res.greedy, 1);
  assert.deepEqual(res.source_ids, ["C-BD"]);

  // Zero, negative, NaN budget and empty inputs
  for (const b of [0, -5, Number.NaN]) {
    const r = optimize({ sources, measurements }, b, { threshold: 10, radius: 100 });
    assert.deepEqual(r, { source_ids: [], greedy: 0, density: 0, random_mean: 0 });
  }
  assert.deepEqual(
    optimize({ sources: [], measurements: [] }, 5, { threshold: 10, radius: 100 }),
    { source_ids: [], greedy: 0, density: 0, random_mean: 0 },
  );

  // Order invariance
  const rev = optimize(
    { sources: [...sources].reverse(), measurements: [...measurements].reverse() },
    10,
    { threshold: 10, radius: 100 },
  );
  assert.deepEqual(rev, res);
});

test("optimizer excludes conflicting duplicate source IDs independent of order", () => {
  const baseSource = {
    country: "X",
    location_precision: "gps",
    source_type: "drinking_well",
    ownership: "community",
    sharing_status: "confirmed",
    operational_status: "functional",
    preferred_language: "en",
  };
  const candidate = {
    ...baseSource,
    source_id: "CANDIDATE",
    external_id: "CANDIDATE",
    latitude: 0,
    longitude: 0,
  };
  const demand = {
    ...baseSource,
    source_id: "DEMAND",
    external_id: "DEMAND",
    sharing_status: "unknown",
    latitude: 0,
    longitude: 0.0005,
  };
  const conflictingCandidate = {
    ...candidate,
    source_id: "DUP-CANDIDATE",
    external_id: "DUP-CANDIDATE",
  };
  const conflictingDeniedCandidate = {
    ...conflictingCandidate,
    sharing_status: "denied",
  };
  const conflictingDemand = {
    ...demand,
    source_id: "DUP-DEMAND",
    external_id: "DUP-DEMAND",
  };
  const distantConflictingDemand = {
    ...conflictingDemand,
    latitude: 0,
    longitude: 1,
  };
  const measurements = [
    [candidate, 5],
    [demand, 80],
    [conflictingCandidate, 5],
    [conflictingDemand, 80],
  ].map(([source, value]) => ({
    measurement_id: `m-${source.source_id}`,
    source_id: source.source_id,
    analyte: "arsenic",
    value,
    original_unit: "µg/L",
    normalized_ug_l: value,
    collection_date: "2026-01-01",
    method: "lab",
    verification_status: "verified",
    dataset_id: "fixture",
  }));
  const settings = { threshold: 10, radius: 100 };
  const expected = optimize({ sources: [candidate, demand], measurements }, 1, settings);
  const sources = [
    candidate,
    demand,
    conflictingCandidate,
    conflictingDeniedCandidate,
    conflictingDemand,
    distantConflictingDemand,
  ];

  assert.deepEqual(expected.source_ids, ["CANDIDATE"]);
  assert.deepEqual(optimize({ sources, measurements }, 1, settings), expected);
  assert.deepEqual(
    optimize({ sources: [...sources].reverse(), measurements }, 1, settings),
    expected,
  );
  assert.deepEqual(
    optimize(
      { sources: [candidate, { ...candidate }, demand], measurements },
      1,
      settings,
    ),
    expected,
  );
});

test("canonical Araihazar (6,595 wells) benchmarks are exact and order-invariant", () => {
  const points = JSON.parse(fs.readFileSync(BD_PATH, "utf8"));
  assert.equal(points.length, 6595);

  const sources = points.map(([id, latitude, longitude]) => ({
    source_id: "BD-" + id,
    external_id: String(id),
    country: "Bangladesh",
    latitude,
    longitude,
    location_precision: "survey",
    source_type: "drinking_well",
    ownership: "unknown",
    sharing_status: "unknown",
    operational_status: "unknown",
    preferred_language: "bn",
  }));
  const measurements = points.map(([id, , , normalized_ug_l]) => ({
    measurement_id: "BD-" + id,
    source_id: "BD-" + id,
    analyte: "arsenic",
    value: normalized_ug_l,
    original_unit: "ppb",
    normalized_ug_l,
    collection_date: "",
    method: "lab",
    verification_status: "pending_review",
    dataset_id: "hydroshare-arai-2021-dataset-2",
  }));

  const expected = [
    // [radius, budget, demandThreshold, greedy, density, random_1dp]
    [100, 20, 10, 641, 339, 162.5],
    [100, 20, 50, 497, 313, 91.0],
    [50, 20, 50, 202, 155, 26.3],
    [200, 20, 50, 1147, 463, 273.9],
    [100, 50, 50, 944, 510, 213.1],
  ];

  for (const [radius, budget, demandThreshold, g, d, r] of expected) {
    const res = optimize(
      { sources, measurements },
      budget,
      { threshold: 10, radius },
      demandThreshold,
    );
    assert.deepEqual(
      [res.greedy, res.density, +res.random_mean.toFixed(1)],
      [g, d, r],
      `Mismatch at r=${radius}, k=${budget}, demand>${demandThreshold}`,
    );
    assert.equal(new Set(res.source_ids).size, res.source_ids.length);
  }

  // Reversing input order yields identical results
  const forward = optimize({ sources, measurements }, 20, { threshold: 10, radius: 100 }, 50);
  const backward = optimize(
    { sources: [...sources].reverse(), measurements: [...measurements].reverse() },
    20,
    { threshold: 10, radius: 100 },
    50,
  );
  assert.deepEqual(backward, forward);
});

test("seasonal India pairing excludes ambiguous, invalid, and single-season records", () => {
  const header = "State,Station,Latitude,Longitude,Season,As_ppb\n";
  const valid = "Bihar,S1,25.5,85.1,Pre-Monsoon,5\nBihar,S1,25.5,85.1,Post-Monsoon,15\n";
  const dup = "Bihar,S2,25.6,85.2,Pre-Monsoon,5\nBihar,S2,25.6,85.2,Pre-Monsoon,8\nBihar,S2,25.6,85.2,Post-Monsoon,20\n";
  const badCoord = "Bihar,S3,0,85.3,Pre-Monsoon,5\nBihar,S3,0,85.3,Post-Monsoon,20\n";
  const negAs = "Bihar,S4,25.7,85.4,Pre-Monsoon,-2\nBihar,S4,25.7,85.4,Post-Monsoon,20\n";

  const pairs = matchIndia(header + valid + dup + badCoord + negAs);
  assert.equal(pairs.length, 1);
  assert.equal(pairs[0].station, "S1");
  assert.equal(pairs[0].before, 5);
  assert.equal(pairs[0].after, 15);

  assert.throws(() => matchIndia(header + dup));
});

test("CGWB replay accepts decimal forms and rejects radix values and duplicate headers", () => {
  const header = "State,Station,Latitude,Longitude,Season,As_ppb\n";
  const rows = [
    "Bihar,S1,25.5,85.1,Pre-Monsoon,5",
    "Bihar,S1,25.5,85.1,Post-Monsoon,15",
    // Explicit signs and decimal exponents remain valid numeric CSV forms.
    "Bihar,S2,+2.55e1,+8.51e1,Pre-Monsoon,5e0",
    "Bihar,S2,+2.55e1,+8.51e1,Post-Monsoon,1.5e1",
    // Number() accepts these, but CGWB numeric fields are decimal values.
    "Bihar,HexLatitude,0x19,85.2,Pre-Monsoon,5",
    "Bihar,HexLatitude,0x19,85.2,Post-Monsoon,15",
    "Bihar,BinaryLongitude,25.6,0b1010101,Pre-Monsoon,5",
    "Bihar,BinaryLongitude,25.6,0b1010101,Post-Monsoon,15",
    "Bihar,OctalArsenic,25.7,85.3,Pre-Monsoon,0o5",
    "Bihar,OctalArsenic,25.7,85.3,Post-Monsoon,15",
  ].join("\n");

  assert.deepEqual(
    matchIndia(header + rows).map((pair) => pair.station),
    ["S1", "S2"],
  );

  const duplicateArsenicHeader =
    "State,Station,Latitude,Longitude,Season,As_ppb, As_ppb \n";
  assert.throws(
    () => matchIndia(duplicateArsenicHeader + rows),
    /Check the CGWB CSV format\./,
  );
});

test("restricted or unconfirmed access never qualifies for operational switching", () => {
  const base = {
    source_type: "drinking_well",
    operational_status: "functional",
    sharing_status: "confirmed",
    ownership: "community",
  };
  assert.equal(accessible(base), true);
  for (const change of [
    { ownership: "private_restricted" },
    { ownership: "unknown" },
    { operational_status: "broken" },
    { operational_status: "seasonal" },
    { operational_status: "unknown" },
    { sharing_status: "denied" },
    { sharing_status: "unknown" },
    { source_type: "monitoring_well" },
  ]) {
    assert.equal(accessible({ ...base, ...change }), false);
  }
});
