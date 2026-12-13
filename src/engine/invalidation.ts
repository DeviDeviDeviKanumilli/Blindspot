import { db } from "../db/aquiferDb.ts";
import type {
  Batch,
  InvalidationReport,
  InterventionPlan,
  Measurement,
  PlanHistoryEntry,
  Settings,
  VerificationReason,
  VerificationTask,
  WaterSource,
} from "../types/aquifer.ts";
import {
  accessible,
  classifyAtThreshold,
  distanceMeters,
  evaluateEvidence,
  findAlternatives,
  freshnessDaysFrom,
  hasCoordinates,
  hasRoutingCoordinates,
  isDemoSource,
  isHistoricalSource,
  isLeftCensored,
  isLowerArsenicEvidence,
  stale,
  type SourceEvidence,
} from "./spatial.ts";

export interface InvalidationSnapshot {
  sources: readonly WaterSource[];
  measurements: readonly Measurement[];
  plans: readonly InterventionPlan[];
  tasks: readonly VerificationTask[];
}

export interface BatchPlan {
  sources: WaterSource[];
  measurements: Measurement[];
  plans: InterventionPlan[];
  tasks: VerificationTask[];
  report: InvalidationReport;
}

export interface PlanOptions {
  now?: number;
  reviewedAt?: string;
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "undefined";
}

/**
 * Semantic fingerprint for detecting identical repeated measurement imports even
 * when an importer supplies a fresh random measurement_id.
 * Includes `sample_event_id` so legitimately independent sampling events (e.g. two
 * distinct QA/duplicate bottles collected on the same date) are preserved rather
 * than collapsed as duplicate imports. Reporting qualifiers and detection limits
 * distinguish observations that have the same normalized number.
 */
export function measurementFingerprint(m: Measurement): string {
  const censored = isLeftCensored(m);
  const qualifier = m.qualifier || (censored ? "<" : "=");
  return JSON.stringify([
    m.source_id,
    m.analyte.trim().toLowerCase(),
    m.collection_date.trim(),
    m.normalized_ug_l,
    m.value,
    m.original_unit.trim(),
    qualifier,
    censored,
    m.detection_limit_ug_l ?? null,
    m.method,
    m.verification_status,
    m.sample_event_id?.trim() ?? "",
  ]);
}

function uniqueRows<T extends { source_id: string } | { measurement_id: string }>(
  rows: readonly T[],
  idField: "source_id" | "measurement_id",
  kind: string,
): T[] {
  const byId = new Map<string, T>();
  for (const row of rows) {
    const id = (row as Record<string, string>)[idField];
    if (!id || !id.trim()) {
      throw new Error(`${kind} rows must have a non-empty ${idField}.`);
    }
    const previous = byId.get(id);
    if (previous && canonical(previous) !== canonical(row)) {
      throw new Error(`Batch contains conflicting ${kind} rows for ${id}.`);
    }
    byId.set(id, row);
  }
  return [...byId.values()];
}

export function deterministicTaskId(
  sourceId: string,
  reason: VerificationReason,
  evidenceId: string,
): string {
  return `verify:${encodeURIComponent(sourceId)}:${reason}:${encodeURIComponent(evidenceId)}`;
}

function addTask(
  pending: Map<string, VerificationTask>,
  existing: ReadonlyMap<string, VerificationTask>,
  sourceId: string,
  reason: VerificationReason,
  evidenceId: string,
  priority: number,
  affectedPlansCount: number,
  detail?: string,
  dataScope?: "operational" | "demo",
): void {
  const task_id = deterministicTaskId(sourceId, reason, evidenceId);
  const previous = pending.get(task_id) ?? existing.get(task_id);
  // Completed tasks remain historical records and are never silently reopened by replay.
  if (previous?.status === "completed") return;
  const task: VerificationTask = {
    task_id,
    source_id: sourceId,
    reason,
    priority: previous ? Math.min(previous.priority, priority) : priority,
    affected_plans_count: Math.max(
      previous?.affected_plans_count ?? 0,
      affectedPlansCount,
    ),
    status: "open",
    evidence_id: evidenceId,
    ...(previous?.visits ? {visits:previous.visits} : {}),
    ...(detail ? { detail } : previous?.detail ? { detail: previous.detail } : {}),
    ...(dataScope ? { data_scope: dataScope } : {}),
  };
  if (!previous || canonical(previous) !== canonical(task)) {
    pending.set(task_id, task);
  }
}

