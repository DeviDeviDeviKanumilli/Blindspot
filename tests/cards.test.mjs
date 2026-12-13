import test from "node:test";
import assert from "node:assert/strict";
import {
  buildDemoCards,
  filterCards,
  formatArsenic,
  isCardEligible,
  rowsForExport,
  toFieldCard,
  visibleCardText,
  EMPTY_FILTERS,
} from "../src/cards/model.ts";

const settings = { threshold: 10, radius: 100, freshness_days: 365 };

test("field cards accept physical wells and reject pixel syntheses", () => {
  const well = {
    supportedModes: ["map"],
    category: "historical_lab",
    method: "lab",
  };
  const pixel = {
    supportedModes: ["map"],
    category: "global_pixel_synthesis",
    method: "pixel_synthesis",
  };
  assert.equal(isCardEligible(well), true);
  assert.equal(isCardEligible(pixel), false);
  assert.equal(
    isCardEligible({
      supportedModes: ["temporal_replay"],
      category: "regional_monitoring",
      method: "monitoring_aggregate",
    }),
    false,
  );
});

test("censored readings keep the detection limit and never become zero", () => {
  const missing = formatArsenic({
    measurement_id: "m",
    source_id: "s",
    analyte: "arsenic",
    value: 12,
    original_unit: "µg/L",
    normalized_ug_l: Number.NaN,
    collection_date: "",
    method: "lab",
    verification_status: "pending_review",
    dataset_id: "x",
    censored: true,
    qualifier: "<",
    detection_limit_ug_l: null,
  });
  assert.equal(missing.numericUgL, null);
  assert.match(missing.reading, /unavailable/i);
  assert.doesNotMatch(missing.reading, /\b0\b/);

  const known = formatArsenic({
    measurement_id: "m2",
    source_id: "s",
    analyte: "arsenic",
    value: 5,
    original_unit: "µg/L",
    normalized_ug_l: 5,
    collection_date: "2018-04-02",
    method: "lab",
    verification_status: "pending_review",
    dataset_id: "x",
    censored: true,
    qualifier: "<",
    detection_limit_ug_l: 5,
  });
  assert.equal(known.reading, "< 5 µg/L");
  assert.equal(known.numericUgL, null);
});

