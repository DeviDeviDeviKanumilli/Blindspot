import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { optimize } from "../src/engine/greedyCoverage.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8"));

test("Pakistan EarthChem 2724 (20,575 records) has collision-free positional IDs, exact benchmarks, and fast runtime", () => {
  const rows = readJson("src/data/pk_2724.json");
  const meta = readJson("src/data/pk_2724_meta.json");

  assert.equal(rows.length, 20575);
  assert.equal(meta.retained_records, 20575);
  assert.equal(meta.excluded_invalid_coords, 3);
  assert.equal(meta.positional_mismatches, 0);
  assert.equal(meta.license, "CC-BY-SA-4.0");
  assert.equal(meta.method, "field_kit");
  assert.equal(meta.threshold_counts_ug_l.recorded_zero, 14314);
  assert.equal(meta.threshold_counts_ug_l.above_10, 4405);
  assert.equal(meta.threshold_counts_ug_l.above_50, 2023);

  const sources = rows.map(([idx, sampleName, lat, lon]) => ({
    source_id: `PK-R${String(idx).padStart(5, "0")}`,
    external_id: sampleName,
    country: "Pakistan",
    latitude: lat,
    longitude: lon,
    location_precision: "gps",
    source_type: "drinking_well",
    ownership: "unknown",
    sharing_status: "unknown",
    operational_status: "unknown",
    preferred_language: "ur",
  }));
  assert.equal(new Set(sources.map((s) => s.source_id)).size, 20575);

  const measurements = rows.map(([idx, , , , asVal]) => ({
    measurement_id: `PK-R${String(idx).padStart(5, "0")}-kit`,
    source_id: `PK-R${String(idx).padStart(5, "0")}`,
    analyte: "arsenic",
    value: asVal,
    original_unit: "ug/L",
    normalized_ug_l: asVal,
    collection_date: "",
    method: "field_kit",
    verification_status: "pending_review",
    dataset_id: "earthchem-2724-pakistan-punjab",
  }));

  const expected = [
    // [radius, budget, demandThreshold, greedy, density, random_1dp]
    [100, 20, 10, 1195, 519, 98.2],
    [100, 20, 50, 722, 208, 31.3],
    [200, 20, 10, 1956, 195, 212.4],
    [50, 20, 10, 527, 260, 33.4],
  ];

  const t0 = performance.now();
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
      `Pakistan mismatch at r=${radius}, k=${budget}, demand>${demandThreshold}`,
    );
    assert.equal(new Set(res.source_ids).size, res.source_ids.length);
  }
  const avgMs = (performance.now() - t0) / expected.length;
  assert.ok(avgMs < 1500, `Expected <1500ms average Pakistan optimization, got ${avgMs.toFixed(1)}ms`);
});

test("HydroShare Dataset 1 paired validation has exact confusion matrices, Wilson CIs, and non-transferability warning", () => {
  const paired = readJson("src/data/hs_paired_validation.json");

  assert.equal(paired.valid_pairs, 943);
  assert.equal(paired.license, "CC BY 4.0");
  assert.match(paired.transferability_warning, /Pakistan/i);

  const t10 = paired.thresholds["10"];
  assert.deepEqual([t10.tp, t10.fn, t10.fp, t10.tn], [716, 21, 22, 184]);
  assert.equal(t10.sensitivity, 0.9715);
  assert.equal(t10.specificity, 0.8932);

  const t50 = paired.thresholds["50"];
  assert.deepEqual([t50.tp, t50.fn, t50.fp, t50.tn], [421, 29, 74, 419]);
  assert.equal(t50.sensitivity, 0.9356);
  assert.equal(t50.specificity, 0.8499);

  const cat0 = paired.by_kit_category.find((c) => c.kit_ug_l === 0);
  const cat10 = paired.by_kit_category.find((c) => c.kit_ug_l === 10);
  const cat50 = paired.by_kit_category.find((c) => c.kit_ug_l === 50);
  assert.equal(cat0.n, 143);
  assert.equal(cat0.lab_gt_10_count, 6);
  assert.equal(cat10.n, 62);
  assert.equal(cat10.lab_gt_10_count, 15);
  assert.equal(cat50.n, 135);
  assert.equal(cat50.lab_gt_50_count, 26);
});