function mergeSourceMetadata(
  existing: WaterSource,
  incoming: WaterSource,
  isVerifiedBatchForSource: boolean,
): WaterSource {
  // Never silently merge records whose coordinates diverge significantly (> 1 m).
  if (
    hasCoordinates(existing) &&
    hasCoordinates(incoming) &&
    distanceMeters(existing, incoming) > 1
  ) {
    throw new Error(
      `Coordinates differ by more than 1 m for ${incoming.source_id}. Check well ID or use a distinct dataset namespace.`,
    );
  }

  // Never allow a less-complete import to erase previously established metadata.
  const incomingIsDemo = isDemoSource(incoming);
  const existingIsDemo = isDemoSource(existing);
  if (incomingIsDemo !== existingIsDemo) {
    throw new Error(
      `Cannot mix demo and non-demo records under source_id ${incoming.source_id}.`,
    );
  }

  const keepPrecision =
    !incoming.location_precision ||
    incoming.location_precision === "unknown" ||
    (!hasRoutingCoordinates(incoming, incomingIsDemo) &&
      hasRoutingCoordinates(existing, existingIsDemo));

  const merged: WaterSource = {
    ...existing,
    ...incoming,
    external_id: incoming.external_id || existing.external_id,
    country:
      !incoming.country || incoming.country === "unknown"
        ? existing.country
        : incoming.country,
    latitude: hasCoordinates(incoming) ? incoming.latitude : existing.latitude,
    longitude: hasCoordinates(incoming) ? incoming.longitude : existing.longitude,
    location_precision: keepPrecision
      ? existing.location_precision
      : incoming.location_precision,
    // Pending uploads never silently overwrite confirmed source classification.
    source_type: isVerifiedBatchForSource
      ? incoming.source_type
      : existing.source_type,
    ownership:
      incoming.ownership === "unknown" ? existing.ownership : incoming.ownership,
    sharing_status:
      incoming.sharing_status === "unknown"
        ? existing.sharing_status
        : incoming.sharing_status,
    operational_status:
      incoming.operational_status === "unknown"
        ? existing.operational_status
        : incoming.operational_status,
    preferred_language:
      !incoming.preferred_language ||
      incoming.preferred_language === "unknown" ||
      incoming.preferred_language === "und"
        ? existing.preferred_language
        : incoming.preferred_language,
  };
  const ns = incoming.namespace ?? existing.namespace;
  if (ns !== undefined) merged.namespace = ns;
  else delete merged.namespace;
  const prov = incoming.provenance ?? existing.provenance;
  if (prov !== undefined) merged.provenance = prov;
  else delete merged.provenance;
  const scope = existing.data_scope ?? incoming.data_scope;
  if (scope !== undefined) merged.data_scope = scope;
  else delete merged.data_scope;
  return merged;
}

function appendHistory(
  plan: InterventionPlan,
  entry: PlanHistoryEntry,
): PlanHistoryEntry[] {
  const existing = plan.status_history ?? [
    {
      status: plan.status,
      at: plan.last_reviewed,
      measurement_id: plan.supporting_measurement_id,
    },
  ];
  return [...existing, entry];
}

function isPlanDemo(
  plan: InterventionPlan,
  sources: ReadonlyMap<string, WaterSource>,
): boolean {
  if (plan.data_scope === "demo") return true;
  if (
    plan.plan_id.startsWith("DEMO-") ||
    plan.demand_location_id.startsWith("DEMO-") ||
    plan.candidate_source_id.startsWith("DEMO-")
  ) {
    return true;
  }
  const candidate = sources.get(plan.candidate_source_id);
  const demand = sources.get(plan.demand_location_id);
  return (
    (candidate !== undefined && isDemoSource(candidate)) ||
    (demand !== undefined && isDemoSource(demand))
  );
}

