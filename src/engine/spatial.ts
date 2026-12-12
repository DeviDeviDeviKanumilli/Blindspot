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
export function stale(date: string, now = Date.now()) {
  const age = now - Date.parse(date);
  return !Number.isFinite(age) || age < 0 || age >= 365 * 86400000;
}
function authority(m: Measurement) {
  if (m.verification_status !== "verified") return 0;
  return (
    { lab: 4, institutional: 3, field_kit: 2, user_entry: 1 }[m.method] ?? 0
  );
}
// Keep the strongest evidence and any unresolved higher observation.
// A newer record only clears an older one at equal or higher authority.
export function latest(rows: Measurement[]) {
  const best = new Map<string, Measurement[]>();
  for (const m of rows) {
    if (m.analyte !== "arsenic") continue;
    const group = best.get(m.source_id) ?? [];
    const rank = authority(m),
      old = group[rank];
    if (
      !old ||
      old.collection_date < m.collection_date ||
      (old.collection_date === m.collection_date &&
        old.normalized_ug_l < m.normalized_ug_l)
    )
      group[rank] = m;
    best.set(m.source_id, group);
  }
  const current = new Map<string, Measurement>();
  for (const [id, group] of best) {
    let winner = group[group.length - 1],
      cutoff = winner.collection_date;
    for (let i = group.length - 2; i >= 0; i--) {
      const m = group[i];
      if (!m || m.collection_date < cutoff) continue;
      cutoff = m.collection_date;
      if (m.normalized_ug_l > winner.normalized_ug_l) winner = m;
    }
    current.set(id, winner);
  }
  return current;
}
export function accessible(s: WaterSource) {
  return (
    s.source_type === "drinking_well" &&
    s.sharing_status === "confirmed" &&
    s.operational_status === "functional" &&
    ["community", "public", "private"].includes(s.ownership)
  );
}
