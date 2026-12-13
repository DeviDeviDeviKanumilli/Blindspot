import type { Batch, Settings, OptimizationResult } from "../types/aquifer";
import {
  canShare,
  hasCoordinates,
  hasRoutingCoordinates,
  indexNearby,
  isLowerArsenicEvidence,
  latestArsenic,
  pendingElevatedSources,
} from "./spatial.ts";

export function optimize(
  batch: Batch,
  budget: number,
  settings: Settings,
): OptimizationResult {
  return compareCoverage(batch, budget, settings, false);
}

/** Geographic screening of the survey at the published >50 and ≤10 tiers. */
export function optimizeHistoricalSurvey(
  batch: Batch,
  budget: number,
  settings: Settings,
): OptimizationResult {
  return compareCoverage(batch, budget, settings, true);
}

function compareCoverage(
  batch: Batch,
  budget: number,
  settings: Settings,
  historical: boolean,
): OptimizationResult {
  const latest = latestArsenic(batch.measurements);
  const underReview = pendingElevatedSources(
    batch.measurements,
    latest,
    settings.threshold,
  );
  const sources = [
    ...new Map(
      batch.sources.map((source) => [source.source_id, source]),
    ).values(),
  ];
  const points = sources.filter(
    (source) =>
      source.source_type === "drinking_well" &&
      (historical ? hasCoordinates(source) : hasRoutingCoordinates(source)),
  );
  const demand = points.filter(
    (source) =>
      (latest.get(source.source_id)?.normalized_ug_l ?? -Infinity) >
      (historical ? 50 : settings.threshold),
  );
  const candidates = points.filter((source) => {
    const measurement = latest.get(source.source_id);
    if (!measurement) return false;
    if (historical) return measurement.normalized_ug_l <= 10;
    return (
      canShare(source) &&
      !underReview.has(source.source_id) &&
      isLowerArsenicEvidence(measurement, settings.threshold)
    );
  });
  const cap = Number.isFinite(budget)
    ? Math.min(candidates.length, Math.max(0, Math.floor(budget)))
    : 0;
  if (cap === 0 || !Number.isFinite(settings.radius) || settings.radius <= 0) {
    return { source_ids: [], greedy: 0, density: 0, random_mean: 0 };
  }

  const nearby = indexNearby(demand, settings.radius);
  const degree = new Map<string, number>();
  const neighborhoods = candidates.map((source) => {
    const ids = nearby(source)
      .filter((point) => point.country === source.country)
      .map((point) => point.source_id);
    for (const id of ids) degree.set(id, (degree.get(id) ?? 0) + 1);
    return { id: source.source_id, ids };
  });
  neighborhoods.sort((a, b) => b.ids.length - a.ids.length);
  const density = new Set(
    neighborhoods.slice(0, cap).flatMap((entry) => entry.ids),
  );

  const covered = new Set<string>();
  const selected = new Set<string>();
  while (selected.size < cap) {
    let best: (typeof neighborhoods)[number] | undefined;
    let bestGain = 0;
    for (const candidate of neighborhoods) {
      if (candidate.ids.length <= bestGain) break;
      if (selected.has(candidate.id)) continue;
      let gain = 0;
      for (const id of candidate.ids) if (!covered.has(id)) gain++;
      if (gain > bestGain) {
        best = candidate;
        bestGain = gain;
      }
    }
    if (!best) break;
    selected.add(best.id);
    for (const id of best.ids) covered.add(id);
  }

  // For each demand location, subtract the probability a uniform sample
  // without replacement misses every candidate in its neighborhood.
  const probabilityByDegree = new Map<number, number>();
  let randomMean = 0;
  for (const count of degree.values()) {
    let hit = probabilityByDegree.get(count);
    if (hit === undefined) {
      let miss = 1;
      for (let i = 0; i < cap && miss > 0; i++) {
        miss *= Math.max(
          0,
          (candidates.length - count - i) / (candidates.length - i),
        );
      }
      hit = 1 - miss;
      probabilityByDegree.set(count, hit);
    }
    randomMean += hit;
  }
  return {
    source_ids: [...selected],
    greedy: covered.size,
    density: density.size,
    random_mean: randomMean,
  };
}