interface PlanEvaluationResult {
  changedPlans: Map<string, InterventionPlan>;
  replacements: InterventionPlan[];
  suspendedPlanIds: string[];
  suspendedCountBySource: Map<string, number>;
  taskWrites: Map<string, VerificationTask>;
}

function evaluatePlansAgainstState(
  targetPlans: readonly InterventionPlan[],
  sources: ReadonlyMap<string, WaterSource>,
  evidence: ReadonlyMap<string, SourceEvidence>,
  existingPlans: ReadonlyMap<string, InterventionPlan>,
  existingTasks: ReadonlyMap<string, VerificationTask>,
  settings: Settings,
  now: number,
  reviewedAt: string,
): PlanEvaluationResult {
  const changedPlans = new Map<string, InterventionPlan>();
  const replacements: InterventionPlan[] = [];
  const suspendedPlanIds: string[] = [];
  const suspendedCountBySource = new Map<string, number>();
  const noAlternativeBySource = new Map<
    string,
    { count: number; evidenceId: string; scope: "operational" | "demo" }
  >();
  const taskWrites = new Map<string, VerificationTask>();
  const allSourcesList = [...sources.values()];
  const freshnessDays = freshnessDaysFrom(settings);

  for (const plan of targetPlans) {
    // Previously suspended plans NEVER reactivate silently.
    if (plan.status === "suspended") continue;

    const demoMode = isPlanDemo(plan, sources);
    const scope: "operational" | "demo" = demoMode ? "demo" : "operational";
    const sourceId = plan.candidate_source_id;
    const candidate = sources.get(sourceId);
    const demand = sources.get(plan.demand_location_id);
    const ev = evidence.get(sourceId);

    // 1. Check demand-origin coordinates (missing or approximate coordinates cannot validate routing).
    const demandCanRoute =
      demand !== undefined && hasRoutingCoordinates(demand, demoMode);
    if (!demandCanRoute) {
      const reason =
        "Demand origin is missing or lacks verified routing coordinates";
      const suspended: InterventionPlan = {
        ...plan,
        previous_supporting_measurement_id: plan.supporting_measurement_id,
        access_verified: false,
        geographical_status: "unresolved",
        status: "suspended",
        suspension_reason: reason,
        status_history: appendHistory(plan, {
          status: "suspended",
          at: reviewedAt,
          reason,
          measurement_id: plan.supporting_measurement_id,
        }),
        last_reviewed: reviewedAt,
        data_scope: scope,
      };
      changedPlans.set(plan.plan_id, suspended);
      suspendedPlanIds.push(plan.plan_id);
      suspendedCountBySource.set(
        sourceId,
        (suspendedCountBySource.get(sourceId) ?? 0) + 1,
      );
      addTask(
        taskWrites,
        existingTasks,
        plan.demand_location_id,
        "unresolved_location",
        plan.plan_id,
        1,
        1,
        reason,
        scope,
      );
      continue;
    }

    // 2. Check candidate source existence, scope isolation, accessibility, routing, and distance.
    const scopeValid =
      candidate !== undefined &&
      isDemoSource(candidate) === demoMode &&
      (demoMode || !isHistoricalSource(candidate));
    const candidateShareable = candidate !== undefined && accessible(candidate);
    const candidateCanRoute =
      candidate !== undefined && hasRoutingCoordinates(candidate, demoMode);
    const sameCountry =
      candidate !== undefined &&
      candidate.country === demand.country &&
      (demoMode || candidate.country !== "unknown");
    const refreshedDistance =
      candidate && candidateCanRoute
        ? distanceMeters(demand, candidate)
        : Infinity;
    const withinRadius = sameCountry && refreshedDistance <= settings.radius;
    const evidenceValid = isLowerArsenicEvidence(ev, settings, now);

    if (
      scopeValid &&
      candidateShareable &&
      candidateCanRoute &&
      withinRadius &&
      evidenceValid &&
      ev?.verified
    ) {
      const updated: InterventionPlan = {
        ...plan,
        supporting_measurement_id: ev.verified.measurement_id,
        distance_m: refreshedDistance,
        geographical_status: "verified",
        // Pending plans stay pending until explicitly approved by a fieldworker.
        status: plan.status === "pending" ? "pending" : plan.status,
        access_verified: plan.status === "pending" ? false : plan.access_verified,
        last_reviewed:
          plan.supporting_measurement_id !== ev.verified.measurement_id ||
          Math.abs(plan.distance_m - refreshedDistance) > 0.01
            ? reviewedAt
            : plan.last_reviewed,
        data_scope: scope,
      };
      if (canonical(plan) !== canonical(updated)) {
        changedPlans.set(plan.plan_id, updated);
      }
      continue;
    }

    // Determine explicit suspension reason.
    let suspensionReason = "Supporting evidence or access no longer valid";
    let taskReason: VerificationReason = "stale_test";
    let evidenceId =
      ev?.conflictingElevated?.measurement_id ??
      ev?.verified?.measurement_id ??
      ev?.pending?.measurement_id ??
      plan.supporting_measurement_id;
    const verifiedClassification = ev?.verified
      ? classifyAtThreshold(ev.verified, settings.threshold)
      : undefined;

    if (ev?.conflictingElevated) {
      suspensionReason =
        ev.conflictReason ??
        `Conflicting elevated reading (${ev.conflictingElevated.normalized_ug_l} µg/L)`;
      taskReason = "conflicting_evidence";
    } else if (ev?.hasConflict) {
      suspensionReason =
        ev.conflictReason ?? "Equal-authority conflicting measurements require review";
      taskReason = "conflicting_evidence";
    } else if (ev?.verified && verifiedClassification === "exceeds") {
      suspensionReason = `Verified arsenic (${ev.verified.normalized_ug_l} µg/L) exceeds ${settings.threshold} µg/L threshold`;
      taskReason = "threshold_exceeded";
    } else if (verifiedClassification === "indeterminate") {
      suspensionReason = `Supporting measurement cannot establish arsenic at or below ${settings.threshold} µg/L`;
    } else if (
      !ev?.verified ||
      stale(ev.verified.collection_date, now, freshnessDays)
    ) {
      suspensionReason = `Supporting test is missing, undated, or older than ${freshnessDays} days`;
      taskReason = "stale_test";
    } else if (!candidateShareable || !scopeValid) {
      suspensionReason = "Candidate source access, ownership, or operational status changed";
      taskReason = "missing_permission";
      evidenceId = candidate
        ? `${candidate.ownership}:${candidate.sharing_status}:${candidate.operational_status}:${candidate.source_type}`
        : "source-missing";
    } else if (!candidateCanRoute || !withinRadius) {
      suspensionReason = `Candidate source is outside ${settings.radius} m radius or lacks routing coordinates`;
      taskReason = "unresolved_location";
      evidenceId = `radius:${settings.radius}`;
    }

    const suspended: InterventionPlan = {
      ...plan,
      previous_supporting_measurement_id: plan.supporting_measurement_id,
      access_verified: false,
      geographical_status: candidateCanRoute ? "verified" : "unresolved",
      status: "suspended",
      suspension_reason: suspensionReason,
      status_history: appendHistory(plan, {
        status: "suspended",
        at: reviewedAt,
        reason: suspensionReason,
        measurement_id: evidenceId,
      }),
      last_reviewed: reviewedAt,
      data_scope: scope,
    };
    changedPlans.set(plan.plan_id, suspended);
    suspendedPlanIds.push(plan.plan_id);
    const nextSuspendedCount = (suspendedCountBySource.get(sourceId) ?? 0) + 1;
    suspendedCountBySource.set(sourceId, nextSuspendedCount);

    addTask(
      taskWrites,
      existingTasks,
      sourceId,
      taskReason,
      evidenceId,
      1,
      nextSuspendedCount,
      suspensionReason,
      scope,
    );

    // Search for eligible replacement alternatives (strictly pending verification!).
    const alternatives = findAlternatives(
      demand,
      allSourcesList,
      evidence,
      settings,
      {
        now,
        excludeSourceId: sourceId,
        allowDemo: demoMode,
      },
    );
    const alternative = alternatives[0];
    if (alternative) {
      const replacementId = `${plan.plan_id}::replacement::${alternative.source.source_id}::${alternative.measurement.measurement_id}`;
      if (!existingPlans.has(replacementId) && !changedPlans.has(replacementId)) {
        const replacement: InterventionPlan = {
          plan_id: replacementId,
          demand_location_id: plan.demand_location_id,
          candidate_source_id: alternative.source.source_id,
          supporting_measurement_id: alternative.measurement.measurement_id,
          previous_supporting_measurement_id: plan.supporting_measurement_id,
          distance_m: alternative.distance_m,
          // Replacements NEVER auto-authorize; fieldworker must verify access and approve.
          access_verified: false,
          geographical_status: "verified",
          status: "pending",
          status_history: [
            {
              status: "pending",
              at: reviewedAt,
              reason: `Proposed replacement after ${plan.plan_id} was suspended`,
              measurement_id: alternative.measurement.measurement_id,
            },
          ],
          last_reviewed: reviewedAt,
          data_scope: scope,
        };
        changedPlans.set(replacementId, replacement);
        replacements.push(replacement);
        addTask(
          taskWrites,
          existingTasks,
          alternative.source.source_id,
          "missing_permission",
          `replacement:${plan.plan_id}:${alternative.measurement.measurement_id}`,
          2,
          1,
          `Verify access and confirm replacement candidate for ${plan.demand_location_id}`,
          scope,
        );
      }
    } else {
      const prev = noAlternativeBySource.get(sourceId);
      noAlternativeBySource.set(sourceId, {
        count: (prev?.count ?? 0) + 1,
        evidenceId,
        scope,
      });
    }
  }

  for (const [sourceId, info] of noAlternativeBySource) {
    addTask(
      taskWrites,
      existingTasks,
      sourceId,
      "no_alternative",
      `${info.evidenceId}:r${settings.radius}:t${settings.threshold}`,
      2,
      info.count,
      `No eligible verified alternative within ${settings.radius} m at ≤ ${settings.threshold} µg/L`,
      info.scope,
    );
  }

  return {
    changedPlans,
    replacements,
    suspendedPlanIds,
    suspendedCountBySource,
    taskWrites,
  };
}

