import test from "node:test";
import assert from "node:assert/strict";
import { validateBatch } from "../src/engine/validation.ts";
import { parseIngestFileContent } from "../src/engine/ingestParser.ts";
import {
  evaluateOfflineCacheEntries,
  getCurrentPrecacheCacheName,
  getCurrentPrecacheUrls,
  REQUIRED_LAZY_DATASET_PREFIXES,
  REQUIRED_LOCAL_ASSETS,
} from "../src/engine/offlineCache.ts";
import { parseOcrDraft } from "../src/ai/ocrExtractor.ts";
import { formatSafeCsv, sanitizeCsvCell } from "../src/components/export.ts";

const NOW = Date.parse("2026-12-12T12:00:00Z");

const validRow = {
  source_id: "001",
  latitude: "23.78",
  longitude: "90.62",
  arsenic: "0.02",
  unit: "mg/L",
  collection_date: "2026-10-01",
};

test("validation rejects invalid coordinates, missing/ambiguous units, negative/censored/overflow values, invalid/future dates, and reserved prefixes", () => {
  const invalidDeltas = [
    { latitude: "91" },
    { latitude: "-91" },
    { latitude: "" },
    { longitude: "181" },
    { longitude: "NaN" },
    { arsenic: "-1" },
    { arsenic: "Infinity" },
    { arsenic: "<1" },
    { arsenic: "BDL" },
    { arsenic: "ND" },
    { arsenic: "1e12" },
    { unit: "" },
    { unit: "ppm" },
    { source_id: "" },
    { source_id: "DEMO-H1" },
    { source_id: "BD-1234" },
    { source_id: "PK-R00001" },
    { source_id: "CA-001" },
    { source_id: "USGS-001" },
    { source_id: "MND-001" },
    { source_id: "BGS-001" },
    { source_id: "EAWAG-001" },
    { collection_date: "" },
    { collection_date: "2024-02-30" },
    { collection_date: "2026-12-25" }, // future relative to NOW
  ];

  for (const delta of invalidDeltas) {
    assert.throws(
      () => validateBatch([{ ...validRow, ...delta }], { now: NOW }),
      `Expected rejection for ${JSON.stringify(delta)}`,
    );
  }

  assert.throws(() => validateBatch([], { now: NOW }));
  assert.throws(() => validateBatch([validRow, validRow], { now: NOW }));
  assert.throws(() =>
    validateBatch([validRow], { now: NOW, source_type: "invalid_type" }),
  );
  // P1 #6: requireNamespace rejects empty/symbol-only namespaces
  assert.throws(() =>
    validateBatch([validRow], { now: NOW, requireNamespace: true, namespace: "" }),
  );
  assert.throws(() =>
    validateBatch([validRow], { now: NOW, requireNamespace: true, namespace: "   ---  " }),
  );
});

test("P1 #6: independent same-day replicate rows with distinct sample_event_id are accepted in one batch", () => {
  const batch = validateBatch(
    [
      { ...validRow, sample_event_id: "REP-1" },
      { ...validRow, sample_event_id: "REP-2" },
    ],
    { namespace: "field-team-a", requireNamespace: true, now: NOW },
  );
  assert.equal(batch.sources.length, 1);
  assert.equal(batch.measurements.length, 2);
  assert.equal(batch.measurements[0].sample_event_id, "REP-1");
  assert.equal(batch.measurements[1].sample_event_id, "REP-2");
  assert.notEqual(
    batch.measurements[0].measurement_id,
    batch.measurements[1].measurement_id,
  );
});

test("CSV and GeoJSON ingest parsers carry sample_event_id end-to-end into validated measurements", () => {
  const csvParsed = parseIngestFileContent(
    "replicates.csv",
    "source_id,latitude,longitude,arsenic,unit,collection_date,sample_event_id\nTW-1,23.78,90.62,14,ug/L,2026-10-10,BOTTLE-A\nTW-1,23.78,90.62,14,ug/L,2026-10-10,BOTTLE-B\n",
  );
  assert.equal(csvParsed.rows.length, 2);
  assert.equal(csvParsed.rows[0].sample_event_id, "BOTTLE-A");
  assert.equal(csvParsed.rows[1].sample_event_id, "BOTTLE-B");
  const csvBatch = validateBatch(csvParsed.rows, {
    namespace: "team-a",
    requireNamespace: true,
    now: NOW,
  });
  assert.equal(csvBatch.sources.length, 1);
  assert.equal(csvBatch.measurements.length, 2);
  assert.equal(csvBatch.measurements[0].sample_event_id, "BOTTLE-A");
  assert.equal(csvBatch.measurements[1].sample_event_id, "BOTTLE-B");

  const geojson = JSON.stringify({
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: { type: "Point", coordinates: [90.62, 23.78] },
        properties: {
          well_id: "TW-9",
          arsenic: 22,
          unit: "ug/L",
          collection_date: "2026-10-12",
          replicate_id: "REP-X",
        },
      },
    ],
  });
  const geoParsed = parseIngestFileContent("points.geojson", geojson);
  assert.equal(geoParsed.rows[0].sample_event_id, "REP-X");
  const geoBatch = validateBatch(geoParsed.rows, {
    namespace: "team-a",
    requireNamespace: true,
    now: NOW,
  });
  assert.equal(geoBatch.measurements[0].sample_event_id, "REP-X");
});

