import type {
  Batch,
  InterventionPlan,
  Measurement,
  VerificationTask,
  WaterSource,
} from "../../types/aquifer";

export const emptySnapshot = {
  sources: [] as WaterSource[],
  measurements: [] as Measurement[],
  plans: [] as InterventionPlan[],
  tasks: [] as VerificationTask[],
};

const sources: WaterSource[] = [
  demoSource("demo-community", "Community well", 90.62),
  demoSource("demo-backup", "Backup well", 90.6204),
  demoSource("demo-household-a", "Household A", 90.6201, false),
  demoSource("demo-household-b", "Household B", 90.6194, false),
];

function demoSource(
  id: string,
  label: string,
  longitude: number,
  shared = true,
): WaterSource {
  return {
    source_id: id,
    external_id: label,
    country: "BD",
    latitude: 23.786,
    longitude,
    location_precision: "gps",
    source_type: "drinking_well",
    ownership: shared ? "community" : "private_restricted",
    sharing_status: shared ? "confirmed" : "denied",
    operational_status: "functional",
    preferred_language: "bn",
  };
}

const today = new Date();
const yesterday = new Date(today.getTime() - 86_400_000);

function demoReading(source: string, value: number, date: Date): Measurement {
  const collectionDate = date.toISOString().slice(0, 10);
  return {
    measurement_id: `${source}-${collectionDate}`,
    source_id: source,
    analyte: "arsenic",
    value,
    original_unit: "µg/L",
    normalized_ug_l: value,
    collection_date: collectionDate,
    method: "lab",
    verification_status: "verified",
    dataset_id: "synthetic-replay",
  };
}

const baseline = demoReading("demo-community", 7, yesterday);
export const demoSnapshot = {
  ...emptySnapshot,
  sources,
  measurements: [baseline, demoReading("demo-backup", 5, yesterday)],
  plans: ["a", "b"].map((household, index): InterventionPlan => ({
    plan_id: `Demo plan ${household.toUpperCase()}`,
    demand_location_id: `demo-household-${household}`,
    candidate_source_id: baseline.source_id,
    supporting_measurement_id: baseline.measurement_id,
    distance_m: index === 0 ? 10 : 61,
    access_verified: true,
    status: "active",
    last_reviewed: baseline.collection_date,
  })),
};

export const demoBatch: Batch = {
  sources: [],
  measurements: [demoReading("demo-community", 85, today)],
};