/**
 * Pure computation of an ingestion batch's effects against an in-memory snapshot.
 * Does not touch IndexedDB; returns minimal transactional deltas and a structured report.
 */
export function planBatch(
  batch: Batch,
  settings: Settings,
  snapshot: InvalidationSnapshot,
  options: PlanOptions = {},
): BatchPlan {
  const started = performance.now();
  const now = options.now ?? Date.now();
  const reviewedAt = options.reviewedAt ?? new Date(now).toISOString();

  const incomingSources = uniqueRows(batch.sources, "source_id", "source");
  const incomingMeasurements = uniqueRows(
    batch.measurements,
    "measurement_id",
    "measurement",
  );

  const existingSources = new Map(
    snapshot.sources.map((s) => [s.source_id, s]),
  );
  const existingMeasurementsById = new Map(
    snapshot.measurements.map((m) => [m.measurement_id, m]),
  );
  const existingFingerprints = new Set(
    snapshot.measurements.map(measurementFingerprint),
  );
  const existingPlans = new Map(snapshot.plans.map((p) => [p.plan_id, p]));
  const existingTasks = new Map(snapshot.tasks.map((t) => [t.task_id, t]));

  const verifiedIncomingSources = new Set(
    incomingMeasurements
      .filter((m) => m.verification_status === "verified")
      .map((m) => m.source_id),
  );

  const sources = new Map(existingSources);
  const sourceWrites: WaterSource[] = [];
  const changedSources = new Set<string>();

  for (const incoming of incomingSources) {
    const previous = existingSources.get(incoming.source_id);
    const merged = previous
      ? mergeSourceMetadata(
          previous,
          incoming,
          verifiedIncomingSources.has(incoming.source_id),
        )
      : incoming;
    if (!previous || canonical(previous) !== canonical(merged)) {
      sourceWrites.push(merged);
      sources.set(merged.source_id, merged);
      changedSources.add(merged.source_id);
    }
  }

  const measurementWrites: Measurement[] = [];
  const incomingFingerprints = new Set<string>();
  for (const m of incomingMeasurements) {
    const prevById = existingMeasurementsById.get(m.measurement_id);
    if (prevById) {
      // The local receipt time is not part of the measurement identity.
      const { imported_at: previousTime, ...stored } = prevById;
      const { imported_at: incomingTime, ...incoming } = m;
      if (canonical(stored) !== canonical(incoming)) {
        throw new Error(
          `Measurement ${m.measurement_id} already exists with different values; history was left unchanged.`,
        );
      }
      continue;
    }
    if (!sources.has(m.source_id)) {
      throw new Error(
        `Measurement ${m.measurement_id} references unknown source ${m.source_id}.`,
      );
    }
    const fp = measurementFingerprint(m);
    if (existingFingerprints.has(fp) || incomingFingerprints.has(fp)) {
      // Idempotent duplicate detection: skip identical measurement content.
      continue;
    }
    incomingFingerprints.add(fp);
    measurementWrites.push(m);
    changedSources.add(m.source_id);
  }

  const allMeasurements = [...snapshot.measurements, ...measurementWrites];
  const previousEvidence = evaluateEvidence(
    snapshot.measurements,
    settings.threshold,
    now,
  );
  const currentEvidence = evaluateEvidence(
    allMeasurements,
    settings.threshold,
    now,
  );

  // Reevaluate any non-suspended plan whose candidate OR demand source changed.
  const affectedPlans = snapshot.plans.filter(
    (p) =>
      p.status !== "suspended" &&
      (changedSources.has(p.candidate_source_id) ||
        changedSources.has(p.demand_location_id)),
  );

  const evalResult = evaluatePlansAgainstState(
    affectedPlans,
    sources,
    currentEvidence,
    existingPlans,
    existingTasks,
    settings,
    now,
    reviewedAt,
  );

  // Generate verification tasks for changed sources that have new exceedances,
  // pending readings, conflicts, or quarantined future dates (even when 0 plans depend on them).
  const freshnessDays = freshnessDaysFrom(settings);
  for (const sourceId of changedSources) {
    const src = sources.get(sourceId);
    const scope: "operational" | "demo" =
      src && isDemoSource(src) ? "demo" : "operational";
    const ev = currentEvidence.get(sourceId);
    const prevEv = previousEvidence.get(sourceId);
    const suspendedCount = evalResult.suspendedCountBySource.get(sourceId) ?? 0;

    if (!ev) continue;

    if (ev.quarantined.length > 0) {
      const latestQuarantined = ev.quarantined[ev.quarantined.length - 1];
      addTask(
        evalResult.taskWrites,
        existingTasks,
        sourceId,
        "stale_test",
        `future:${latestQuarantined.measurement_id}`,
        2,
        suspendedCount,
        `Quarantined future-dated measurement (${latestQuarantined.collection_date}) requires date verification`,
        scope,
      );
    }

    const verifiedClassification = ev.verified
      ? classifyAtThreshold(ev.verified, settings.threshold)
      : undefined;
    if (ev.conflictingElevated) {
      addTask(
        evalResult.taskWrites,
        existingTasks,
        sourceId,
        "conflicting_evidence",
        ev.conflictingElevated.measurement_id,
        suspendedCount > 0 ? 1 : 2,
        suspendedCount,
        ev.conflictReason,
        scope,
      );
    } else if (ev.hasConflict && ev.verified) {
      addTask(
        evalResult.taskWrites,
        existingTasks,
        sourceId,
        "conflicting_evidence",
        ev.verified.measurement_id,
        suspendedCount > 0 ? 1 : 2,
        suspendedCount,
        ev.conflictReason,
        scope,
      );
    } else if (ev.verified && verifiedClassification === "exceeds") {
      const prevExceeded =
        prevEv?.verified !== undefined &&
        classifyAtThreshold(prevEv.verified, settings.threshold) === "exceeds";
      const isNewEvidence =
        prevEv?.verified?.measurement_id !== ev.verified.measurement_id;
      if (!prevExceeded || isNewEvidence || suspendedCount > 0) {
        addTask(
          evalResult.taskWrites,
          existingTasks,
          sourceId,
          "threshold_exceeded",
          ev.verified.measurement_id,
          suspendedCount > 0 ? 1 : 2,
          suspendedCount,
          `Verified reading (${ev.verified.normalized_ug_l} µg/L) exceeds ${settings.threshold} µg/L`,
          scope,
        );
      }
    } else if (
      ev.verified &&
      verifiedClassification === "indeterminate" &&
      prevEv?.verified?.measurement_id !== ev.verified.measurement_id
    ) {
      addTask(
        evalResult.taskWrites,
        existingTasks,
        sourceId,
        "stale_test",
        ev.verified.measurement_id,
        suspendedCount > 0 ? 1 : 2,
        suspendedCount,
        `Measurement cannot establish arsenic at or below ${settings.threshold} µg/L; retest with an adequate reporting limit`,
        scope,
      );
    } else if (ev.pending) {
      const isNewPending =
        prevEv?.pending?.measurement_id !== ev.pending.measurement_id;
      if (isNewPending) {
        const classification = classifyAtThreshold(ev.pending, settings.threshold);
        addTask(
          evalResult.taskWrites,
          existingTasks,
          sourceId,
          classification === "exceeds"
            ? "threshold_exceeded"
            : classification === "indeterminate" ||
                stale(ev.pending.collection_date, now, freshnessDays)
              ? "stale_test"
              : "missing_permission",
          ev.pending.measurement_id,
          suspendedCount > 0 ? 1 : 2,
          suspendedCount,
          classification === "exceeds"
            ? `Unverified reading (${ev.pending.normalized_ug_l} µg/L) exceeds ${settings.threshold} µg/L; verify before acting`
            : classification === "indeterminate"
              ? `Unverified measurement cannot establish arsenic at or below ${settings.threshold} µg/L`
              : `Pending measurement (${ev.pending.normalized_ug_l} µg/L) awaits verification`,
          scope,
        );
      }
    }
  }

  const planWrites = [...evalResult.changedPlans.values()];
  const taskRows = [...evalResult.taskWrites.values()];

  return {
    sources: sourceWrites,
    measurements: measurementWrites,
    plans: planWrites,
    tasks: taskRows,
    report: {
      suspended_plan_ids: evalResult.suspendedPlanIds,
      replacements: evalResult.replacements,
      tasks: taskRows,
      elapsed_ms: performance.now() - started,
    },
  };
}