test("recognized spaced unit headers still infer their declared unit", () => {
  const parsed = parseIngestFileContent(
    "spaced-unit.csv",
    "source_id,latitude,longitude,arsenic (mg / l),collection_date\nTW-1,23.78,90.62,0.02,2026-10-01\n",
  );
  assert.equal(parsed.rows[0].unit, "mg/L");
  const batch = validateBatch(parsed.rows, { now: NOW });
  assert.equal(batch.measurements[0].original_unit, "mg/L");
  assert.equal(batch.measurements[0].normalized_ug_l, 20);
});

test("GeoJSON preserves sample event IDs that appear after the first feature", () => {
  const properties = {
    well_id: "TW-9",
    arsenic: 22,
    unit: "ug/L",
    collection_date: "2026-10-12",
  };
  const features = [
    properties,
    { ...properties, sample_event_id: "BOTTLE-A" },
    { ...properties, sample_event_id: "BOTTLE-B" },
  ].map((properties) => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: [90.62, 23.78] },
    properties,
  }));
  const { rows } = parseIngestFileContent(
    "replicates.geojson",
    JSON.stringify({ type: "FeatureCollection", features }),
  );
  assert.deepEqual(rows.map((row) => row.sample_event_id), ["", "BOTTLE-A", "BOTTLE-B"]);
  const batch = validateBatch(rows, { namespace: "team-a", now: NOW });
  assert.equal(new Set(batch.measurements.map((row) => row.measurement_id)).size, 3);
});

test("CSV ingest rejects duplicate or competing headers for the same field", () => {
  for (const headers of [
    "source_id,well_id,arsenic",
    "source_id,arsenic,arsenic",
    "source_id,arsenic,as (ppb)",
  ]) {
    assert.throws(
      () => parseIngestFileContent("ambiguous.csv", `${headers}\nTW-1,12,99\n`),
      /Ambiguous column mapping/,
    );
  }
});

test("GeoJSON reports invalid null documents and features as format errors", () => {
  assert.throws(
    () => parseIngestFileContent("null.geojson", "null"),
    /Use a GeoJSON FeatureCollection/,
  );
  assert.throws(
    () => parseIngestFileContent(
      "null-feature.geojson",
      '{"type":"FeatureCollection","features":[null]}',
    ),
    /Use Point geometry/,
  );
});

test("Offline cache audit verifies shell, OCR/fonts, datasets, history, and PDF assets", () => {
  const shell = ["https://app.test/assets/index-abc123.js", "https://app.test/assets/index-def456.css"];
  const allCached = [
    ...REQUIRED_LOCAL_ASSETS.map((p) => `https://app.test${p}`),
    ...shell,
    ...REQUIRED_LAZY_DATASET_PREFIXES.map((p) => {
      const ext = p.startsWith("india-") ? "json" : "js";
      return `https://app.test/assets/${p}-XYZ99.${ext}?__WB_REVISION__=1`;
    }),
    "https://app.test/assets/pdf-ABC123.js",
    "https://app.test/assets/pdf.worker.min-DEF456.js",
    "https://app.test/assets/pdf.worker.min-GHI789.mjs",
  ];

  const full = evaluateOfflineCacheEntries(allCached, shell);
  assert.equal(full.status, "cached");
  assert.equal(full.missingShell.length, 0);
  assert.equal(full.missingLocal.length, 0);
  assert.equal(full.missingDatasets.length, 0);

  // Removing a single lazy dataset chunk downgrades to "partial"
  const missingPk = allCached.filter((u) => !u.includes("pk_2724"));
  const partial = evaluateOfflineCacheEntries(missingPk, shell);
  assert.equal(partial.status, "partial");
  assert.deepEqual(partial.missingDatasets, ["pk_2724"]);

  // Removing current-release shell JS downgrades to "not_cached"
  const missingShell = allCached.filter((u) => !u.includes("index-abc123"));
  const notCached = evaluateOfflineCacheEntries(missingShell, shell);
  assert.equal(notCached.status, "not_cached");
});

