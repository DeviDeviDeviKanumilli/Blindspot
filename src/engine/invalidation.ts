import { db } from "../db/aquiferDb.ts";
import type {
  Batch,
  InvalidationReport,
  InterventionPlan,
  Measurement,
  Settings,
  VerificationTask,
  WaterSource,
} from "../types/aquifer";
import type { Alternative } from "./spatial.ts";
import {
  canShare,
  distanceMeters,
  hasRoutingCoordinates,
  isLowerArsenicEvidence,
  latestArsenic,
  pendingElevatedSources,
} from "./spatial.ts";

/** A read-only view of the current database, accepted by the pure planner. */
export interface InvalidationSnapshot {
  sources: readonly WaterSource[];
  measurements: readonly Measurement[];
  plans: readonly InterventionPlan[];
  tasks: readonly VerificationTask[];
}

/** Rows to persist. Measurements are append-only; plans and tasks are changed rows only. */
export interface BatchPlan {
  sources: WaterSource[];
  measurements: Measurement[];
  plans: InterventionPlan[];
  tasks: VerificationTask[];
  report: InvalidationReport;
}

type WithId = { source_id: string } | { measurement_id: string };

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "undefined";
}

function uniqueRows<T extends WithId>(
  rows: readonly T[],
  idField: "source_id" | "measurement_id",
  kind: string,
): T[] {
  const byId = new Map<string, T>();
  for (const row of rows) {
    const id = (row as Record<string, string>)[idField];
    if (!id.trim())
      throw new Error(`${kind} rows must have a non-empty ${idField}.`);
    const previous = byId.get(id);
    if (previous && canonical(previous) !== canonical(row)) {
      throw new Error(`Batch contains conflicting ${kind} rows for ${id}.`);
    }
    byId.set(id, row);
  }
  return [...byId.values()];
}

function taskId(
  sourceId: string,
  reason: VerificationTask["reason"],
  evidenceId: string,
): string {
  return `verify:${encodeURIComponent(sourceId)}:${reason}:${encodeURIComponent(evidenceId)}`;
}

function measurementChanged(
  a: Measurement | undefined,
  b: Measurement | undefined,
): boolean {
  return a?.measurement_id !== b?.measurement_id;
}

function samePlan(a: InterventionPlan, b: InterventionPlan): boolean {
  return canonical(a) === canonical(b);
}

function addVerificationTask(
  pending: Map<string, VerificationTask>,
  existing: ReadonlyMap<string, VerificationTask>,
  sourceId: string,
  reason: VerificationTask["reason"],
  evidenceId: string,
  priority: number,
  affectedPlansCount: number,
): void {
  const id = taskId(sourceId, reason, evidenceId);
  const previous = pending.get(id) ?? existing.get(id);
  // Completed tasks remain historical records and are never reopened by replay.
  if (previous?.status === "completed") return;
  const task: VerificationTask = {
    task_id: id,
    source_id: sourceId,
    reason,
    priority,
    affected_plans_count: Math.max(
      previous?.affected_plans_count ?? 0,
      affectedPlansCount,
    ),
    status: "open",
  };
  if (!previous || canonical(previous) !== canonical(task))
    pending.set(id, task);
}

function mergePendingSource(
  existing: WaterSource,
  incoming: WaterSource,
): WaterSource {
  // A pending reading can carry only the upload form's placeholder metadata.
  // Preserve established source details where the upload supplies no evidence.
  const hasLocation = hasRoutingCoordinates(incoming);
  return {
    ...incoming,
    country:
      incoming.country === "unknown" ? existing.country : incoming.country,
    latitude: hasLocation ? incoming.latitude : existing.latitude,
    longitude: hasLocation ? incoming.longitude : existing.longitude,
    location_precision: hasLocation
      ? incoming.location_precision
      : existing.location_precision,
    source_type: existing.source_type,
    ownership:
      incoming.ownership === "unknown"
        ? existing.ownership
        : incoming.ownership,
    sharing_status:
      incoming.sharing_status === "unknown"
        ? existing.sharing_status
        : incoming.sharing_status,
    operational_status:
      incoming.operational_status === "unknown"
        ? existing.operational_status
        : incoming.operational_status,
    preferred_language: ["unknown", "und"].includes(incoming.preferred_language)
      ? existing.preferred_language
      : incoming.preferred_language,
  };
}

/**
 * Calculates an ingestion's effects without reading or writing IndexedDB.
 * The returned arrays are deltas suitable for an atomic Dexie transaction.
 */