/**
 * Pure reevaluation of all non-suspended intervention plans when policy settings
 * (threshold, search radius, freshness_days) change or time advances.
 */
export function planReevaluation(
  settings: Settings,
  snapshot: InvalidationSnapshot,
  options: PlanOptions = {},
): BatchPlan {
  const started = performance.now();
  const now = options.now ?? Date.now();
  const reviewedAt = options.reviewedAt ?? new Date(now).toISOString();

  const sources = new Map(snapshot.sources.map((s) => [s.source_id, s]));
  const existingPlans = new Map(snapshot.plans.map((p) => [p.plan_id, p]));
  const existingTasks = new Map(snapshot.tasks.map((t) => [t.task_id, t]));
  const currentEvidence = evaluateEvidence(
    snapshot.measurements,
    settings.threshold,
    now,
  );

  const nonSuspended = snapshot.plans.filter((p) => p.status !== "suspended");
  const evalResult = evaluatePlansAgainstState(
    nonSuspended,
    sources,
    currentEvidence,
    existingPlans,
    existingTasks,
    settings,
    now,
    reviewedAt,
  );

  const planWrites = [...evalResult.changedPlans.values()];
  const taskRows = [...evalResult.taskWrites.values()];

  return {
    sources: [],
    measurements: [],
    plans: planWrites,
    tasks: taskRows,
    report: {
      suspended_plan_ids: evalResult.suspendedPlanIds,
      replacements: evalResult.replacements,
      tasks: taskRows,
      elapsed_ms: performance.now() - started,
    },
  };
}

