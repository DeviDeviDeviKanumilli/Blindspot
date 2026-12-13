import type { Measurement, Settings, WaterSource } from "../types/aquifer";

const EARTH_RADIUS_M = 6_371_000;
const RADIANS = Math.PI / 180;
type Point = Pick<WaterSource, "latitude" | "longitude">;

export function distanceMeters(a: Point, b: Point): number {
  const latA = a.latitude * RADIANS;
  const latB = b.latitude * RADIANS;
  const h =
    Math.sin((latB - latA) / 2) ** 2 +
    Math.cos(latA) *
      Math.cos(latB) *
      Math.sin(((b.longitude - a.longitude) * RADIANS) / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(Math.min(1, Math.max(0, h))));
}

export function hasCoordinates(point: Point): boolean {
  return (
    Number.isFinite(point.latitude) &&
    Math.abs(point.latitude) <= 90 &&
    Number.isFinite(point.longitude) &&
    Math.abs(point.longitude) <= 180
  );
}

export function isArsenic(measurement: Measurement): boolean {
  return (
    /^(arsenic|as)$/i.test(measurement.analyte.trim()) &&
    Number.isFinite(measurement.normalized_ug_l) &&
    measurement.normalized_ug_l >= 0
  );
}

export function latestArsenic(
  measurements: readonly Measurement[],
  verification: Measurement["verification_status"] = "verified",
): Map<string, Measurement> {
  return latest(
    measurements.filter((m) => m.verification_status === verification),
  );
}

function takesPrecedence(
  reading: Measurement,
  previous?: Measurement,
): boolean {
  if (!previous) return true;
  const date = measurementTime(reading);
  const previousDate = measurementTime(previous);
  if (date !== previousDate) return date > previousDate;
  if (reading.normalized_ug_l !== previous.normalized_ug_l) {
    return reading.normalized_ug_l > previous.normalized_ug_l;
  }
  return reading.measurement_id < previous.measurement_id;
}

export function measurementTime(reading: Measurement): number {
  // The CGWB release identifies the year and season without a collection day.
  // Use those labels to order the replay while retaining the supplied precision.
  const season = /^(\d{4}) (pre|post)-monsoon$/i.exec(reading.collection_date);
  if (season)
    return Date.UTC(
      Number(season[1]),
      season[2].toLowerCase() === "pre" ? 4 : 10,
    );
  const time = Date.parse(reading.collection_date);
  return Number.isFinite(time) ? time : -Infinity;
}

export function pendingElevatedSources(
  measurements: readonly Measurement[],
  latest: ReadonlyMap<string, Measurement>,
  threshold: Settings["threshold"],
): Map<string, Measurement> {
  const flagged = new Map<string, Measurement>();
  for (const reading of measurements) {
    if (
      reading.verification_status !== "pending_review" ||
      !isArsenic(reading) ||
      reading.normalized_ug_l <= threshold
    )
      continue;
    const verified = latest.get(reading.source_id);
    const date = measurementTime(reading);
    if (
      (!verified || date === -Infinity || date >= measurementTime(verified)) &&
      takesPrecedence(reading, flagged.get(reading.source_id))
    ) {
      flagged.set(reading.source_id, reading);
    }
  }
  return flagged;
}

export function canShare(source: WaterSource): boolean {
  return (
    source.source_type === "drinking_well" &&
    ["public", "private", "community"].includes(source.ownership) &&
    source.sharing_status === "confirmed" &&
    source.operational_status === "functional"
  );
}

export function hasRoutingCoordinates(source: WaterSource): boolean {
  const precision = source.location_precision.trim();
  return (
    hasCoordinates(source) &&
    precision.length > 0 &&
    !/unknown|unspecified|approx|estim|coarse|round|obfuscat|village|centroid|regional|grid|masked|withheld|^n\/?a$/i.test(
      precision,
    )
  );
}

export function isLowerArsenicEvidence(
  reading: Measurement,
  threshold: Settings["threshold"],
): boolean {
  const time = Date.parse(reading.collection_date);
  return (
    reading.verification_status === "verified" &&
    isArsenic(reading) &&
    (reading.method === "lab" ||
      reading.method === "institutional" ||
      reading.method === "field_kit") &&
    reading.normalized_ug_l <= threshold &&
    Number.isFinite(time) &&
    !stale(reading.collection_date)
  );
}

export interface Alternative {
  source: WaterSource;
  measurement: Measurement;
  distance_m: number;
}

export function findAlternatives(
  origin: WaterSource,
  sources: readonly WaterSource[],
  measurements: readonly Measurement[],
  settings: Settings,
): Alternative[] {
  if (!hasRoutingCoordinates(origin)) return [];
  const latest = latestArsenic(measurements);
  const underReview = pendingElevatedSources(
    measurements,
    latest,
    settings.threshold,
  );
  const alternatives: Alternative[] = [];
  for (const source of sources) {
    if (
      source.source_id === origin.source_id ||
      source.country !== origin.country ||
      !canShare(source) ||
      !hasRoutingCoordinates(source) ||
      underReview.has(source.source_id)
    )
      continue;
    const measurement = latest.get(source.source_id);
    if (
      !measurement ||
      !isLowerArsenicEvidence(measurement, settings.threshold)
    )
      continue;
    const distance_m = distanceMeters(origin, source);
    if (distance_m <= settings.radius)
      alternatives.push({ source, measurement, distance_m });
  }
  return alternatives.sort(
    (a, b) =>
      a.distance_m - b.distance_m ||
      a.source.source_id.localeCompare(b.source.source_id),
  );
}

// A chord cannot exceed its great-circle arc, so neighboring 3D grid cells
// include every point within the search radius even at the poles or date line.
export function indexNearby<T extends Point>(
  points: readonly T[],
  radius: number,
) {
  const cells = new Map<string, T[]>();
  const cellFor = (point: Point) => {
    const latitude = point.latitude * RADIANS;
    const longitude = point.longitude * RADIANS;
    const scale = EARTH_RADIUS_M / radius;
    const equatorial = scale * Math.cos(latitude);
    return [
      Math.floor(equatorial * Math.cos(longitude)),
      Math.floor(equatorial * Math.sin(longitude)),
      Math.floor(scale * Math.sin(latitude)),
    ];
  };
  for (const point of points) {
    const key = cellFor(point).join(",");
    const cell = cells.get(key);
    if (cell) cell.push(point);
    else cells.set(key, [point]);
  }
  return (point: Point): T[] => {
    const [x, y, z] = cellFor(point);
    const nearby: T[] = [];
    for (let i = x - 1; i <= x + 1; i++) {
      for (let j = y - 1; j <= y + 1; j++) {
        for (let k = z - 1; k <= z + 1; k++) {
          for (const candidate of cells.get(`${i},${j},${k}`) ?? []) {
            if (distanceMeters(point, candidate) <= radius)
              nearby.push(candidate);
          }
        }
      }
    }
    return nearby;
  };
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
    if (!isArsenic(m)) continue;
    const group = best.get(m.source_id) ?? [];
    const rank = authority(m),
      old = group[rank];
    if (takesPrecedence(m, old)) group[rank] = m;
    best.set(m.source_id, group);
  }
  const current = new Map<string, Measurement>();
  for (const [id, group] of best) {
    let winner = group[group.length - 1],
      cutoff = measurementTime(winner);
    for (let i = group.length - 2; i >= 0; i--) {
      const m = group[i];
      if (!m || measurementTime(m) < cutoff) continue;
      cutoff = measurementTime(m);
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
