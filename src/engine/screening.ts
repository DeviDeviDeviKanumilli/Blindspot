import type { Batch, Settings, OptimizationResult } from "../types/aquifer";
import { latest, distanceMeters } from "./spatial.ts";
export function optimize(
  batch: Batch,
  budget: number,
  { threshold, radius }: Settings,
  demandThreshold = threshold,
): OptimizationResult {
  const levels = latest(batch.measurements);
  const high = batch.sources
    .filter(
      (s) => Number(levels.get(s.source_id)?.normalized_ug_l) > demandThreshold,
    )
    .sort((a, b) => a.latitude - b.latitude);
  const candidates = batch.sources.filter(
    (s) =>
      Number(levels.get(s.source_id)?.normalized_ug_l) <= threshold &&
      s.sharing_status !== "denied" &&
      s.ownership !== "private_restricted" &&
      s.operational_status !== "broken" &&
      s.source_type === "drinking_well",
  );
  const counts = new Map<string, number>();
  const sets = candidates.map((s) => {
    const ids: string[] = [];
    for (const h of high) {
      if (h.latitude > s.latitude + radius / 110000) break;
      if (h.latitude < s.latitude - radius / 110000) continue;
      if (distanceMeters(s, h) <= radius) {
        ids.push(h.source_id);
        counts.set(h.source_id, 1 + (counts.get(h.source_id) || 0));
      }
    }
    return { id: s.source_id, ids };
  });
  const density = new Set(
    [...sets]
      .sort((a, b) => b.ids.length - a.ids.length)
      .slice(0, budget)
      .flatMap((x) => x.ids),
  ).size;
  const covered = new Set<string>(),
    source_ids: string[] = [];
  while (source_ids.length < budget) {
    let best = 0,
      winner;
    for (const c of sets) {
      if (c.ids.length <= best) continue;
      const gain = c.ids.reduce((n, id) => n + Number(!covered.has(id)), 0);
      if (gain > best) {
        winner = c;
        best = gain;
      }
    }
    if (!winner) break;
    source_ids.push(winner.id);
    winner.ids.forEach((id) => covered.add(id));
  }
  // Exact expectation for uniform sampling without replacement.
  let random_mean = 0;
  for (const n of counts.values()) {
    let miss = 1;
    for (let i = 0; i < Math.min(budget, sets.length) && miss; i++)
      miss *= 1 - n / (sets.length - i);
    random_mean += 1 - miss;
  }
  return { source_ids, greedy: covered.size, density, random_mean };
}