/**
 * Applies a batch and all derived invalidations atomically in a single Dexie transaction.
 * If any validation or write fails, IndexedDB rolls back all tables cleanly.
 */
export async function applyBatch(
  batch: Batch,
  settings: Settings,
  options: PlanOptions = {},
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
      const result = planBatch(
        batch,
        settings,
        { sources, measurements, plans, tasks },
        options,
      );
      if (result.sources.length) await db.waterSources.bulkPut(result.sources);
      if (result.measurements.length) {
        await db.measurements.bulkPut(result.measurements);
      }
      if (result.plans.length) await db.interventionPlans.bulkPut(result.plans);
      if (result.tasks.length) await db.verificationTasks.bulkPut(result.tasks);
      result.report.elapsed_ms = performance.now() - started;
      return result.report;
    },
  );
}

/**
 * Determines whether automatic freshness reassessment should run based on
 * UTC calendar day rollover or elapsed wall-clock interval.
 */
export function needsFreshnessReassessment(
  lastCheckedMs: number | null,
  nowMs = Date.now(),
  intervalMs = 3_600_000,
): boolean {
  if (lastCheckedMs === null || !Number.isFinite(lastCheckedMs)) return true;
  if (nowMs - lastCheckedMs >= intervalMs) return true;
  const prevDay = new Date(lastCheckedMs).toISOString().slice(0, 10);
  const currDay = new Date(nowMs).toISOString().slice(0, 10);
  return prevDay !== currDay;
}

