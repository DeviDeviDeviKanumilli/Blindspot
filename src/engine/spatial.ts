import type { Measurement, Settings, WaterSource } from "../types/aquifer.ts";

export const EARTH_RADIUS_M = 6_371_000;
export const DEFAULT_FRESHNESS_DAYS = 365;
const RADIANS = Math.PI / 180;
const DAY_MS = 86_400_000;

export type Point = Pick<WaterSource, "latitude" | "longitude">;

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

export function isDemoSource(source: Pick<WaterSource, "source_id" | "country" | "data_scope">): boolean {
  return (
    source.data_scope === "demo" ||
    source.country === "Demo" ||
    source.source_id.startsWith("DEMO-")
  );
}

const HISTORICAL_PREFIXES = [
  "BD-",
  "PK-R",
  "MND-",
  "BGS-",
  "CA-",
  "USGS-",
  "EAWAG-",
  "GEMS-",
  "KH-",
  "VN-",
  "MX-",
];

export function isHistoricalSource(source: Pick<WaterSource, "source_id" | "data_scope">): boolean {
  return (
    source.data_scope === "historical" ||
    HISTORICAL_PREFIXES.some((prefix) => source.source_id.startsWith(prefix))
  );
}

const IMPRECISE_RE =
  /unknown|unspecified|approx|estim|coarse|round|obfuscat|village|centroid|regional|grid|masked|withheld|^n\/?a$/i;
const SYNTHETIC_RE = /fictional|synthetic|demo|simulated/i;

/**
 * Verifies coordinates are valid and sufficiently precise for household routing.
 * Approximate, obfuscated, village-centroid, and unknown coordinates are always rejected.
 * Synthetic/fictional coordinates are only permitted when allowDemo is true on demo records.
 */
export function hasRoutingCoordinates(
  source: Pick<WaterSource, "latitude" | "longitude" | "location_precision" | "source_id" | "country" | "data_scope">,
  allowDemo = false,
): boolean {
  if (!hasCoordinates(source)) return false;
  const precision = (source.location_precision ?? "").trim();
  if (!precision || IMPRECISE_RE.test(precision)) return false;
  if (SYNTHETIC_RE.test(precision)) {
    return allowDemo && isDemoSource(source);
  }
  return true;
}

export function isArsenic(
  measurement: Pick<Measurement, "analyte" | "normalized_ug_l" | "censored" | "qualifier">,
): boolean {
  if (
    typeof measurement.analyte !== "string" ||
    !/^(arsenic|as)$/i.test(measurement.analyte.trim())
  ) {
    return false;
  }
  if (isLeftCensored(measurement)) {
    return (
      measurement.normalized_ug_l === null ||
      Number.isNaN(measurement.normalized_ug_l) ||
      (Number.isFinite(measurement.normalized_ug_l) && measurement.normalized_ug_l >= 0)
    );
  }
  return (
    Number.isFinite(measurement.normalized_ug_l) &&
    measurement.normalized_ug_l >= 0
  );
}

export type ThresholdClassification = "exceeds" | "at_or_below" | "indeterminate";

export function isLeftCensored(
  reading: Pick<Measurement, "censored" | "qualifier">,
): boolean {
  return reading.censored === true || reading.qualifier === "<" || reading.qualifier === "ND";
}

/**
 * Threshold-aware classification that preserves left-censored non-detect detection limits
 * without substituting zero:
 * - Detected reading: "exceeds" if normalized_ug_l > threshold else "at_or_below"
 * - Censored non-detect: "at_or_below" ONLY if a positive detection limit <= threshold is known;
 *   otherwise "indeterminate" (e.g., '< 12 ug/L' at 10 ug/L, or 'ND' with missing detection limit).
 */
export function classifyAtThreshold(
  measurement: Pick<Measurement, "normalized_ug_l" | "censored" | "detection_limit_ug_l" | "qualifier">,
  threshold: number,
): ThresholdClassification {
  if (isLeftCensored(measurement)) {
    const dl = measurement.detection_limit_ug_l;
    if (typeof dl === "number" && Number.isFinite(dl) && dl > 0 && dl <= threshold) {
      return "at_or_below";
    }
    return "indeterminate";
  }
  if (!Number.isFinite(measurement.normalized_ug_l) || measurement.normalized_ug_l < 0) {
    return "indeterminate";
  }
  return measurement.normalized_ug_l > threshold ? "exceeds" : "at_or_below";
}

