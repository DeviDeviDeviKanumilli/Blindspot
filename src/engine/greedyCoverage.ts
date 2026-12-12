import type { Batch, Settings, OptimizationResult } from "../types/aquifer";
export function optimize(
  batch: Batch,
  budget: number,
  settings: Settings,
): OptimizationResult {
  throw new Error("Not implemented: engine/greedyCoverage");
}
