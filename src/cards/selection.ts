import {remember} from "../data/session.ts";
import { useSyncExternalStore } from "react";
import { parseCardDataset } from "./catalog.ts";
import type { CardDatasetId } from "./model.ts";

type Store = {
  dataset: CardDatasetId;
  selected: Partial<Record<CardDatasetId, string[]>>;
};

const KEY = "aquifer.cardSelection.v1";

function emptyStore(): Store {
  return { dataset: "bd-araihazar", selected: {} };
}

function load(): Store {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return emptyStore();
    const parsed = JSON.parse(raw) as Store;
    const dataset = parseCardDataset(parsed.dataset) ?? "bd-araihazar";
    const selected: Store["selected"] = {};
    for (const [key, ids] of Object.entries(parsed.selected ?? {})) {
      const datasetId = parseCardDataset(key);
      if (!datasetId || !Array.isArray(ids)) continue;
      selected[datasetId] = ids.filter((id) => typeof id === "string");
    }
    return { dataset, selected };
  } catch {
    return emptyStore();
  }
}

let store: Store = load();
const listeners = new Set<() => void>();

function emit() {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(store));
  } catch {
    /* private mode or a full quota should not block card prep */
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getCardSelection(): Store {
  return store;
}

export function useCardSelection(): Store {
  return useSyncExternalStore(subscribe, getCardSelection, getCardSelection);
}

export function selectDataset(dataset: CardDatasetId) {
  if (store.dataset === dataset) return;
  store = { ...store, dataset };
  emit();
}

export function setCardIds(dataset: CardDatasetId, ids: string[]) {
  remember("aqBatch","");
  store = {
    dataset,
    selected: { ...store.selected, [dataset]: [...new Set(ids)] },
  };
  emit();
}

export function addToCards(dataset: CardDatasetId, ids: string[]) {
  const prev = store.selected[dataset] ?? [];
  setCardIds(dataset, [...prev, ...ids]);
}

export function toggleCardId(dataset: CardDatasetId, id: string) {
  const prev = store.selected[dataset] ?? [];
  setCardIds(
    dataset,
    prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
  );
}

export function clearCards(dataset: CardDatasetId) {
  setCardIds(dataset, []);
}

export function openCards(
  dataset: CardDatasetId,
  ids?: string[],
  replace = false,
  batchContext = "",
) {
  if (ids?.length)
    setCardIds(dataset, [
      ...ids,
      ...(replace ? [] : (store.selected[dataset] ?? [])),
    ]);
  else selectDataset(dataset);
  if (batchContext) remember("aqBatch", batchContext);
  const next = `#cards/${dataset}`;
  if (location.hash !== next) location.hash = next;
}
