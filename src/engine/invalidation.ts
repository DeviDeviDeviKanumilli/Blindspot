import type { Batch, Settings, InvalidationReport } from "../types/aquifer";
export async function applyBatch(
  batch: Batch,
  settings: Settings,
): Promise<InvalidationReport> {
  throw new Error("Not implemented: engine/invalidation");
}
