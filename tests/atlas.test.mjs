import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildCanonicalAtlasCatalog,
  buildDatasetObservations,
  buildLocalAtlasObservations,
  filterGemstatObservationsByCountry,
  isAtlasHash,
  makeCompositeAtlasId,
} from "../src/data/atlasCore.ts";
import { titleForHash } from "../src/titleSync.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8"));

function makeDescriptor(overrides) {
  return {
    id: "bd-araihazar",
    name: "Test Dataset",
    shortName: "Test",
    country: "Bangladesh",
    region: "Test",
    category: "historical_lab",
    categoryLabel: "Historical laboratory survey",
    provenanceUrl: "https://example.org",
    citation: "Test Citation",
    license: "CC BY 4.0",
    recordCount: 1,
    method: "lab",
    instrument: "Lab assay",
    availableAnalytes: ["Arsenic (µg/L)"],
    collectionDatePrecision: "Exact dates",
    geographicPrecision: "GPS",
    limitations: [],
    supportedModes: ["map"],
    ...overrides,
  };
}

test("Canonical atlas catalog excludes gems-* subsets and preserves all 18 French ADES partitions", () => {
  const gemstatMeta = readJson("src/data/gemstat_gw_meta.json");
  const hubeauMeta = readJson("src/data/hubeau_meta.json");

  const mapDatasets = [
    makeDescriptor({ id: "bd-araihazar", supportedModes: ["map", "spatial_optimization"] }),
    makeDescriptor({ id: "global-gemstat-gw", country: "16 Countries", category: "regional_monitoring" }),
    makeDescriptor({ id: "global-eawag-2020", country: "Global", category: "global_pixel_synthesis", method: "pixel_synthesis" }),
    ...hubeauMeta.map((r) =>
      makeDescriptor({
        id: r.id,
        country: "France",
        region: r.name,
        category: "regional_monitoring",
        recordCount: r.count,
      }),
    ),
    ...Object.entries(gemstatMeta.stations_by_country).map(([country, count]) =>
      makeDescriptor({
        id: `gems-${country.toLowerCase()}`,
        country,
        region: country,
        category: "regional_monitoring",
        recordCount: count,
      }),
    ),
  ];

  const adesMeta = new Map(hubeauMeta.map((r) => [r.id, r]));
  const catalog = buildCanonicalAtlasCatalog(mapDatasets, adesMeta);
  const ids = new Set(catalog.map((c) => c.id));

  assert.ok(ids.has("global-gemstat-gw"));
  assert.ok(ids.has("global-eawag-2020"));
  for (const id of ids) {
    assert.ok(!id.startsWith("gems-"), `gems-* subset ${id} must not be in canonical catalog`);
  }

  const adesEntries = catalog.filter((c) => c.isAdesPartition);
  assert.equal(adesEntries.length, 18);
  assert.equal(catalog.find((c) => c.id === "global-eawag-2020")?.evidenceType, "pixel_synthesis");
  assert.equal(catalog.find((c) => c.id === "global-gemstat-gw")?.isGemstatParent, true);
});

