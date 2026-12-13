import { useEffect, useState } from "react";
import { liveQuery } from "dexie";
import { db } from "../db/aquiferDb";
import type {
  Batch,
  InterventionPlan,
  VerificationTask,
} from "../types/aquifer";
import rows from "./bd.json";

export const HISTORICAL_PROVENANCE =
  "Jameel (2021), HydroShare (CC BY 4.0); 2000–01 survey context — individual test dates unavailable and access unverified";

export const historical: Batch = { sources: [], measurements: [] };
for (const [id, lat, lon, value] of rows) {
  const source_id = "BD-" + id;
  historical.sources.push({
    source_id,
    external_id: String(id),
    namespace: "hydroshare-arai-2021",
    country: "Bangladesh",
    latitude: +lat,
    longitude: +lon,
    location_precision: "reported GPS coordinates (historical survey)",
    source_type: "drinking_well",
    ownership: "unknown",
    sharing_status: "unknown",
    operational_status: "unknown",
    preferred_language: "bn",
    provenance: HISTORICAL_PROVENANCE,
    data_scope: "historical",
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
    dataset_id: "hydroshare-arai-2021-dataset-2",
    provenance: HISTORICAL_PROVENANCE,
    data_scope: "historical",
  });
}

export async function clearDemoWorkspace(): Promise<void> {
  await db.transaction(
    "rw",
    db.waterSources,
    db.measurements,
    db.interventionPlans,
    db.verificationTasks,
    async () => {
      const [sources, measurements, plans, tasks] = await Promise.all([
        db.waterSources.toArray(),
        db.measurements.toArray(),
        db.interventionPlans.toArray(),
        db.verificationTasks.toArray(),
      ]);
      const demoSourceIds = sources
        .filter(
          (s) =>
            s.data_scope === "demo" ||
            s.country === "Demo" ||
            s.source_id.startsWith("DEMO-"),
        )
        .map((s) => s.source_id);
      const demoMeasurementIds = measurements
        .filter(
          (m) =>
            m.data_scope === "demo" ||
            m.dataset_id === "demo" ||
            m.source_id.startsWith("DEMO-"),
        )
        .map((m) => m.measurement_id);
      const demoPlanIds = plans
        .filter(
          (p) =>
            p.data_scope === "demo" ||
            p.plan_id.startsWith("DEMO-") ||
            p.demand_location_id.startsWith("DEMO-"),
        )
        .map((p) => p.plan_id);
      const demoTaskIds = tasks
        .filter(
          (t) =>
            t.data_scope === "demo" || t.source_id.startsWith("DEMO-"),
        )
        .map((t) => t.task_id);

      await Promise.all([
        db.waterSources.bulkDelete(demoSourceIds),
        db.measurements.bulkDelete(demoMeasurementIds),
        db.interventionPlans.bulkDelete(demoPlanIds),
        db.verificationTasks.bulkDelete(demoTaskIds),
      ]);
    },
  );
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
