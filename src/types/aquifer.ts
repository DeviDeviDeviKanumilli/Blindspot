export type DataScope = "operational" | "historical" | "demo";

export interface WaterSource {
  source_id: string;
  external_id: string;
  namespace?: string;
  country: string;
  latitude: number;
  longitude: number;
  location_precision: string;
  source_type: "drinking_well" | "monitoring_well";
  ownership:
    | "public"
    | "community"
    | "private"
    | "private_restricted"
    | "unknown";
  sharing_status: "confirmed" | "denied" | "unknown";
  operational_status: "functional" | "seasonal" | "broken" | "unknown";
  preferred_language: string;
  provenance?: string;
  data_scope?: DataScope;
}

export interface Measurement {
  readonly imported_at?: string;
  readonly measurement_id: string;
  readonly source_id: string;
  readonly analyte: string;
  readonly value: number;
  readonly original_unit: string;
  readonly normalized_ug_l: number;
  readonly collection_date: string;
  readonly method: "lab" | "institutional" | "field_kit" | "user_entry";
  readonly verification_status: "verified" | "pending_review";
  readonly dataset_id: string;
  readonly provenance?: string;
  readonly uncertainty_ug_l?: number;
  readonly data_scope?: DataScope;
  /** Original analytical qualifier (e.g. '=', '<', 'ND', 'S'). */
  readonly qualifier?: string;
  /** True when the observation is left-censored / non-detect. */
  readonly censored?: boolean;
  /** Detection or reporting limit in ug/L when censored (null if absent in source). */
  readonly detection_limit_ug_l?: number | null;
  /** Optional bottle / sampling event identifier distinguishing independent samples from duplicate imports. */
  readonly sample_event_id?: string;
}

export interface PlanHistoryEntry {
  status: InterventionPlan["status"];
  at: string;
  reason?: string;
  measurement_id?: string;
}

export interface InterventionPlan {
  plan_id: string;
  demand_location_id: string;
  candidate_source_id: string;
  supporting_measurement_id: string;
  previous_supporting_measurement_id?: string;
  distance_m: number;
  access_verified: boolean;
  geographical_status?: "verified" | "unresolved";
  status: "active" | "pending" | "suspended" | "recalculated";
  suspension_reason?: string;
  status_history?: PlanHistoryEntry[];
  last_reviewed: string;
  data_scope?: Exclude<DataScope, "historical">;
}

export type VerificationReason =
  | "threshold_exceeded"
  | "stale_test"
  | "missing_permission"
  | "no_alternative"
  | "conflicting_evidence"
  | "unresolved_location";

export interface VerificationTask {
  visits?: {at:string; action:string;note:string;photo?:string}[];
  task_id: string;
  source_id: string;
  reason: VerificationReason;
  priority: number;
  affected_plans_count: number;
  status: "open" | "completed";
  evidence_id?: string;
  detail?: string;
  data_scope?: Exclude<DataScope, "historical">;
}

export interface OptimizationResult {
  source_ids: string[];
  greedy: number;
  density: number;
  random_mean: number;
}

export interface InvalidationReport {
  suspended_plan_ids: string[];
  replacements: InterventionPlan[];
  tasks: VerificationTask[];
  elapsed_ms: number;
}

export interface Settings {
  threshold: 10 | 50;
  radius: 50 | 100 | 200;
  /** Configurable demonstration freshness window in days (default 365). Not a universal scientific standard. */
  freshness_days?: number;
}

export interface Batch {
  sources: WaterSource[];
  measurements: Measurement[];
}