test("GEMStat parent archive filters by country without double-counting and rejects subset ingestion", () => {
  const rows = readJson("src/data/gemstat_gw.json");
  const meta = readJson("src/data/gemstat_gw_meta.json");

  const descriptor = makeDescriptor({
    id: "global-gemstat-gw",
    shortName: "UNEP GEMStat (16 Countries)",
    country: "16 Countries",
    category: "regional_monitoring",
    citation: meta.citation,
    provenanceUrl: meta.doi,
    license: meta.license,
    recordCount: meta.retained_groundwater_stations,
    supportedModes: ["map", "regional_summary", "temporal_replay"],
  });

  const sources = [];
  const measurements = [];
  const metaById = new Map();
  for (const [sid, lat, lon, valOrDl, isCens, country, latestDate, datesN, , param, qualifier, origUnit, origVal] of rows) {
    const source_id = `GEMS-${sid}`;
    const censored = isCens === 1;
    sources.push({
      source_id,
      external_id: sid,
      namespace: "unep-gemstat-v3",
      country,
      latitude: +lat,
      longitude: +lon,
      location_precision: "station",
      source_type: "monitoring_well",
      ownership: "unknown",
      sharing_status: "unknown",
      operational_status: "unknown",
      preferred_language: "en",
      provenance: meta.citation,
      data_scope: "historical",
    });
    measurements.push({
      measurement_id: `${source_id}-${latestDate}`,
      source_id,
      analyte: "arsenic",
      value: origVal ?? valOrDl ?? Number.NaN,
      original_unit: origUnit || "mg/l",
      normalized_ug_l: censored ? Number.NaN : (valOrDl ?? Number.NaN),
      collection_date: latestDate,
      method: "lab",
      verification_status: "pending_review",
      dataset_id: "unep-gemstat-gfqa-v3-gw",
      provenance: meta.citation,
      data_scope: "historical",
      qualifier: qualifier || (censored ? "<" : "="),
      censored,
      detection_limit_ug_l: censored ? valOrDl : null,
    });
    metaById.set(source_id, {
      place: country,
      censored,
      wellType: `Groundwater station (${param})`,
      collectionDate: latestDate,
      sampleDatesCount: datesN,
    });
  }

  const subsetIds = new Set(
    Object.keys(meta.stations_by_country).map((c) => `gems-${c.toLowerCase()}`),
  );
  const obs = buildDatasetObservations(
    { descriptor, batch: { sources, measurements }, metaById, loadMs: 0 },
    10,
    subsetIds,
  );
  assert.equal(obs.length, 3216);
  assert.equal(new Set(obs.map((o) => o.atlasId)).size, 3216);

  const italyOnly = filterGemstatObservationsByCountry(obs, new Set(["Italy"]));
  assert.equal(italyOnly.length, meta.stations_by_country.Italy);
  assert.equal(italyOnly[0].canonicalDatasetId, "global-gemstat-gw");
  assert.equal(italyOnly[0].surveyDatasetId, "gems-italy");
  assert.ok(italyOnly[0].originalReadingDisplay?.includes("mg/l"));

  // Attempting to project a gems-* subset directly must fail.
  assert.throws(
    () =>
      buildDatasetObservations(
        {
          descriptor: makeDescriptor({ id: "gems-italy", category: "regional_monitoring" }),
          batch: { sources: [], measurements: [] },
          metaById: new Map(),
          loadMs: 0,
        },
        10,
      ),
    /canonical parent/i,
  );
});

test("French ADES fr-* regional partitions have zero duplicate stations across all 18 regions", () => {
  const hubeau = readJson("src/data/hubeau.json");
  const regions = readJson("src/data/hubeau_meta.json");
  assert.equal(regions.length, 18);

  const seenSource = new Set();
  const seenAtlas = new Set();
  let total = 0;

  for (const reg of regions) {
    const rows = hubeau[reg.id];
    const descriptor = makeDescriptor({
      id: reg.id,
      shortName: `${reg.name} · ADES`,
      country: "France",
      region: reg.name,
      category: "regional_monitoring",
      recordCount: reg.count,
    });
    const sources = [];
    const measurements = [];
    const metaById = new Map();
    for (const [sid, lat, lon, value, remark, place, date] of rows) {
      const source_id = `ADES-${sid}`;
      const censored = remark !== 1;
      sources.push({
        source_id,
        external_id: sid,
        namespace: "ades-2024",
        country: "France",
        latitude: lat,
        longitude: lon,
        location_precision: "BSS station",
        source_type: "monitoring_well",
        ownership: "unknown",
        sharing_status: "unknown",
        operational_status: "unknown",
        preferred_language: "fr",
        provenance: descriptor.citation,
        data_scope: "historical",
      });
      measurements.push({
        measurement_id: `${source_id}-${date}`,
        source_id,
        analyte: "arsenic",
        value,
        original_unit: "µg/L",
        normalized_ug_l: censored ? Number.NaN : value,
        collection_date: date,
        method: "lab",
        verification_status: "pending_review",
        dataset_id: reg.id,
        provenance: descriptor.citation,
        data_scope: "historical",
        qualifier: censored ? "<" : "=",
        censored,
        detection_limit_ug_l: censored ? value : null,
      });
      metaById.set(source_id, { place, censored, collectionDate: date });
    }

    const obs = buildDatasetObservations(
      { descriptor, batch: { sources, measurements }, metaById, loadMs: 0 },
      10,
    );
    for (const o of obs) {
      total++;
      assert.equal(o.canonicalDatasetId, reg.id);
      assert.ok(!seenSource.has(o.sourceId), `duplicate ADES station ${o.sourceId}`);
      assert.ok(!seenAtlas.has(o.atlasId), `duplicate atlasId ${o.atlasId}`);
      seenSource.add(o.sourceId);
      seenAtlas.add(o.atlasId);
    }
  }
  assert.equal(total, 9733);
});