test("historical cards do not invent dates or call water safe", () => {
  const card = toFieldCard({
    source: {
      source_id: "BD-8127",
      external_id: "8127",
      country: "Bangladesh",
      latitude: 23.78,
      longitude: 90.62,
      location_precision: "reported GPS coordinates (historical survey)",
      source_type: "drinking_well",
      ownership: "unknown",
      sharing_status: "unknown",
      operational_status: "unknown",
      preferred_language: "bn",
      data_scope: "historical",
    },
    measurement: {
      measurement_id: "BD-8127",
      source_id: "BD-8127",
      analyte: "arsenic",
      value: 52,
      original_unit: "ppb",
      normalized_ug_l: 52,
      collection_date: "",
      method: "lab",
      verification_status: "pending_review",
      dataset_id: "hydroshare-arai-2021-dataset-2",
      data_scope: "historical",
    },
    id: "BD-8127",
    datasetId: "bd-araihazar",
    datasetName: "Araihazar, Bangladesh",
    mapDataset: "bd-araihazar",
    dataScope: "historical",
    evidenceLabel: "Historical laboratory survey",
    provenance: "Jameel 2021",
    license: "CC BY 4.0",
    settings,
    pageUrl: "https://aquifer.example/",
    now: Date.parse("2026-12-13T00:00:00Z"),
  });
  assert.equal(card.date, null);
  assert.equal(card.classification, "exceeds");
  assert.match(card.url, /#map\/bd-araihazar\/BD-8127$/);
  const text = visibleCardText(card);
  assert.match(text, /Historical/);
  assert.match(text, /not a household switching|No household switching/i);
  assert.doesNotMatch(text, /safe to drink/i);
  assert.doesNotMatch(text, /switch household/i);
  assert.equal(card.reading, "52 µg/L");
});

test("demonstration samples cannot share an export with historical records", () => {
  const demo = buildDemoCards(settings)[0];
  const historical = toFieldCard({
    id: "BD-1",
    datasetId: "bd-araihazar",
    datasetName: "Araihazar",
    mapDataset: "bd-araihazar",
    dataScope: "historical",
    evidenceLabel: "Historical laboratory survey",
    provenance: "survey",
    license: "CC BY 4.0",
    settings,
    pageUrl: "https://aquifer.example/",
  });
  assert.equal(demo.dataScope, "demo");
  assert.equal(demo.date, null);
  assert.throws(() => rowsForExport([demo, historical], 10, 365));
  const rows = rowsForExport([demo], 10, 365);
  assert.equal(rows[0].data_scope, "demo");
  assert.equal(rows[0].household_switching_recommendation, "none");
  assert.equal(rows[0].collection_date, "");
});

test("numeric filters skip censored records instead of treating them as zero", () => {
  const low = toFieldCard({
    id: "A",
    datasetId: "us-ca-gama",
    datasetName: "California",
    mapDataset: "us-ca-gama",
    dataScope: "historical",
    evidenceLabel: "Public-supply monitoring — not a household tap result",
    provenance: "GAMA",
    license: "open",
    settings,
    pageUrl: "https://aquifer.example/",
    measurement: {
      measurement_id: "A",
      source_id: "A",
      analyte: "arsenic",
      value: 2,
      original_unit: "µg/L",
      normalized_ug_l: 2,
      collection_date: "2019-01-01",
      method: "lab",
      verification_status: "pending_review",
      dataset_id: "ca",
      censored: true,
      qualifier: "<",
      detection_limit_ug_l: 2,
    },
  });
  assert.equal(low.classification, "at_or_below");
  const matched = filterCards([low], { ...EMPTY_FILTERS, min: 0, max: 1 });
  assert.equal(matched.length, 0);
});

test("date windows exclude missing dates and include both boundaries", () => {
  const cards = [
    "2023-01-01",
    "2023-10-31",
    "",
    null,
    "2024-01-01",
    "2023-02-30",
  ].map((date) => ({ date }));
  assert.deepEqual(
    filterCards(cards, {
      ...EMPTY_FILTERS,
      from: "2023-01-01",
      through: "2023-10-31",
    }),
    cards.slice(0, 2),
  );
});
test("operational cards isolate demo and historical records and preserve distinct plans", async () => {
  const { buildPlanCards, buildLocalCards } =
    await import("../src/cards/model.ts");
  const sources = ["DEMO-1", "BD-8127", "real", "sim"].map((source_id) => ({
    source_id,
    country: source_id === "sim" ? "Demo" : "US",
  }));
  const args = [sources, [], settings, "https://aquifer.example/"];
  const local = buildLocalCards(...args);
  assert.equal(local.length, 1);
  assert.equal(local[0].url, null);
  const plans = [...sources, sources[2]].map(({ source_id }, i) => ({
    candidate_source_id: source_id,
    demand_location_id: "d",
    plan_id: "p" + i,
    status: i === 2 ? "pending" : "suspended",
  }));
  const cards = buildPlanCards(plans, ...args);
  assert.deepEqual(
    cards.map((c) => c.key),
    ["p2", "p4"],
  );
  assert.match(cards[1].retest, /suspended/);
  assert.equal(
    filterCards(cards, { ...EMPTY_FILTERS, plan: "pending" }).length,
    1,
  );
});

test("card localization covers English, Bengali, and Hindi structural strings and status messages", async () => {
  const { getCardLocale } = await import("../src/cards/cardLocale.ts");
  const demoCard = buildDemoCards(settings)[0];
  for (const [input, expected] of [
    ["English", "en"],
    ["en", "en"],
    ["বাংলা", "bn"],
    ["bn", "bn"],
    ["हिन्दी", "hi"],
    ["hi", "hi"],
  ]) {
    const loc = getCardLocale(input);
    assert.equal(loc.lang, expected);
    assert.ok(loc.observations.length > 0);
    assert.ok(loc.classification.exceeds.length > 0);
    assert.ok(loc.classification.at_or_below.length > 0);
    assert.ok(loc.classification.indeterminate.length > 0);
    assert.ok(loc.scopeBadge.historical.length > 0);
    assert.ok(loc.scopeBadge.demo.length > 0);
    assert.ok(loc.sampleBanner.length > 0);
    assert.ok(loc.suspendedBanner.length > 0);
    assert.ok(loc.verificationText(demoCard).length > 0);
    assert.ok(loc.retestGuidance(demoCard).length > 0);
    assert.ok(loc.pageOf(1, 3).includes("1"));
  }
  // Ensure Bengali uses Bengali script and Hindi uses Devanagari script
  assert.match(getCardLocale("bn").observations, /[\u0980-\u09FF]/);
  assert.match(getCardLocale("bn").classification.exceeds, /[\u0980-\u09FF]/);
  assert.match(getCardLocale("hi").observations, /[\u0900-\u097F]/);
  assert.match(getCardLocale("hi").classification.exceeds, /[\u0900-\u097F]/);
});

test("route title mapping produces distinct titles across workspace destinations", async () => {
  const { titleForHash } = await import("../src/titleSync.ts");
  assert.match(titleForHash("#home"), /Aquifer/);
  assert.match(titleForHash("#map"), /Explore wells/);
  assert.match(titleForHash("#map/bd-araihazar/plan"), /Inspection planner/);
  assert.match(titleForHash("#cards/bd-araihazar"), /Field cards/);
  assert.match(titleForHash("#ingest"), /Import readings/);
  assert.match(titleForHash("#replay/queue"), /Verification queue/);
  assert.match(titleForHash("#replay/calibration"), /Kit accuracy/);
  assert.match(titleForHash("#replay/overview"), /Overview/);
});
