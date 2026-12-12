import Dexie, { type Table } from "dexie";
import type {
  WaterSource,
  Measurement,
  InterventionPlan,
  VerificationTask,
} from "../types/aquifer";
export const db = new Dexie("aquifer") as Dexie & {
  waterSources: Table<WaterSource, string>;
  measurements: Table<Measurement, string>;
  interventionPlans: Table<InterventionPlan, string>;
  verificationTasks: Table<VerificationTask, string>;
};
db.version(1).stores({
  waterSources: "source_id,country,external_id",
  measurements:
    "measurement_id,source_id,[source_id+analyte+collection_date],dataset_id",
  interventionPlans:
    "plan_id,demand_location_id,candidate_source_id,supporting_measurement_id,status",
  verificationTasks: "task_id,source_id,status,priority",
});
