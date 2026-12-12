import type { WaterSource, Measurement } from "../types/aquifer";
export function distanceMeters(a: WaterSource, b: WaterSource) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((a.latitude - b.latitude) * rad) / 2) ** 2 +
    Math.cos(a.latitude * rad) *
      Math.cos(b.latitude * rad) *
      Math.sin(((a.longitude - b.longitude) * rad) / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(Math.min(1, h)));
}
export function latest(rows: Measurement[]) {
  const byId = new Map<string, Measurement>();
  for (const m of rows) {
    if (m.analyte !== "arsenic") continue;
    const prev = byId.get(m.source_id);
    if (
      !prev ||
      prev.collection_date < m.collection_date ||
      (prev.collection_date === m.collection_date &&
        prev.normalized_ug_l < m.normalized_ug_l)
    )
      byId.set(m.source_id, m);
  }
  return byId;
}
export function accessible(s: WaterSource) {
  return (
    s.source_type === "drinking_well" &&
    s.sharing_status === "confirmed" &&
    s.operational_status === "functional" &&
    ["community", "public", "private"].includes(s.ownership)
  );
}