/**
 * Loads persisted Settings from IndexedDB, falling back to `defaults` if absent.
 */
export async function loadPersistedSettings(defaults: Settings): Promise<Settings> {
  const entry = await db.appState.get("settings");
  if (!entry?.value) return defaults;
  return {
    threshold: entry.value.threshold === 50 ? 50 : 10,
    radius:
      entry.value.radius === 50 || entry.value.radius === 200
        ? entry.value.radius
        : 100,
    freshness_days:
      typeof entry.value.freshness_days === "number" &&
      Number.isFinite(entry.value.freshness_days) &&
      entry.value.freshness_days > 0
        ? entry.value.freshness_days
        : defaults.freshness_days,
  };
}

/**
 * Atomically updates persisted Settings and reevaluates all non-suspended plans
 * in a single Dexie transaction. If plan reevaluation or storage fails, BOTH the
 * settings update and plan updates roll back together so UI state and stored plans
 * cannot become inconsistent.
 */
export async function updateSettingsTransactionally(
  settings: Settings,
  options: PlanOptions = {},
): Promise<{ settings: Settings; report: InvalidationReport }> {
  const started = performance.now();
  return db.transaction(
    "rw",
    db.waterSources,
    db.measurements,
    db.interventionPlans,
    db.verificationTasks,
    db.appState,
    async () => {
      const [sources, measurements, plans, tasks] = await Promise.all([
        db.waterSources.toArray(),
        db.measurements.toArray(),
        db.interventionPlans.toArray(),
        db.verificationTasks.toArray(),
      ]);
      const result = planReevaluation(
        settings,
        { sources, measurements, plans, tasks },
        options,
      );
      if (result.plans.length) await db.interventionPlans.bulkPut(result.plans);
      if (result.tasks.length) await db.verificationTasks.bulkPut(result.tasks);
      await db.appState.put({
        key: "settings",
        value: settings,
        updated_at: options.reviewedAt ?? new Date(options.now ?? Date.now()).toISOString(),
      });
      result.report.elapsed_ms = performance.now() - started;
      return { settings, report: result.report };
    },
  );
}

/**
 * Atomically reevaluates all stored non-suspended plans after a settings change
 * or lifecycle freshness check.
 */
export async function reevaluatePlans(
  settings: Settings,
  options: PlanOptions = {},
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
      const result = planReevaluation(
        settings,
        { sources, measurements, plans, tasks },
        options,
      );
      if (result.plans.length) await db.interventionPlans.bulkPut(result.plans);
      if (result.tasks.length) await db.verificationTasks.bulkPut(result.tasks);
      result.report.elapsed_ms = performance.now() - started;
      return result.report;
    },
  );
}