/**
 * Canonical display formatter for arsenic readings that reuses `classifyAtThreshold()`
 * and preserves censored qualifiers and detection limits so censored or indeterminate
 * observations never display as `NaN µg/L`.
 */
export function formatMeasurementReading(
  measurement: Pick<
    Measurement,
    "normalized_ug_l" | "censored" | "detection_limit_ug_l" | "qualifier"
  >,
  threshold: number,
): { text: string; classification: ThresholdClassification } {
  const classification = classifyAtThreshold(measurement, threshold);
  if (isLeftCensored(measurement)) {
    const dl = measurement.detection_limit_ug_l;
    if (typeof dl === "number" && Number.isFinite(dl) && dl > 0) {
      return {
        text:
          classification === "indeterminate"
            ? `< ${dl.toLocaleString()} µg/L (indeterminate)`
            : `< ${dl.toLocaleString()} µg/L`,
        classification,
      };
    }
    return {
      text: `${measurement.qualifier || "ND"} (no DL · indeterminate)`,
      classification: "indeterminate",
    };
  }
  if (!Number.isFinite(measurement.normalized_ug_l) || measurement.normalized_ug_l < 0) {
    return { text: "Indeterminate", classification: "indeterminate" };
  }
  return {
    text: `${measurement.normalized_ug_l.toLocaleString()} µg/L`,
    classification,
  };
}

/**
 * Parses a strict ISO calendar date (YYYY-MM-DD) or ISO timestamp and verifies calendar validity
 * (e.g., rejects 2024-02-30). Seasonal labels and empty/unknown strings return null.
 */