test("Offline cache audit ignores assets found only in stale service-worker caches", async () => {
  const scope = "https://app.test/";
  const currentName = getCurrentPrecacheCacheName(scope);
  const shell = ["https://app.test/assets/index-current.js"];
  const currentUrls = [
    "https://app.test/index.html",
    ...shell,
    ...REQUIRED_LOCAL_ASSETS.filter((p) => p !== "/index.html").map(
      (p) => `https://app.test${p}`,
    ),
    "https://app.test/assets/pdf-current.js",
    "https://app.test/assets/pdf.worker.min-current.js",
    "https://app.test/assets/pdf.worker.min-current.mjs",
  ];
  const cachesByName = new Map([
    [
      "workbox-precache-v2-https://app.test/old-scope/",
      [...currentUrls, ...REQUIRED_LAZY_DATASET_PREFIXES.map((p) => `https://app.test/assets/${p}-OLD.js`)],
    ],
    [currentName, currentUrls],
  ]);
  const storage = {
    keys: async () => [...cachesByName.keys()],
    open: async (name) => ({
      keys: async () => (cachesByName.get(name) ?? []).map((url) => ({ url })),
    }),
  };

  const activeUrls = await getCurrentPrecacheUrls(storage, scope);
  const audit = evaluateOfflineCacheEntries(activeUrls, shell);
  assert.equal(audit.status, "partial");
  assert.deepEqual(audit.missingDatasets, [...REQUIRED_LAZY_DATASET_PREFIXES]);
  assert.deepEqual(activeUrls, currentUrls);
});

test("Offline cache audit requires each new dataset chunk and all India history files", () => {
  const shell = ["https://app.test/assets/index-current.js"];
  const allCached = [
    "https://app.test/index.html",
    ...shell,
    ...REQUIRED_LOCAL_ASSETS.filter((p) => p !== "/index.html").map(
      (p) => `https://app.test${p}`,
    ),
    ...REQUIRED_LAZY_DATASET_PREFIXES.map((p) =>
      `https://app.test/assets/${p}-CURRENT.${p.startsWith("india-") ? "json" : "js"}`,
    ),
    "https://app.test/assets/pdf-current.js",
    "https://app.test/assets/pdf.worker.min-current.js",
    "https://app.test/assets/pdf.worker.min-current.mjs",
  ];

  for (const prefix of [
    "bd_araihazar_kit",
    "bgs_bwdb",
    "bgs_special",
    "hs_paired_points",
    "india-pre-01",
    "india-post-03",
  ]) {
    const missing = allCached.filter((url) => !url.includes(`/${prefix}-CURRENT.`));
    const audit = evaluateOfflineCacheEntries(missing, shell);
    assert.equal(audit.status, "partial", prefix);
    assert.deepEqual(audit.missingDatasets, [prefix]);
  }
});

test("Offline cache audit requires the PDF.js worker module for offline PDF OCR", () => {
  const shell = ["https://app.test/assets/index-current.js"];
  const allCached = [
    "https://app.test/index.html",
    ...shell,
    ...REQUIRED_LOCAL_ASSETS.filter((p) => p !== "/index.html").map(
      (p) => `https://app.test${p}`,
    ),
    ...REQUIRED_LAZY_DATASET_PREFIXES.map((p) =>
      `https://app.test/assets/${p}-CURRENT.${p.startsWith("india-") ? "json" : "js"}`,
    ),
    "https://app.test/assets/pdf-current.js",
    "https://app.test/assets/pdf.worker.min-current.js",
  ];

  const audit = evaluateOfflineCacheEntries(allCached, shell);
  assert.equal(audit.status, "partial");
  assert.deepEqual(audit.missingLocal, ["pdf.worker.min.mjs"]);
});

