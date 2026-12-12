import { useEffect, useState } from "react";
import { liveQuery } from "dexie";
import { db } from "../db/aquiferDb";
import type {
  Batch,
  InterventionPlan,
  VerificationTask,
} from "../types/aquifer";
import rows from "./bd.json";
export const historical: Batch = { sources: [], measurements: [] };
for (const [id, lat, lon, value] of rows) {
  const source_id = "BD-" + id;
  historical.sources.push({
    source_id,
    external_id: String(id),
    country: "Bangladesh",
    latitude: +lat,
    longitude: +lon,
    location_precision: "survey",
    source_type: "drinking_well",
    ownership: "unknown",
    sharing_status: "unknown",
    operational_status: "unknown",
    preferred_language: "bn",
  });
  historical.measurements.push({
    measurement_id: source_id,
    source_id,
    analyte: "arsenic",
    value: +value,
    original_unit: "ppb",
    normalized_ug_l: +value,
    collection_date: "",
    method: "lab",
    verification_status: "pending_review",
    dataset_id: "Araihazar",
  });
}
export function useWorkspace() {
  const [state, set] = useState<
    Batch & { plans: InterventionPlan[]; tasks: VerificationTask[] }
  >({ sources: [], measurements: [], plans: [], tasks: [] });
  useEffect(() => {
    const sub = liveQuery(async () => ({
      sources: await db.waterSources.toArray(),
      measurements: await db.measurements.toArray(),
      plans: await db.interventionPlans.toArray(),
      tasks: await db.verificationTasks.toArray(),
    })).subscribe(set);
    return () => sub.unsubscribe();
  }, []);
  return state;
}
