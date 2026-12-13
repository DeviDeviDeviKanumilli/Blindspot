import Dexie, { type Table } from "dexie";
import type {
  WaterSource,
  Measurement,
  InterventionPlan,
  VerificationTask,
  Settings,
} from "../types/aquifer";

export interface AppStateEntry {
  key: string;
  value: Settings;
  updated_at: string;
}

export const db = new Dexie("aquifer") as Dexie & {
  waterSources: Table<WaterSource, string>;
  measurements: Table<Measurement, string>;
  interventionPlans: Table<InterventionPlan, string>;
  verificationTasks: Table<VerificationTask, string>;
  appState: Table<AppStateEntry, string>;
};

db.version(1).stores({
  waterSources: "source_id,country,external_id",
  measurements:
    "measurement_id,source_id,[source_id+analyte+collection_date],dataset_id",
  interventionPlans:
    "plan_id,demand_location_id,candidate_source_id,supporting_measurement_id,status",
  verificationTasks: "task_id,source_id,status,priority",
});

db.version(2).stores({
  waterSources: "source_id,country,external_id",
  measurements:
    "measurement_id,source_id,[source_id+analyte+collection_date],dataset_id",
  interventionPlans:
    "plan_id,demand_location_id,candidate_source_id,supporting_measurement_id,status",
  verificationTasks: "task_id,source_id,status,priority",
  appState: "key",
});
