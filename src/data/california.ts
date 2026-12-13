import data from "./california.json" with { type: "json" };
import type { Batch, WaterSource } from "../types/aquifer";
export const californiaRecords = data;
const sites = new Map<string, WaterSource>();
for (const row of data.rows)
  sites.set(row.id, {
    source_id: row.id,
    external_id: row.id,
    country: "United States",
    latitude: row.lat,
    longitude: row.lon,
    location_precision: "USGS station",
    source_type: "monitoring_well",
    ownership: "unknown",
    sharing_status: "unknown",
    operational_status: "unknown",
    preferred_language: "en",
  });
export const california: Batch = {
  sources: Array.from(sites.values()),
  measurements: data.rows.map((r) => ({
    measurement_id: r.result,
    source_id: r.id,
    analyte: "arsenic",
    value: r.value,
    normalized_ug_l: r.value,
    original_unit: r.unit,
    collection_date: r.date,
    method: "institutional",
    verification_status: "verified",
    dataset_id: "USGS-CA-2022-23",
  })),
};
export const counties = new Map(data.rows.map((r) => [r.id, r.county]));