test("BGS National Survey (3,534 boreholes) disables neighborhood optimization and preserves censored count & attribution", () => {
  const rows = readJson("src/data/bgs_national.json");
  const meta = readJson("src/data/bgs_national_meta.json");

  assert.equal(rows.length, 3534);
  assert.equal(meta.district_count, 61);
  assert.equal(meta.censored_below_dl_count, 1105);
  assert.equal(meta.threshold_counts_ug_l.at_or_below_10, 2047);
  assert.equal(meta.threshold_counts_ug_l.above_10, 1487);
  assert.equal(meta.threshold_counts_ug_l.indeterminate_10, 0);
  assert.equal(meta.threshold_counts_ug_l.above_50, 881);
  // Censored BGS National rows preserve positive DL (0.5 or 6.0) and '<', NEVER 0.0
  const censoredRows = rows.filter((r) => r[4] === 1);
  assert.equal(censoredRows.length, 1105);
  assert.ok(censoredRows.every((r) => (r[3] === 0.5 || r[3] === 6) && r[11] === "<"));
  assert.equal(meta.spatial_density_assessment.supports_neighborhood_optimization, false);
  assert.ok(meta.spatial_density_assessment.median_nearest_neighbor_m > 2500);
  assert.match(meta.citation, /WC\/00\/19/);
});

test("BGS Mandari Village (236 boreholes) preserves <30 ug/L detection limit (0 determinate <=10, 70 determinate <=50) and reproduces 50 ug/L benchmarks", () => {
  const rows = readJson("src/data/bgs_mandari.json");
  const meta = readJson("src/data/bgs_mandari_meta.json");

  assert.equal(rows.length, 236);
  assert.equal(meta.censored_lab_below_dl_count, 25);
  assert.equal(meta.threshold_counts_ug_l.at_or_below_10, 0);
  assert.equal(meta.threshold_counts_ug_l.above_10, 211);
  assert.equal(meta.threshold_counts_ug_l.indeterminate_10, 25);
  assert.equal(meta.threshold_counts_ug_l.at_or_below_50, 70);
  assert.equal(meta.threshold_counts_ug_l.above_50, 166);
  assert.equal(meta.threshold_counts_ug_l.indeterminate_50, 0);
  assert.equal(meta.spatial_density_assessment.supports_neighborhood_optimization, true);

  const sources = rows.map(([sid, lat, lon]) => ({
    source_id: `MND-${sid}`,
    external_id: sid,
    country: "Bangladesh",
    latitude: lat,
    longitude: lon,
    location_precision: "gps",
    source_type: "drinking_well",
    ownership: "unknown",
    sharing_status: "unknown",
    operational_status: "unknown",
    preferred_language: "bn",
    data_scope: "historical",
  }));
  const measurements = rows.map(([sid, , , valOrDl, isCens, , , , dt, qual]) => ({
    measurement_id: `MND-${sid}-lab`,
    source_id: `MND-${sid}`,
    analyte: "arsenic",
    value: valOrDl,
    original_unit: "ug/L",
    normalized_ug_l: isCens ? Number.NaN : valOrDl,
    censored: isCens === 1,
    qualifier: qual || (isCens ? "<" : "="),
    detection_limit_ug_l: isCens ? valOrDl : null,
    collection_date: dt || "",
    method: "lab",
    verification_status: "pending_review",
    dataset_id: "bgs-dphe-mandari-2001",
    data_scope: "historical",
  }));

  // At 10 ug/L, '<30' is indeterminate -> 0 valid candidates!
  const at10 = optimize({ sources, measurements }, 20, { threshold: 10, radius: 100 }, 10);
  assert.deepEqual([at10.greedy, at10.density, at10.source_ids.length], [0, 0, 0]);

  // At 50 ug/L Bangladesh standard, 70 determinate <=50 candidates cover 166 >50 demand wells
  const expected50 = [
    [100, 5, 50, 22, 19, 5.1],
    [100, 20, 50, 47, 43, 19.2],
    [200, 5, 50, 49, 25, 18.2],
    [200, 20, 50, 99, 74, 57.3],
  ];
  for (const [radius, budget, demandThreshold, g, d, r] of expected50) {
    const res = optimize(
      { sources, measurements },
      budget,
      { threshold: 50, radius },
      demandThreshold,
    );
    assert.deepEqual(
      [res.greedy, res.density, +res.random_mean.toFixed(1)],
      [g, d, r],
      `Mandari 50 ug/L mismatch at r=${radius}, k=${budget}`,
    );
  }
});