export function planBatch(
  batch: Batch,
  settings: Settings,
  snapshot: InvalidationSnapshot,
  reviewedAt = new Date().toISOString(),
): BatchPlan {
  const planningStarted = performance.now();
  const incomingSources = uniqueRows(batch.sources, "source_id", "source");
  const incomingMeasurements = uniqueRows(
    batch.measurements,
    "measurement_id",
    "measurement",
  );
  const existingSources = new Map(
    snapshot.sources.map((source) => [source.source_id, source]),
  );
  const existingMeasurements = new Map(
    snapshot.measurements.map((measurement) => [
      measurement.measurement_id,
      measurement,
    ]),
  );
  const existingPlans = new Map(
    snapshot.plans.map((plan) => [plan.plan_id, plan]),
  );
  const existingTasks = new Map(
    snapshot.tasks.map((task) => [task.task_id, task]),
  );

  const measuredSourceIds = new Set(
    incomingMeasurements.map((row) => row.source_id),
  );
  const verifiedSourceIds = new Set(
    incomingMeasurements
      .filter((row) => row.verification_status === "verified")
      .map((row) => row.source_id),
  );
  const sources = new Map(existingSources);
  const sourceWrites: WaterSource[] = [];
  for (const incoming of incomingSources) {
    const previous = existingSources.get(incoming.source_id);
    if (
      previous &&
      incoming.location_precision === "unknown" &&
      distanceMeters(previous, incoming) > 1
    )
      throw Error(
        "Coordinates differ for " + incoming.source_id + ". Check the well ID.",
      );
    const source =
      previous &&
      measuredSourceIds.has(incoming.source_id) &&
      !verifiedSourceIds.has(incoming.source_id)
        ? mergePendingSource(previous, incoming)
        : incoming;
    if (!previous || canonical(previous) !== canonical(source)) {
      sourceWrites.push(source);
      sources.set(source.source_id, source);
    }
  }

  const measurementWrites: Measurement[] = [];
  for (const measurement of incomingMeasurements) {
    const previous = existingMeasurements.get(measurement.measurement_id);
    if (previous) {
      if (canonical(previous) !== canonical(measurement)) {
        throw new Error(
          `Measurement ${measurement.measurement_id} already exists with different values; history was left unchanged.`,
        );
      }
      continue;
    }
    if (!sources.has(measurement.source_id)) {
      throw new Error(
        `Measurement ${measurement.measurement_id} references unknown source ${measurement.source_id}.`,
      );
    }
    measurementWrites.push(measurement);
  }

  const allMeasurements = [...snapshot.measurements, ...measurementWrites];
  const previousLatest = latestArsenic(snapshot.measurements);
  const currentLatest = latestArsenic(allMeasurements);
  const priorPending = latestArsenic(snapshot.measurements, "pending_review");
  const currentPending = latestArsenic(allMeasurements, "pending_review");
  const priorPendingRisk = pendingElevatedSources(
    snapshot.measurements,
    previousLatest,
    settings.threshold,
  );
  const currentPendingRisk = pendingElevatedSources(
    allMeasurements,
    currentLatest,
    settings.threshold,
  );
  const alternativeCandidates: Alternative[] = [];
  for (const source of sources.values()) {
    const measurement = currentLatest.get(source.source_id);
    if (
      !canShare(source) ||
      !hasRoutingCoordinates(source) ||
      currentPendingRisk.has(source.source_id) ||
      !measurement ||
      !isLowerArsenicEvidence(measurement, settings.threshold)
    )
      continue;
    alternativeCandidates.push({ source, measurement, distance_m: 0 });
  }
  const changedSources = new Set(
    sourceWrites.map((source) => source.source_id),
  );
  for (const sourceId of measuredSourceIds) {
    const oldVerified = previousLatest.get(sourceId);
    const newVerified = currentLatest.get(sourceId);
    if (
      measurementChanged(oldVerified, newVerified) ||
      measurementChanged(
        priorPendingRisk.get(sourceId),
        currentPendingRisk.get(sourceId),
      ) ||
      ((!oldVerified || !newVerified) &&
        measurementChanged(
          priorPending.get(sourceId),
          currentPending.get(sourceId),
        ))
    ) {
      changedSources.add(sourceId);
    }
  }

  const affectedPlans = snapshot.plans.filter(
    (plan) =>
      changedSources.has(plan.candidate_source_id) &&
      plan.status !== "suspended",
  );
  const changedPlans = new Map<string, InterventionPlan>();
  const replacements: InterventionPlan[] = [];
  const suspendedPlanIds: string[] = [];
  const suspendedCountBySource = new Map<string, number>();
  const noAlternativeCountBySource = new Map<string, number>();
  const taskWrites = new Map<string, VerificationTask>();
  const alternativesByOrigin = new Map<string, Alternative[]>();

  for (const plan of affectedPlans) {
    const sourceId = plan.candidate_source_id;
    const source = sources.get(sourceId);
    const verified = currentLatest.get(sourceId);
    const pendingRisk = currentPendingRisk.get(sourceId);
    const elevated =
      verified !== undefined && verified.normalized_ug_l > settings.threshold;
    const shareable = source !== undefined && canShare(source);
    const currentEvidence =
      verified !== undefined &&
      isLowerArsenicEvidence(verified, settings.threshold);
    const sourceCanRoute =
      source !== undefined && hasRoutingCoordinates(source);
    const demandOrigin = sources.get(plan.demand_location_id);
    const canRecheckDistance =
      demandOrigin !== undefined && hasRoutingCoordinates(demandOrigin);
    const refreshedDistance =
      source && demandOrigin && canRecheckDistance
        ? distanceMeters(demandOrigin, source)
        : plan.distance_m;
    const withinRadius =
      !canRecheckDistance ||
      (source !== undefined &&
        demandOrigin !== undefined &&
        source.country === demandOrigin.country &&
        refreshedDistance <= settings.radius);

    if (
      shareable &&
      sourceCanRoute &&
      currentEvidence &&
      !pendingRisk &&
      withinRadius
    ) {
      const updated: InterventionPlan = {
        ...plan,
        supporting_measurement_id: verified.measurement_id,
        distance_m: refreshedDistance,
        access_verified: true,
        status: "recalculated",
        last_reviewed: reviewedAt,
      };
      if (!samePlan(plan, updated)) changedPlans.set(plan.plan_id, updated);
      continue;
    }

    const suspended: InterventionPlan = {
      ...plan,
      access_verified: false,
      status: "suspended",
      last_reviewed: reviewedAt,
    };
    changedPlans.set(plan.plan_id, suspended);
    suspendedPlanIds.push(plan.plan_id);
    suspendedCountBySource.set(
      sourceId,
      (suspendedCountBySource.get(sourceId) ?? 0) + 1,
    );

    let alternatives = alternativesByOrigin.get(plan.demand_location_id);
    if (!alternatives) {
      alternatives =
        demandOrigin && hasRoutingCoordinates(demandOrigin)
          ? alternativeCandidates
              .filter(
                (candidate) =>
                  candidate.source.source_id !== demandOrigin.source_id &&
                  candidate.source.country === demandOrigin.country,
              )
              .map((candidate) => ({
                ...candidate,
                distance_m: distanceMeters(demandOrigin, candidate.source),
              }))
              .filter((candidate) => candidate.distance_m <= settings.radius)
              .sort(
                (a, b) =>
                  a.distance_m - b.distance_m ||
                  a.source.source_id.localeCompare(b.source.source_id),
              )
          : [];
      alternativesByOrigin.set(plan.demand_location_id, alternatives);
    }
    const alternative = alternatives[0];
    if (alternative) {
      const replacement: InterventionPlan = {
        ...plan,
        plan_id: `${plan.plan_id}::replacement::${alternative.source.source_id}::${alternative.measurement.measurement_id}`,
        candidate_source_id: alternative.source.source_id,
        supporting_measurement_id: alternative.measurement.measurement_id,
        distance_m: alternative.distance_m,
        access_verified: true,
        // It is a candidate for follow-up, not an approved household plan yet.
        status: "pending",
        last_reviewed: reviewedAt,
      };
      if (!existingPlans.has(replacement.plan_id)) {
        changedPlans.set(replacement.plan_id, replacement);
        replacements.push(replacement);
      }
    } else {
      noAlternativeCountBySource.set(
        sourceId,
        (noAlternativeCountBySource.get(sourceId) ?? 0) + 1,
      );
    }
  }

  // One site visit can verify a shared backup for multiple households.
  const visits = new Map<string, InterventionPlan[]>();
  for (const proposal of replacements) {
    const key = proposal.supporting_measurement_id;
    const group = visits.get(key) ?? [];
    group.push(proposal);
    visits.set(key, group);
  }
  for (const group of visits.values()) {
    addVerificationTask(
      taskWrites,
      existingTasks,
      group[0].candidate_source_id,
      "verify_alternative",
      canonical(group.map((plan) => plan.plan_id).sort()),
      2,
      group.length,
    );
  }

  // Queue one task for a crossing, a new source's initial high result, or an
  // already-high source that still has current plans to suspend. Repeated elevated
  // seasonal samples without dependent plans do not create a new task each time.
  for (const sourceId of changedSources) {
    const verified = currentLatest.get(sourceId);
    const elevated =
      verified !== undefined && verified.normalized_ug_l > settings.threshold;
    const previousVerified = previousLatest.get(sourceId);
    const pendingRisk = currentPendingRisk.get(sourceId);
    const pendingReading = currentPending.get(sourceId);
    const suspendedCount = suspendedCountBySource.get(sourceId) ?? 0;
    const thresholdCrossing =
      elevated &&
      (!previousVerified ||
        previousVerified.normalized_ug_l <= settings.threshold);
    const isNewSource = !existingSources.has(sourceId);
    if (
      elevated &&
      verified &&
      (thresholdCrossing || isNewSource || suspendedCount > 0)
    ) {
      addVerificationTask(
        taskWrites,
        existingTasks,
        sourceId,
        "threshold_exceeded",
        verified.measurement_id,
        1,
        suspendedCountBySource.get(sourceId) ?? 0,
      );
    } else if (pendingRisk) {
      addVerificationTask(
        taskWrites,
        existingTasks,
        sourceId,
        "stale_test",
        pendingRisk.measurement_id,
        2,
        suspendedCountBySource.get(sourceId) ?? 0,
      );
    } else if (!verified && (pendingReading || suspendedCount > 0)) {
      addVerificationTask(
        taskWrites,
        existingTasks,
        sourceId,
        "stale_test",
        pendingReading?.measurement_id ?? "no-verified-reading",
        2,
        suspendedCount,
      );
    } else if (
      verified &&
      suspendedCount > 0 &&
      !isLowerArsenicEvidence(verified, settings.threshold)
    ) {
      addVerificationTask(
        taskWrites,
        existingTasks,
        sourceId,
        "stale_test",
        verified.measurement_id,
        2,
        suspendedCount,
      );
    }
    const source = sources.get(sourceId);
    if (suspendedCount > 0 && (!source || !canShare(source))) {
      const accessState = source
        ? `${source.ownership}:${source.sharing_status}:${source.operational_status}:${source.source_type}`
        : "source-unavailable";
      addVerificationTask(
        taskWrites,
        existingTasks,
        sourceId,
        "missing_permission",
        accessState,
        2,
        suspendedCount,
      );
    }
  }

  for (const [sourceId, count] of noAlternativeCountBySource) {
    const verified = currentLatest.get(sourceId);
    const pendingRisk = currentPendingRisk.get(sourceId);
    const issueId =
      verified?.measurement_id ?? pendingRisk?.measurement_id ?? "unavailable";
    addVerificationTask(
      taskWrites,
      existingTasks,
      sourceId,
      "no_alternative",
      issueId,
      3,
      count,
    );
  }

  const planWrites = [...changedPlans.values()];
  const taskRows = [...taskWrites.values()];
  const report: InvalidationReport = {
    suspended_plan_ids: suspendedPlanIds,
    replacements,
    tasks: taskRows,
    elapsed_ms: performance.now() - planningStarted,
  };

  return {
    sources: sourceWrites,
    measurements: measurementWrites,
    plans: planWrites,
    tasks: taskRows,
    report,
  };
}

/** Appends a batch and all derived invalidations in one Dexie transaction. */
export async function applyBatch(
  batch: Batch,
  settings: Settings,
): Promise<InvalidationReport> {
  const started = performance.now();
  return db.transaction(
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
      const result = planBatch(batch, settings, {
        sources,
        measurements,
        plans,
        tasks,
      });
      if (result.sources.length) await db.waterSources.bulkPut(result.sources);
      if (result.measurements.length)
        await db.measurements.bulkPut(result.measurements);
      if (result.plans.length) await db.interventionPlans.bulkPut(result.plans);
      if (result.tasks.length) await db.verificationTasks.bulkPut(result.tasks);
      result.report.elapsed_ms = performance.now() - started;
      return result.report;
    },
  );
}