test("Mandari censored <30 ug/L readings stay indeterminate at 10 ug/L and determinate at 50 ug/L", () => {
  const rows = readJson("src/data/bgs_mandari.json");
  const descriptor = makeDescriptor({
    id: "bd-bgs-mandari",
    shortName: "Mandari Village, Bangladesh",
    category: "historical_lab",
    supportedModes: ["map", "spatial_optimization"],
  });
  const sources = [];
  const measurements = [];
  const metaById = new Map();
  for (const [sid, lat, lon, valOrDl, isCens, , , wtype, dateIso, qualifier] of rows) {
    const source_id = `MND-${sid}`;
    const censored = isCens === 1;
    sources.push({
      source_id,
      external_id: sid,
      namespace: "bgs-mandari-1999",
      country: "Bangladesh",
      latitude: +lat,
      longitude: +lon,
      location_precision: "GPS",
      source_type: "drinking_well",
      ownership: "unknown",
      sharing_status: "unknown",
      operational_status: "unknown",
      preferred_language: "bn",
      provenance: descriptor.citation,
      data_scope: "historical",
    });
    measurements.push({
      measurement_id: `${source_id}-lab`,
      source_id,
      analyte: "arsenic",
      value: valOrDl ?? Number.NaN,
      original_unit: "ug/L",
      normalized_ug_l: censored ? Number.NaN : (valOrDl ?? Number.NaN),
      collection_date: dateIso,
      method: "lab",
      verification_status: "pending_review",
      dataset_id: "bgs-dphe-mandari-2001",
      provenance: descriptor.citation,
      data_scope: "historical",
      qualifier: qualifier || (censored ? "<" : "="),
      censored,
      detection_limit_ug_l: censored ? valOrDl : null,
    });
    metaById.set(source_id, { place: "Mandari", censored, wellType: wtype, collectionDate: dateIso });
  }

  const loaded = { descriptor, batch: { sources, measurements }, metaById, loadMs: 0 };
  const obs10 = buildDatasetObservations(loaded, 10);
  const obs50 = buildDatasetObservations(loaded, 50);

  const indet10 = obs10.filter((o) => o.classification === "indeterminate");
  const indet50 = obs50.filter((o) => o.classification === "indeterminate");

  assert.equal(indet10.length, 25);
  assert.equal(indet50.length, 0);
  assert.ok(indet10.every((o) => o.censored && o.detectionLimitUgL === 30 && Number.isNaN(o.normalizedUgL)));
  assert.ok(indet10.every((o) => o.displayValue.includes("< 30")));
  assert.ok(obs10.every((o) => o.supportsPlanner === true));
});

test("Eawag 1 km² pixels and paired calibration records preserve scientific flags", () => {
  const pixelDesc = makeDescriptor({
    id: "global-eawag-2020",
    country: "Global",
    category: "global_pixel_synthesis",
    method: "pixel_synthesis",
    supportedModes: ["map", "regional_summary"],
  });
  const pixelObs = buildDatasetObservations(
    {
      descriptor: pixelDesc,
      batch: {
        sources: [
          {
            source_id: "EAWAG-PX00001",
            country: "Global",
            latitude: 23.5,
            longitude: 90.5,
            location_precision: "1 km² grid-cell centroid",
            source_type: "monitoring_well",
            ownership: "unknown",
            sharing_status: "unknown",
            operational_status: "unknown",
            preferred_language: "en",
            provenance: "Podgorski & Berg 2020",
            data_scope: "historical",
          },
        ],
        measurements: [
          {
            measurement_id: "EAWAG-PX00001",
            source_id: "EAWAG-PX00001",
            analyte: "arsenic",
            value: 42,
            original_unit: "ppb (1 km² pixel mean)",
            normalized_ug_l: 42,
            collection_date: "",
            method: "institutional",
            verification_status: "pending_review",
            dataset_id: "eawag-global-arsenic-2020",
            provenance: "Podgorski & Berg 2020",
            data_scope: "historical",
          },
        ],
      },
      metaById: new Map([["EAWAG-PX00001", { place: "South Asia" }]]),
      loadMs: 0,
    },
    10,
  );
  assert.equal(pixelObs.length, 1);
  assert.equal(pixelObs[0].evidenceType, "pixel_synthesis");
  assert.equal(pixelObs[0].isAggregatePixel, true);
  assert.equal(pixelObs[0].supportsPlanner, false);

  // Paired calibration: 1 record per geolocated pair, never double-counted as separate kit & lab wells.
  const pairedMeta = readJson("src/data/hs_paired_validation.json");
  const pairedRows = readJson("src/data/hs_paired_points.json");
  assert.equal(pairedRows.length, pairedMeta.geolocated_pairs);
  const pairedDesc = makeDescriptor({
    id: "bd-hs-paired",
    category: "paired_calibration",
    method: "paired_kit_and_lab",
    supportedModes: ["map", "kit_calibration"],
  });
  const pairedObs = buildDatasetObservations(
    {
      descriptor: pairedDesc,
      batch: {
        sources: pairedRows.map(([idx, sample, lat, lon]) => ({
          source_id: `BD-PAIR-R${idx}`,
          external_id: sample,
          country: "Bangladesh",
          latitude: lat,
          longitude: lon,
          location_precision: "GPS",
          source_type: "drinking_well",
          ownership: "unknown",
          sharing_status: "unknown",
          operational_status: "unknown",
          preferred_language: "bn",
          provenance: "HydroShare",
          data_scope: "historical",
        })),
        measurements: pairedRows.map(([idx, , , , , lab]) => ({
          measurement_id: `BD-PAIR-R${idx}-lab`,
          source_id: `BD-PAIR-R${idx}`,
          analyte: "arsenic",
          value: lab,
          original_unit: "ppb",
          normalized_ug_l: lab,
          collection_date: "",
          method: "lab",
          verification_status: "pending_review",
          dataset_id: "hydroshare-arai-2021-dataset-1",
          provenance: "HydroShare",
          data_scope: "historical",
        })),
      },
      metaById: new Map(
        pairedRows.map(([idx, sample, , , kit]) => [
          `BD-PAIR-R${idx}`,
          { place: "Araihazar", sampleName: sample, secondary: `Paired field-kit category ${kit}` },
        ]),
      ),
      loadMs: 0,
    },
    10,
  );
  assert.equal(pairedObs.length, pairedRows.length);
  assert.ok(pairedObs.every((o) => o.isPairedCalibration && !o.supportsPlanner));
});