test("USGS Water Quality Portal WQX 3.0 national NWIS snapshot has exact counts, coverage, censoring, and temporal statistics", () => {
  const rows = readJson("src/data/usgs_wqp.json");
  const meta = readJson("src/data/usgs_wqp_meta.json");

  assert.equal(meta.raw_rows, 11422);
  assert.equal(rows.length, 6300);
  assert.equal(meta.retained_wells, 6300);
  assert.equal(meta.retained_measurements, 11096);
  assert.equal(meta.excluded_non_groundwater, 290);
  assert.equal(meta.excluded_systematic_contamination, 36);
  assert.equal(meta.excluded_invalid_coord_or_value, 0);
  assert.equal(meta.excluded_blank_or_unknown_unit, 0);
  assert.equal(meta.geographic_coverage, "49 U.S. states and Washington, D.C.");
  assert.equal(Object.keys(meta.wells_by_state).length, 50);
  assert.equal(meta.wells_by_state.DC, 10);
  assert.equal(meta.wells_by_state.CA, 1927);
  assert.equal(meta.wells_by_state.NV, 63);
  assert.equal(meta.wells_by_state.ME, 7);
  assert.equal(meta.wells_by_state.AK, undefined);
  assert.equal(Object.values(meta.wells_by_state).reduce((sum, n) => sum + n, 0), rows.length);
  assert.match(meta.coverage_note, /Alaska state query \(US:02\).*no matching records/i);
  assert.equal(meta.measurement_status_counts.Accepted, 8820);
  assert.equal(meta.measurement_status_counts.Provisional, 2276);
  assert.equal(meta.provisional_measurements, 2276);
  assert.equal(meta.same_day_duplicate_groups, 1186);
  assert.equal(meta.same_day_discarded_rows, 1386);
  assert.equal(meta.resolved_site_date_observations, 9710);
  assert.equal(meta.non_detect_measurements, 2827);
  assert.equal(meta.indeterminate_observations["10"], 17);
  assert.equal(meta.indeterminate_observations["50"], 13);
  assert.equal(meta.multi_date_wells, 1136);
  assert.equal(meta.temporal_crossings["10"].first_to_last_up, 8);
  assert.equal(meta.temporal_crossings["10"].first_to_last_down, 11);
  assert.equal(meta.temporal_crossings["10"].any_consecutive, 31);
  assert.equal(meta.temporal_crossings["50"].first_to_last_up, 4);
  assert.equal(meta.temporal_crossings["50"].first_to_last_down, 3);
  assert.equal(meta.temporal_crossings["50"].any_consecutive, 8);
  assert.equal(meta.latest_well_thresholds_ug_l.above_10, 596);
  assert.equal(meta.latest_well_thresholds_ug_l.determinate_pct_above_10, 9.5);
  assert.equal(meta.latest_well_thresholds_ug_l.above_50, 101);
  assert.equal(meta.latest_well_thresholds_ug_l.determinate_pct_above_50, 1.6);
  assert.match(meta.censoring_policy, /without zero substitution/i);
  assert.equal(meta.spatial_density_assessment.supports_neighborhood_optimization, false);
  assert.equal(meta.spatial_density_assessment.median_nearest_neighbor_m, 3136);
  assert.match(meta.license, /Public Domain/i);
});

test("California GAMA & DDW preserves non-detect limits, classifies indeterminates, tracks 10-year trends, and disables handpump switching", () => {
  const rows = readJson("src/data/ca_gama.json");
  const meta = readJson("src/data/ca_gama_meta.json");

  assert.equal(rows.length, 16669);
  assert.equal(meta.retained_measurements, 109103);
  assert.equal(meta.excluded_blank_or_unknown_unit, 0);
  assert.equal(meta.wells_by_category.Municipal, 14175);
  assert.equal(meta.wells_by_category.Domestic, 2073);
  assert.equal(meta.wells_by_category.Monitoring, 222);
  assert.equal(meta.multi_date_municipal_wells, 10956);
  assert.equal(meta.indeterminate_observations["10"], 131);
  assert.equal(meta.indeterminate_observations["50"], 128);
  assert.equal(meta.latest_well_thresholds_ug_l.indeterminate_10, 92);
  assert.equal(meta.latest_well_thresholds_ug_l.determinate_pct_above_10, 7.3);
  assert.equal(meta.temporal_crossings_municipal["10"].any_consecutive, 895);
  assert.equal(meta.annual_municipal_trends_2010_2019.length, 10);
  assert.equal(meta.supports_neighborhood_optimization, false);
  assert.match(meta.censoring_policy, /indeterminate/i);
  assert.match(meta.untreated_water_note, /UNTREATED/i);
});

test("Eawag global arsenic synthesis (CC0 1.0) retains 56,190 1 km² pixels and disables individual-well switching", () => {
  const rows = readJson("src/data/eawag_global.json");
  const meta = readJson("src/data/eawag_global_meta.json");

  assert.equal(rows.length, 56190);
  assert.equal(meta.retained_pixels, 56190);
  assert.equal(meta.threshold_counts_ug_l.above_10, 10737);
  assert.equal(meta.threshold_counts_ug_l.above_50, 3653);
  assert.equal(meta.supports_neighborhood_optimization, false);
  assert.match(meta.license, /CC0 1\.0/);
  assert.match(meta.aggregation_warning, /NOT an individual well/i);
});

