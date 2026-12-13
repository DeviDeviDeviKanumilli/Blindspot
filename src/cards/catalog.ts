import { MAP_DATASETS, type MapDatasetId } from "../data/registry.ts";
import { isCardEligible, type CardDatasetId } from "./model.ts";

export const CARD_DATASETS = MAP_DATASETS.filter(isCardEligible);

export function parseCardDataset(raw: string): CardDatasetId | null {
  if (raw === "local" || raw === "plans" || raw === "demo") return raw;
  return CARD_DATASETS.some((dataset) => dataset.id === raw)
    ? (raw as MapDatasetId)
    : null;
}
