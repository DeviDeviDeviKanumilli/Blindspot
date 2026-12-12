import { db } from "../db/aquiferDb";
import type {
  Batch,
  Settings,
  InvalidationReport,
  InterventionPlan,
  VerificationTask,
} from "../types/aquifer";
import { latest, stale, accessible, distanceMeters } from "./spatial";
export async function applyBatch(
  batch: Batch,
  settings: Settings,
): Promise<InvalidationReport> {
  const start = performance.now();
  return db.transaction("rw", db.tables, async () => {
    const existing = await db.waterSources.bulkGet(
      batch.sources.map((s) => s.source_id),
    );
    const fresh = batch.sources.filter((s, i) => {
      const old = existing[i];
      if (old && distanceMeters(old, s) > 1)
        throw Error(
          "Coordinates differ for " + s.source_id + ". Check the well ID.",
        );
      return !old;
    });
    await db.waterSources.bulkAdd(fresh);
    await db.measurements.bulkAdd(batch.measurements);
    const sources = await db.waterSources.toArray(),
      levels = latest(await db.measurements.toArray());
    const suspended_plan_ids: string[] = [],
      replacements: InterventionPlan[] = [],
      tasks: VerificationTask[] = [];
    const changed = new Set(
      batch.measurements
        .filter((m) => m.analyte === "arsenic")
        .map((m) => m.source_id),
    );
    for (const id of changed) {
      const m = levels.get(id)!;

      const plans = await db.interventionPlans
        .where("candidate_source_id")
        .equals(m.source_id)
        .filter(
          (p) =>
            p.status === "active" ||
            p.status === "recalculated" ||
            p.status === "pending",
        )
        .toArray();
      const exceeded = m.normalized_ug_l > settings.threshold;
      if (
        !exceeded &&
        m.verification_status === "verified" &&
        !stale(m.collection_date)
      )
        continue;
      for (const p of plans) {
        await db.interventionPlans.update(p.plan_id, { status: "suspended" });
        suspended_plan_ids.push(p.plan_id);
        const demand = sources.find(
          (s) => s.source_id === p.demand_location_id,
        );
        if (!demand) continue;
        const options = sources
          .filter((s) => {
            const test = levels.get(s.source_id);
            return (
              s.country === demand.country &&
              s.source_id !== m.source_id &&
              s.source_id !== demand.source_id &&
              accessible(s) &&
              test?.verification_status === "verified" &&
              test.normalized_ug_l <= settings.threshold &&
              !stale(test.collection_date)
            );
          })
          .map((s) => ({ s, d: distanceMeters(demand, s) }))
          .filter((x) => x.d <= settings.radius)
          .sort((a, b) => a.d - b.d);
        const option = options[0];
        if (option)
          replacements.push({
            ...p,
            plan_id: crypto.randomUUID(),
            candidate_source_id: option.s.source_id,
            supporting_measurement_id: levels.get(option.s.source_id)!
              .measurement_id,
            distance_m: option.d,
            status: "pending",
            access_verified: false,
            last_reviewed: new Date().toISOString(),
          });
      }
      tasks.push({
        task_id: crypto.randomUUID(),
        source_id: m.source_id,
        priority: plans.length ? 1 : 2,
        affected_plans_count: plans.length,
        status: "open",
        reason: exceeded
          ? "threshold_exceeded"
          : stale(m.collection_date)
            ? "stale_test"
            : "missing_permission",
      });
    }
    await db.interventionPlans.bulkAdd(replacements);
    await db.verificationTasks.bulkAdd(tasks);
    return {
      suspended_plan_ids,
      replacements,
      tasks,
      elapsed_ms: performance.now() - start,
    };
  });
}