test("Composite atlas identity prevents cross-survey ID collisions and local adapter excludes demo/historical", () => {
  assert.notEqual(
    makeCompositeAtlasId("mx-comarca-lagunera", "STATION-1"),
    makeCompositeAtlasId("global-gemstat-gw", "STATION-1"),
  );

  const localObs = buildLocalAtlasObservations(
    {
      sources: [
        {
          source_id: "DEMO-1",
          country: "Demo",
          latitude: 23.8,
          longitude: 90.6,
          location_precision: "fictional demo",
          source_type: "drinking_well",
          ownership: "community",
          sharing_status: "confirmed",
          operational_status: "functional",
          preferred_language: "en",
          provenance: "demo",
          data_scope: "demo",
        },
        {
          source_id: "BD-42",
          country: "Bangladesh",
          latitude: 23.8,
          longitude: 90.6,
          location_precision: "GPS",
          source_type: "drinking_well",
          ownership: "unknown",
          sharing_status: "unknown",
          operational_status: "unknown",
          preferred_language: "bn",
          provenance: "hist",
          data_scope: "historical",
        },
        {
          source_id: "LOCAL-WELL-7",
          country: "India",
          latitude: 22.9,
          longitude: 88.5,
          location_precision: "GPS",
          source_type: "drinking_well",
          ownership: "community",
          sharing_status: "unknown",
          operational_status: "functional",
          preferred_language: "bn",
          provenance: "Field import",
          data_scope: "operational",
        },
      ],
      measurements: [
        {
          measurement_id: "m-demo",
          source_id: "DEMO-1",
          analyte: "arsenic",
          value: 80,
          original_unit: "ug/L",
          normalized_ug_l: 80,
          collection_date: "2026-10-01",
          method: "lab",
          verification_status: "verified",
          dataset_id: "demo",
          provenance: "demo",
          data_scope: "demo",
        },
        {
          measurement_id: "m-hist",
          source_id: "BD-42",
          analyte: "arsenic",
          value: 45,
          original_unit: "ug/L",
          normalized_ug_l: 45,
          collection_date: "",
          method: "lab",
          verification_status: "pending_review",
          dataset_id: "hist",
          provenance: "hist",
          data_scope: "historical",
        },
        {
          measurement_id: "m-local",
          source_id: "LOCAL-WELL-7",
          analyte: "arsenic",
          value: 35,
          original_unit: "ug/L",
          normalized_ug_l: 35,
          collection_date: "2026-11-15",
          method: "lab",
          verification_status: "pending_review",
          dataset_id: "local-import",
          provenance: "Field import",
          data_scope: "operational",
        },
      ],
    },
    10,
  );
  assert.equal(localObs.length, 1);
  assert.equal(localObs[0].atlasId, "local::LOCAL-WELL-7");
  assert.equal(localObs[0].evidenceType, "local");
  assert.equal(localObs[0].classification, "exceeds");
});

test("Atlas route detection and document title stay isolated from individual survey routes", () => {
  assert.equal(isAtlasHash("#map/atlas"), true);
  assert.equal(isAtlasHash("#map/atlas/focus"), true);
  assert.equal(isAtlasHash("#map"), false);
  assert.equal(isAtlasHash("#map/bd-araihazar"), false);
  assert.equal(isAtlasHash("#map/bd-araihazar/plan"), false);
  assert.match(titleForHash("#map/atlas"), /Global Atlas/);
});