test("unit conversions, scientific notation, namespacing, and pending_review invariant", () => {
  const batchA = validateBatch(
    [
      { ...validRow, arsenic: "1.5e-2", unit: "mg/L" },
      { ...validRow, source_id: "002", arsenic: "12.5", unit: "ppb" },
    ],
    {
      namespace: "Survey Alpha",
      country: "Bangladesh",
      source_type: "monitoring_well",
      location_precision: "gps_field",
      now: NOW,
    },
  );
  const batchB = validateBatch([validRow], {
    namespace: "Survey Beta",
    country: "India",
    now: NOW,
  });

  // Distinct namespaces prevent collisions on external_id "001"
  assert.equal(batchA.sources[0].source_id, "survey-alpha:001");
  assert.equal(batchA.sources[0].external_id, "001");
  assert.equal(batchB.sources[0].source_id, "survey-beta:001");
  assert.notEqual(batchA.sources[0].source_id, batchB.sources[0].source_id);

  // Unit conversions & metadata preservation
  assert.equal(batchA.measurements[0].normalized_ug_l, 15);
  assert.equal(batchA.measurements[0].original_unit, "mg/L");
  assert.equal(batchA.measurements[1].normalized_ug_l, 12.5);
  assert.equal(batchA.measurements[1].original_unit, "ppb");
  assert.equal(batchA.sources[0].source_type, "monitoring_well");
  assert.equal(batchA.sources[0].country, "Bangladesh");
  // Never automatically verified
  for (const m of [...batchA.measurements, ...batchB.measurements]) {
    assert.equal(m.verification_status, "pending_review");
  }

  // Deterministic measurement_id on identical re-validation
  const batchA2 = validateBatch(
    [
      { ...validRow, arsenic: "1.5e-2", unit: "mg/L" },
      { ...validRow, source_id: "002", arsenic: "12.5", unit: "ppb" },
    ],
    {
      namespace: "Survey Alpha",
      country: "Bangladesh",
      source_type: "monitoring_well",
      location_precision: "gps_field",
      now: NOW,
    },
  );
  assert.equal(
    batchA.measurements[0].measurement_id,
    batchA2.measurements[0].measurement_id,
  );
});

test("OCR draft parser flags decimal commas, ambiguous units, and missing fields without bypassing review", () => {
  const clean = parseOcrDraft(
    "Well ID: TW-42\nLatitude: 23.7812\nLongitude: 90.6215\nArsenic: 14.5 ug/L\nDate: 2026-10-12",
  );
  assert.equal(clean.source_id, "TW-42");
  assert.equal(clean.arsenic, "14.5");
  assert.equal(clean.unit, "µg/L");
  assert.equal(clean.collection_date, "2026-10-12");
  assert.equal(clean.warnings.length, 0);

  const tricky = parseOcrDraft(
    "Well ID: TW-99\nArsenic: 12,5 mg/L (limit 10 ug/L)\nDate: 2026-10-12",
  );
  assert.equal(tricky.arsenic, "12.5");
  assert.equal(tricky.unit, ""); // ambiguous units must NOT be guessed
  assert.ok(tricky.warnings.some((w) => /comma/i.test(w)));
  assert.ok(tricky.warnings.some((w) => /Multiple units/i.test(w)));

  // Even when a clean OCR draft is passed into validateBatch, it remains pending_review
  const batch = validateBatch(
    [
      {
        source_id: clean.source_id,
        latitude: clean.latitude,
        longitude: clean.longitude,
        arsenic: clean.arsenic,
        unit: clean.unit,
        collection_date: clean.collection_date,
      },
    ],
    { now: NOW },
  );
  assert.equal(batch.measurements[0].verification_status, "pending_review");
});

test("CSV export preserves provenance and neutralizes spreadsheet formula injection", () => {
  const dangerous = [
    "=CMD|' /C calc'!A0",
    "+1+1",
    "-2+3",
    "@SUM(A1:A10)",
    "\t=1+1",
    " =HYPERLINK(\"http://evil\")",
  ];
  for (const val of dangerous) {
    const safe = sanitizeCsvCell(val);
    assert.ok(
      typeof safe === "string" && safe.startsWith("'"),
      `Expected leading apostrophe for ${JSON.stringify(val)}, got ${JSON.stringify(safe)}`,
    );
  }

  const csvText = formatSafeCsv([
    {
      well_id: "=SUM(A1)",
      village: "Araihazar",
      data_scope: "historical",
      provenance: "Jameel (2021) CC BY 4.0",
    },
  ]);
  assert.ok(csvText.includes("'=SUM(A1)"));
  assert.ok(!csvText.includes("''=SUM(A1)"));
  assert.ok(csvText.includes("historical"));
  assert.ok(csvText.includes("Jameel (2021) CC BY 4.0"));
});
