import type {
  InterventionPlan,
  Measurement,
  VerificationTask,
} from "../../types/aquifer";
import { measurementOrderingTime } from "../../engine/spatial";

const reasons: Record<VerificationTask["reason"], string> = {
  threshold_exceeded: "Review elevated reading",
  conflicting_evidence:"Review conflicting evidence", unresolved_location:"Resolve location",
  stale_test: "Verify supporting evidence",
  missing_permission: "Confirm permission or availability",
  no_alternative: "Locate an alternative",
};

export function TaskQueue({
  tasks,
  labels,
}: {
  tasks: VerificationTask[];
  labels?: Map<string, string>;
}) {
  return (
    <div className="ar-detail">
      <h3>
        Verification tasks <span>{tasks.length}</span>
      </h3>
      {tasks.length ? (
        <ul>
          {[...tasks]
            .sort(
              (a, b) =>
                a.priority - b.priority || a.task_id.localeCompare(b.task_id),
            )
            .map((task) => (
              <li key={task.task_id}>
                <b>{reasons[task.reason]}</b>
                <span>
                  {labels?.get(task.source_id) ?? task.source_id} ·{" "}
                  {task.affected_plans_count} affected plans
                </span>
              </li>
            ))}
        </ul>
      ) : (
        <p>No verification tasks to show.</p>
      )}
    </div>
  );
}

export function PlanChanges({
  plans,
  labels,
}: {
  plans: InterventionPlan[];
  labels?: Map<string, string>;
}) {
  return (
    <div className="ar-detail">
      <h3>
        Household plans <span>{plans.length}</span>
      </h3>
      {plans.length ? (
        <ul>
          {plans.map((plan) => (
            <li key={plan.plan_id}>
              <b
                className={
                  plan.status === "suspended" ? "ar-alert" : "ar-neutral"
                }
              >
                {plan.status === "pending"
                  ? "Pending verification"
                  : plan.status}
              </b>
              <span>
                {labels?.get(plan.demand_location_id) ??
                  plan.demand_location_id}{" "}
                ·{" "}
                {labels?.get(plan.candidate_source_id) ??
                  plan.candidate_source_id}{" "}
                · {Math.round(plan.distance_m)} m
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p>No suspended plans or alternatives awaiting review.</p>
      )}
    </div>
  );
}

export function MeasurementHistory({
  measurements,
}: {
  measurements: Measurement[];
}) {
  return (
    <div className="ar-detail">
      <h3>
        Measurement history <span>{measurements.length}</span>
      </h3>
      <ul>
        {[...measurements]
          .sort((a, b) => measurementOrderingTime(b.collection_date) - measurementOrderingTime(a.collection_date))
          .map((reading) => (
            <li key={reading.measurement_id}>
              <b>
                {reading.analyte} · {reading.normalized_ug_l} µg/L
              </b>
              <span>
                {reading.collection_date &&
                reading.collection_date !== "unknown"
                  ? reading.collection_date
                  : "Date unavailable"}{" "}
                ·{" "}
                {reading.verification_status === "verified"
                  ? "Verified record"
                  : "Pending review"}
              </span>
            </li>
          ))}
      </ul>
    </div>
  );
}