test("UNEP GEMStat GFQA v3 strictly filters to 3,216 groundwater stations across 16 countries (CC BY 4.0) with mg/l->ug/L censoring", () => {
  const rows = readJson("src/data/gemstat_gw.json");
  const meta = readJson("src/data/gemstat_gw_meta.json");

  assert.equal(rows.length, 3216);
  assert.equal(meta.retained_groundwater_stations, 3216);
  assert.equal(meta.retained_groundwater_measurements, 30671);
  assert.equal(meta.country_count, 16);
  assert.equal(meta.stations_by_country.Mexico, 2151);
  assert.equal(meta.non_detect_measurements, 17310);
  assert.equal(meta.latest_station_thresholds_ug_l.indeterminate_10, 11);
  assert.equal(meta.temporal_crossings["10"].any_consecutive, 568);
  assert.equal(meta.supports_neighborhood_optimization, false);
  assert.match(meta.license, /CC BY 4\.0/);
  // Verify original mg/l value preserved separately from normalized ug/L
  const detRow = rows.find((r) => r[4] === 0 && r[3] > 0);
  assert.equal(detRow[11], "mg/l");
  assert.ok(Math.abs(detRow[12] * 1000 - detRow[3]) < 0.01);
});

test("Cambodia National WellMap (CC-BY-4.0) retains 41,957 valid arsenic records, isolates 3,335 PHUM village centroids, and disables local switching", () => {
  const rows = readJson("src/data/kh_wellmap.json");
  const meta = readJson("src/data/kh_wellmap_meta.json");

  assert.equal(rows.length, 41957);
  assert.equal(meta.raw_geojson_features, 59759);
  assert.equal(meta.well_level_database_coords, 38622);
  assert.equal(meta.village_centroid_phum_coords, 3335);
  assert.equal(meta.threshold_counts_ug_l.above_10, 15042);
  assert.equal(meta.threshold_counts_ug_l.above_50, 9038);
  assert.equal(meta.supports_neighborhood_optimization, false);
  assert.equal(meta.license, "CC-BY-4.0");
});

test("Vietnam Red River Delta (Winkel et al. 2011 PNAS) retains 512 ICP-MS wells across 16 provinces and disables local switching", () => {
  const rows = readJson("src/data/vn_rrd.json");
  const meta = readJson("src/data/vn_rrd_meta.json");

  assert.equal(rows.length, 512);
  assert.equal(meta.province_count, 16);
  assert.equal(meta.threshold_counts_ug_l.above_10, 133);
  assert.equal(meta.threshold_counts_ug_l.above_50, 55);
  assert.equal(meta.spatial_density_assessment.supports_neighborhood_optimization, false);
  assert.ok(meta.spatial_density_assessment.median_nearest_neighbor_m > 3000);
});

test("Mexico Comarca Lagunera (Zenodo 23424291, CC BY 4.0) retains 116 wells with As/F, UTM13N->WGS84 coords, and variance-reduction milestones", () => {
  const rows = readJson("src/data/mx_lagunera.json");
  const meta = readJson("src/data/mx_lagunera_meta.json");

  assert.equal(rows.length, 116);
  assert.equal(meta.wells_by_water_use["Public supply"], 58);
  assert.equal(meta.wells_by_water_use["Agricultural"], 58);
  assert.equal(meta.threshold_counts_ug_l.above_10, 113);
  assert.equal(meta.threshold_counts_ug_l.above_50, 41);
  assert.equal(meta.threshold_counts_ug_l.fluoride_above_1_5_mg_l, 30);
  assert.equal(meta.spatial_density_assessment.supports_neighborhood_optimization, false);
  assert.match(meta.license, /CC BY 4\.0/);
  assert.ok(rows.every((r) => r[1] > 24 && r[1] < 27 && r[2] > -105 && r[2] < -102));
});

test("ADES regional snapshots preserve unique BSS stations and positive reporting limits", () => {
  const groups = readJson("src/data/hubeau.json");
  const regions = readJson("src/data/hubeau_meta.json");
  const seen = new Set();
  assert.equal(regions.length, 18);
  for (const {id,count} of regions) {
    assert.equal(groups[id].length, count);
    for (const [sid,lat,lon,value,remark,place,date] of groups[id]) {
      assert.ok(!seen.has(sid));
      seen.add(sid);
      assert.ok(place && Math.abs(lat)<=90 && Math.abs(lon)<=180);
      assert.match(date, /^2024-\d\d-\d\d$/);
      assert.ok([1,2,10].includes(remark));
      assert.ok(remark === 1 ? value >= 0 : value > 0);
    }
  }
  assert.equal(seen.size, 9733);
});