export function parseExactCollectionTime(raw: string | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateMatch) {
    const year = Number(dateMatch[1]);
    const month = Number(dateMatch[2]);
    const day = Number(dateMatch[3]);
    const utc = Date.UTC(year, month - 1, day);
    const check = new Date(utc);
    if (
      check.getUTCFullYear() !== year ||
      check.getUTCMonth() + 1 !== month ||
      check.getUTCDate() !== day
    ) {
      return null;
    }
    return utc;
  }
  if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) {
    const datePart = trimmed.slice(0, 10);
    const dateMs = Date.parse(datePart);
    if (
      !Number.isFinite(dateMs) ||
      new Date(dateMs).toISOString().slice(0, 10) !== datePart
    ) {
      return null;
    }
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function isSeasonalLabel(raw: string | undefined): boolean {
  return !!raw && /^(\d{4}) (pre|post)-monsoon$/i.test(raw.trim());
}

/**
 * Returns a numeric timestamp for chronological ordering. Seasonal labels can order
 * historical observations but are never accepted as exact collection dates.
 */
export function measurementOrderingTime(raw: string | undefined): number {
  const exact = parseExactCollectionTime(raw);
  if (exact !== null) return exact;
  if (raw) {
    const season = /^(\d{4}) (pre|post)-monsoon$/i.exec(raw.trim());
    if (season) {
      return Date.UTC(
        Number(season[1]),
        season[2].toLowerCase() === "pre" ? 4 : 10,
      );
    }
  }
  return -Infinity;
}

export function isFutureDate(dateStr: string | undefined, now = Date.now()): boolean {
  const time = parseExactCollectionTime(dateStr);
  return time !== null && time > now;
}

export function freshnessDaysFrom(settings?: Pick<Settings, "freshness_days">): number {
  const days = settings?.freshness_days;
  return typeof days === "number" && Number.isFinite(days) && days > 0
    ? days
    : DEFAULT_FRESHNESS_DAYS;
}

/**
 * Evaluates whether a measurement date is stale, missing, seasonal-only, or in the future
 * relative to an injectable reference timestamp and configurable freshness window.
 */
export function stale(
  date: string | undefined,
  now = Date.now(),
  freshnessDays = DEFAULT_FRESHNESS_DAYS,
): boolean {
  const time = parseExactCollectionTime(date);
  if (time === null) return true;
  if (time > now) return true;
  const age = now - time;
  return age >= freshnessDays * DAY_MS;
}

export function authorityRank(measurement: Pick<Measurement, "verification_status" | "method">): number {
  if (measurement.verification_status !== "verified") return 0;
  switch (measurement.method) {
    case "lab":
      return 4;
    case "institutional":
      return 3;
    case "field_kit":
      return 2;
    case "user_entry":
      return 1;
    default:
      return 0;
  }
}

export interface SourceEvidence {
  source_id: string;
  /** Highest-authority verified measurement (never cleared by lower authority). */
  verified?: Measurement;
  /** Newer or undated credible conflicting elevated measurement (lower-authority verified or pending). */
  conflictingElevated?: Measurement;
  /** Latest non-quarantined pending_review measurement. */
  pending?: Measurement;
  /** Effective conservative reading for display/screening. */
  effective?: Measurement;
  /** Future-dated measurements quarantined from operational decisions. */
  quarantined: Measurement[];
  /** True when equal-authority same-date readings conflict or a credible elevated conflict exists. */
  hasConflict: boolean;
  conflictReason?: string;
}

function compareConservative(a: Measurement, b: Measurement): number {
  const timeA = measurementOrderingTime(a.collection_date);
  const timeB = measurementOrderingTime(b.collection_date);
  if (timeA !== timeB) return timeA > timeB ? -1 : 1;
  if (a.normalized_ug_l !== b.normalized_ug_l) {
    return a.normalized_ug_l > b.normalized_ug_l ? -1 : 1;
  }
  return a.measurement_id.localeCompare(b.measurement_id);
}

/**
 * Evaluates all arsenic measurements per source using deterministic, order-invariant
 * authority and conflict rules:
 * - Future-dated measurements are quarantined.
 * - Verified readings resolve by authority tier: lab (4) > institutional (3) > field_kit (2) > user_entry (1).
 * - Within an authority tier, the latest date wins; equal-date ties resolve conservatively
 *   (higher concentration wins) and flag same-tier conflict when values disagree across threshold.
 * - A newer, lower-authority low reading NEVER clears a higher-authority verified reading.
 * - A newer (or undated) lower-authority or pending elevated reading (> threshold and > verified)
 *   flags a credible conflict that triggers review and prevents plan authorization.
 */
export function evaluateEvidence(
  measurements: readonly Measurement[],
  threshold: Settings["threshold"] = 10,
  now = Date.now(),
): Map<string, SourceEvidence> {
  const bySource = new Map<string, Measurement[]>();
  for (const m of measurements) {
    if (!isArsenic(m)) continue;
    const list = bySource.get(m.source_id);
    if (list) list.push(m);
    else bySource.set(m.source_id, [m]);
  }

  const result = new Map<string, SourceEvidence>();
  for (const [source_id, rows] of bySource) {
    const quarantined: Measurement[] = [];
    const verifiedByRank = new Map<number, Measurement[]>();
    const pendingRows: Measurement[] = [];

    for (const m of rows) {
      if (isFutureDate(m.collection_date, now)) {
        quarantined.push(m);
        continue;
      }
      const rank = authorityRank(m);
      if (rank > 0) {
        const list = verifiedByRank.get(rank);
        if (list) list.push(m);
        else verifiedByRank.set(rank, [m]);
      } else {
        pendingRows.push(m);
      }
    }

    quarantined.sort((a, b) => a.measurement_id.localeCompare(b.measurement_id));
    pendingRows.sort(compareConservative);
    const pending = pendingRows[0];

    let verified: Measurement | undefined;
    let topRank = 0;
    let sameTierConflict = false;
    let conflictReason: string | undefined;

    // Resolve each verified rank independently first (completely order-invariant).
    const bestByRank = new Map<number, { winner: Measurement; latestTime: number; conflict: boolean }>();
    for (const rank of [4, 3, 2, 1]) {
      const list = verifiedByRank.get(rank);
      if (!list?.length) continue;
      const sorted = [...list].sort(compareConservative);
      const winner = sorted[0];
      const latestTime = measurementOrderingTime(winner.collection_date);
      const sameDate = sorted.filter(
        (m) => measurementOrderingTime(m.collection_date) === latestTime,
      );
      const minVal = Math.min(...sameDate.map((m) => m.normalized_ug_l));
      const maxVal = Math.max(...sameDate.map((m) => m.normalized_ug_l));
      const crossesThreshold = minVal <= threshold && maxVal > threshold;
      bestByRank.set(rank, {
        winner,
        latestTime,
        conflict: sameDate.length > 1 && crossesThreshold,
      });
    }

    for (const rank of [4, 3, 2, 1]) {
      const entry = bestByRank.get(rank);
      if (entry) {
        verified = entry.winner;
        topRank = rank;
        if (entry.conflict) {
          sameTierConflict = true;
          conflictReason = `Equal-authority measurements on ${entry.winner.collection_date || "unknown date"} disagree across ${threshold} µg/L`;
        }
        break;
      }
    }

    const verifiedTime = verified
      ? measurementOrderingTime(verified.collection_date)
      : -Infinity;
    const verifiedExceedance =
      verified && classifyAtThreshold(verified, threshold) === "exceeds"
        ? verified.normalized_ug_l
        : -Infinity;

    // Check ALL readings at lower verified tiers (not just the latest at each tier) for
    // newer/undated credible elevated readings that exceed verified.
    // Documented conflict-resolution policy:
    // A lower-authority elevated reading (e.g. field_kit = 100 after lab = 5) creates an
    // unresolved conflict that CANNOT be silently erased by a subsequent lower-authority
    // low reading (e.g. field_kit = 5). Only a strictly newer verified reading of equal
    // or higher authority than `topRank` (e.g. a newer lab measurement) resolves it.
    const conflictCandidates: Measurement[] = [];
    for (let rank = topRank - 1; rank >= 1; rank--) {
      const tierRows = verifiedByRank.get(rank);
      if (!tierRows?.length) continue;
      for (const m of tierRows) {
        if (classifyAtThreshold(m, threshold) !== "exceeds") continue;
        const mTime = measurementOrderingTime(m.collection_date);
        const isNewerOrUndated = mTime === -Infinity || mTime >= verifiedTime;
        if (
          isNewerOrUndated &&
          m.normalized_ug_l > verifiedExceedance
        ) {
          conflictCandidates.push(m);
        }
      }
    }

    // Check pending_review readings for newer/undated elevated alerts.
    for (const p of pendingRows) {
      if (classifyAtThreshold(p, threshold) !== "exceeds") continue;
      const pTime = measurementOrderingTime(p.collection_date);
      const isNewerOrUndated =
        !verified || pTime === -Infinity || pTime >= verifiedTime;
      if (
        isNewerOrUndated &&
        p.normalized_ug_l > verifiedExceedance
      ) {
        conflictCandidates.push(p);
      }
    }

    conflictCandidates.sort((a, b) => {
      if (a.normalized_ug_l !== b.normalized_ug_l) {
        return b.normalized_ug_l - a.normalized_ug_l;
      }
      const rankDiff = authorityRank(b) - authorityRank(a);
      if (rankDiff !== 0) return rankDiff;
      return compareConservative(a, b);
    });
    const conflictingElevated = conflictCandidates[0];
    if (conflictingElevated && !conflictReason) {
      conflictReason =
        conflictingElevated.verification_status === "pending_review"
          ? `Unverified elevated reading (${conflictingElevated.normalized_ug_l} µg/L) requires review`
          : `Newer ${conflictingElevated.method} reading (${conflictingElevated.normalized_ug_l} µg/L) conflicts with earlier ${verified?.method ?? "verified"} result`;
    }

    const hasConflict = sameTierConflict || conflictingElevated !== undefined;
    const effective =
      conflictingElevated ?? verified ?? pending ?? undefined;

    result.set(source_id, {
      source_id,
      verified,
      conflictingElevated,
      pending,
      effective,
      quarantined,
      hasConflict,
      conflictReason,
    });
  }

  return result;
}

/**
 * Returns the effective conservative arsenic reading per source (order-invariant).
 * Preserves backward-compatible signature for map/UI display and screening.
 */
export function latest(
  rows: readonly Measurement[],
  threshold: Settings["threshold"] = 10,
  now = Date.now(),
): Map<string, Measurement> {
  const evaluated = evaluateEvidence(rows, threshold, now);
  const out = new Map<string, Measurement>();
  for (const [id, ev] of evaluated) {
    if (ev.effective) out.set(id, ev.effective);
  }
  return out;
}

/** Returns only the authoritative verified arsenic reading per source. */
export function latestVerifiedArsenic(
  rows: readonly Measurement[],
  threshold: Settings["threshold"] = 10,
  now = Date.now(),
): Map<string, Measurement> {
  const evaluated = evaluateEvidence(rows, threshold, now);
  const out = new Map<string, Measurement>();
  for (const [id, ev] of evaluated) {
    if (ev.verified) out.set(id, ev.verified);
  }
  return out;
}

/**
 * Determines whether a source's evidence is sufficient to authorize or maintain an
 * operational intervention plan under current threshold and freshness settings.
 */
export function isLowerArsenicEvidence(
  evidence: SourceEvidence | undefined,
  settings: Settings,
  now = Date.now(),
): boolean {
  if (!evidence?.verified) return false;
  const v = evidence.verified;
  if (v.verification_status !== "verified") return false;
  if (!isArsenic(v)) return false;
  if (v.method !== "lab" && v.method !== "institutional" && v.method !== "field_kit") {
    return false;
  }
  if (classifyAtThreshold(v, settings.threshold) !== "at_or_below") return false;
  if (stale(v.collection_date, now, freshnessDaysFrom(settings))) return false;
  if (evidence.conflictingElevated) return false;
  if (evidence.hasConflict) return false;
  return true;
}

export function accessible(source: Pick<WaterSource, "source_type" | "sharing_status" | "operational_status" | "ownership">): boolean {
  return (
    source.source_type === "drinking_well" &&
    source.sharing_status === "confirmed" &&
    source.operational_status === "functional" &&
    (source.ownership === "community" ||
      source.ownership === "public" ||
      source.ownership === "private")
  );
}

/**
 * 3D Cartesian spatial grid index on the unit sphere scaled by R / radius.
 * Because chord length never exceeds great-circle arc length, checking the 27
 * neighboring 3D grid cells guarantees finding every point within `radius`
 * meters, including near the poles and antimeridian.
 */
export function indexNearby<T extends Point>(
  points: readonly T[],
  radius: number,
): (point: Point) => T[] {
  if (!Number.isFinite(radius) || radius <= 0) return () => [];
  const cells = new Map<string, T[]>();
  const scale = EARTH_RADIUS_M / radius;
  const cellFor = (point: Point): [number, number, number] => {
    const latitude = point.latitude * RADIANS;
    const longitude = point.longitude * RADIANS;
    const equatorial = scale * Math.cos(latitude);
    return [
      Math.floor(equatorial * Math.cos(longitude)),
      Math.floor(equatorial * Math.sin(longitude)),
      Math.floor(scale * Math.sin(latitude)),
    ];
  };
  for (const point of points) {
    if (!hasCoordinates(point)) continue;
    const [x, y, z] = cellFor(point);
    const key = `${x},${y},${z}`;
    const cell = cells.get(key);
    if (cell) cell.push(point);
    else cells.set(key, [point]);
  }
  return (point: Point): T[] => {
    if (!hasCoordinates(point)) return [];
    const [x, y, z] = cellFor(point);
    const nearby: T[] = [];
    for (let i = x - 1; i <= x + 1; i++) {
      for (let j = y - 1; j <= y + 1; j++) {
        for (let k = z - 1; k <= z + 1; k++) {
          const cell = cells.get(`${i},${j},${k}`);
          if (!cell) continue;
          for (const candidate of cell) {
            if (distanceMeters(point, candidate) <= radius) {
              nearby.push(candidate);
            }
          }
        }
      }
    }
    return nearby;
  };
}

export interface Alternative {
  source: WaterSource;
  measurement: Measurement;
  distance_m: number;
}

export function findAlternatives(
  origin: WaterSource,
  sources: readonly WaterSource[],
  evidenceBySource: ReadonlyMap<string, SourceEvidence>,
  settings: Settings,
  options: {
    now?: number;
    excludeSourceId?: string;
    allowDemo?: boolean;
  } = {},
): Alternative[] {
  const now = options.now ?? Date.now();
  const demoMode = options.allowDemo ?? isDemoSource(origin);
  if (!hasRoutingCoordinates(origin, demoMode)) return [];
  if (!demoMode && (!origin.country || origin.country === "unknown")) return [];
  if (!Number.isFinite(settings.radius) || settings.radius <= 0) return [];

  const eligible = sources.filter((source) => {
    if (source.source_id === origin.source_id) return false;
    if (options.excludeSourceId && source.source_id === options.excludeSourceId) {
      return false;
    }
    // Strict scope isolation: demo origins match only demo sources; real origins match only real operational sources.
    if (demoMode !== isDemoSource(source)) return false;
    if (!demoMode && isHistoricalSource(source)) return false;
    if (source.country !== origin.country) return false;
    if (!accessible(source)) return false;
    if (!hasRoutingCoordinates(source, demoMode)) return false;
    const ev = evidenceBySource.get(source.source_id);
    return isLowerArsenicEvidence(ev, settings, now);
  });

  const nearby = indexNearby(eligible, settings.radius);
  return nearby(origin)
    .map((source) => ({
      source,
      measurement: evidenceBySource.get(source.source_id)!.verified!,
      distance_m: distanceMeters(origin, source),
    }))
    .sort(
      (a, b) =>
        a.distance_m - b.distance_m ||
        a.source.source_id.localeCompare(b.source.source_id),
    );
}
