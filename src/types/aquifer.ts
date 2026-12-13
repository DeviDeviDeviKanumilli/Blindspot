export interface WaterSource {
  source_id: string;
  external_id: string;
  country: string;
  latitude: number;
  longitude: number;
  location_precision: string;
  source_type: "drinking_well" | "monitoring_well";
  ownership:
    "public" | "community" | "private" | "private_restricted" | "unknown";
  sharing_status: "confirmed" | "denied" | "unknown";
  operational_status: "functional" | "seasonal" | "broken" | "unknown";
  preferred_language: string;
}
export interface Measurement {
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
}
export interface InterventionPlan {
  plan_id: string;
  demand_location_id: string;
  candidate_source_id: string;
  supporting_measurement_id: string;
  distance_m: number;
  access_verified: boolean;
  status: "active" | "pending" | "suspended" | "recalculated";
  last_reviewed: string;
}
export interface VerificationTask {
  task_id: string;
  source_id: string;
  reason:
    | "threshold_exceeded"
    | "verify_alternative"
    | "stale_test"
    | "missing_permission"
    | "no_alternative";
  priority: number;
  affected_plans_count: number;
  status: "open" | "completed";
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
}
export interface Batch {
  sources: WaterSource[];
  measurements: Measurement[];
}
