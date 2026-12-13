import type {
  Batch,
  OptimizationResult,
  Settings,
  WaterSource,
} from "../types/aquifer.ts";
import {
  accessible,
  classifyAtThreshold,
  evaluateEvidence,
  hasCoordinates,
  hasRoutingCoordinates,
  indexNearby,
  isDemoSource,
  isHistoricalSource,
  isLowerArsenicEvidence,
} from "./spatial.ts";

export interface OptimizeOptions {
  /** Demand cutoff in ug/L; defaults to settings.threshold. */
  demandThreshold?: number;
  /**
   * "historical": geographic screening of historical survey points (valid coordinates,
   * drinking wells, not denied/broken/private_restricted).
   * "pending_screening": geographic screening of locally imported pending records
   * (excludes demo/historical; explicitly NOT operational intervention eligibility).
   * "operational": requires verified routing coordinates, confirmed access, and fresh
   * verified lower-arsenic evidence without conflicts (excludes historical/demo).
   */
  mode?: "historical" | "pending_screening" | "operational";
  now?: number;
}

const OPTIMIZER_SOURCE_FIELDS = [
  "source_type",
  "country",
  "latitude",
  "longitude",
  "location_precision",
  "ownership",
  "sharing_status",
  "operational_status",
  "data_scope",
] as const satisfies readonly (keyof WaterSource)[];

/**
 * Computes greedy maximum coverage, highest-density ranking, and exact analytical
 * expected random coverage (uniform sampling without replacement) over distinct
 * demand locations within `settings.radius`.
 *
 * Tie-breaking is deterministic by ascending `source_id`, making results completely
 * invariant to input array order.
 */
export function optimize(
  batch: Batch,
  budget: number,
  settings: Settings,
  demandThresholdOrOptions: number | OptimizeOptions = settings.threshold,
): OptimizationResult {
  const options: OptimizeOptions =
    typeof demandThresholdOrOptions === "number"
      ? { demandThreshold: demandThresholdOrOptions, mode: "historical" }
      : demandThresholdOrOptions;
  const mode = options.mode ?? "historical";
  const demandThreshold = options.demandThreshold ?? settings.threshold;
  const now = options.now ?? Date.now();

  if (
    !Number.isFinite(budget) ||
    budget <= 0 ||
    !Number.isFinite(settings.radius) ||
    settings.radius <= 0
  ) {
    return { source_ids: [], greedy: 0, density: 0, random_mean: 0 };
  }

  // Keep equivalent duplicate IDs once; exclude conflicting records so their
  // eligibility and coordinates cannot depend on which duplicate appeared last.
  const sourcesById = new Map<string, WaterSource | null>();
  for (const source of batch.sources) {
    const previous = sourcesById.get(source.source_id);
    if (previous === undefined) {
      sourcesById.set(source.source_id, source);
    } else if (
      previous !== null &&
      OPTIMIZER_SOURCE_FIELDS.some((field) => source[field] !== previous[field])
    ) {
      sourcesById.set(source.source_id, null);
    }
  }
  const uniqueSources = [...sourcesById.values()]
    .filter((source): source is WaterSource => source !== null)
    .sort((a, b) => a.source_id.localeCompare(b.source_id));

  const evidence = evaluateEvidence(batch.measurements, settings.threshold, now);

  const validPoints = uniqueSources.filter((s) => {
    if (s.source_type !== "drinking_well") return false;
    if (mode === "operational") {
      return (
        !isDemoSource(s) &&
        !isHistoricalSource(s) &&
        hasRoutingCoordinates(s, false)
      );
    }
    if (mode === "pending_screening") {
      return !isDemoSource(s) && !isHistoricalSource(s) && hasCoordinates(s);
    }
    return hasCoordinates(s);
  });

  const demand = validPoints.filter((s) => {
    const reading = evidence.get(s.source_id)?.effective;
    return (
      reading !== undefined &&
      classifyAtThreshold(reading, demandThreshold) === "exceeds"
    );
  });

  const candidates = validPoints.filter((s) => {
    const ev = evidence.get(s.source_id);
    if (!ev?.effective) return false;
    if (mode === "operational") {
      return (
        accessible(s) &&
        isLowerArsenicEvidence(ev, settings, now)
      );
    }
    return (
      classifyAtThreshold(ev.effective, settings.threshold) === "at_or_below" &&
      s.sharing_status !== "denied" &&
      s.operational_status !== "broken" &&
      s.ownership !== "private_restricted"
    );
  });

  const cap = Math.min(candidates.length, Math.floor(budget));
  if (cap === 0 || demand.length === 0) {
    return { source_ids: [], greedy: 0, density: 0, random_mean: 0 };
  }

  const nearbyDemand = indexNearby(demand, settings.radius);
  const degreeByDemand = new Map<string, number>();

  // `candidates` is already sorted ascending by source_id for deterministic tie-breaking.
  const sets = candidates.map((candidate) => {
    const coveredIds = nearbyDemand(candidate)
      .filter((d) => {
        // Cross-country exclusion whenever both countries are specified.
        if (
          candidate.country &&
          d.country &&
          candidate.country !== d.country
        ) {
          return false;
        }
        return d.source_id !== candidate.source_id;
      })
      .map((d) => d.source_id);
    for (const id of coveredIds) {
      degreeByDemand.set(id, (degreeByDemand.get(id) ?? 0) + 1);
    }
    return { id: candidate.source_id, ids: coveredIds };
  });

  // Highest-density baseline: top `cap` candidates by neighborhood size (tie-break by source_id).
  const byDensity = [...sets].sort(
    (a, b) => b.ids.length - a.ids.length || a.id.localeCompare(b.id),
  );
  const densityCovered = new Set<string>();
  for (let i = 0; i < cap; i++) {
    for (const id of byDensity[i].ids) densityCovered.add(id);
  }

  // Greedy maximum coverage: at each step pick unselected candidate with largest marginal gain.
  const covered = new Set<string>();
  const selected = new Set<string>();
  const source_ids: string[] = [];
  while (source_ids.length < cap) {
    let bestGain = 0;
    let winner: (typeof sets)[number] | undefined;
    for (const candidate of byDensity) {
      if (candidate.ids.length < bestGain) break;
      if (selected.has(candidate.id)) continue;
      let gain = 0;
      for (const id of candidate.ids) {
        if (!covered.has(id)) gain++;
      }
      if (
        gain > bestGain ||
        (gain === bestGain &&
          gain > 0 &&
          winner &&
          candidate.id.localeCompare(winner.id) < 0)
      ) {
        bestGain = gain;
        winner = candidate;
      }
    }
    if (!winner) break;
    selected.add(winner.id);
    source_ids.push(winner.id);
    for (const id of winner.ids) covered.add(id);
  }

  // Exact analytical expected random coverage under uniform sampling without replacement:
  // P(demand covered) = 1 - C(N - d, k) / C(N, k)
  const N = sets.length;
  const probCache = new Map<number, number>();
  let random_mean = 0;
  for (const d of degreeByDemand.values()) {
    let prob = probCache.get(d);
    if (prob === undefined) {
      let miss = 1;
      for (let i = 0; i < cap && miss > 0; i++) {
        miss *= Math.max(0, (N - d - i) / (N - i));
      }
      prob = 1 - miss;
      probCache.set(d, prob);
    }
    random_mean += prob;
  }

  return {
    source_ids,
    greedy: covered.size,
    density: densityCovered.size,
    random_mean,
  };
}
