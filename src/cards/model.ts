import type {
  DatasetDescriptor,
  LoadedDataset,
  MapDatasetId,
  WellMeta,
} from "../data/registry.ts";
import {
  classifyAtThreshold,
  freshnessDaysFrom,
  hasCoordinates,
  isDemoSource,
  isLeftCensored,
  latest,
  isHistoricalSource,
  evaluateEvidence,
  parseExactCollectionTime,
  stale,
  type ThresholdClassification,
} from "../engine/spatial.ts";
import type {
  InterventionPlan,
  Measurement,
  Settings,
  WaterSource,
} from "../types/aquifer.ts";

export type CardDatasetId = MapDatasetId | "local" | "plans" | "demo";

export const MAX_PDF_CARDS = 100;

export type CardScope = "historical" | "operational" | "demo";

export interface FieldCard {
  key: string;
  id: string;
  externalId: string;
  datasetId: string;
  datasetName: string;
  dataScope: CardScope;
  evidenceLabel: string;
  place: string;
  area: string;
  detail: string;
  latitude: number | null;
  longitude: number | null;
  coordinateNote: string | null;
  reading: string;
  numericUgL: number | null;
  censored: boolean;
  qualifier: string | null;
  detectionLimitUgL: number | null;
  date: string | null;
  classification: ThresholdClassification;
  verification: string;
  retest: string;
  provenance: string;
  license: string;
  warning: string;
  url: string | null;
  method: string;
  planStatus: string | null;
}

export const DRINKING_WATER_WARNING =
  "Arsenic alone cannot establish drinking-water safety. Other contaminants are not evaluated. Confirm access and retest before use.";

const NO_SWITCH =
  "No household switching recommendation is issued from this record.";

export function isCardEligible(descriptor: DatasetDescriptor): boolean {
  return (
    descriptor.supportedModes.includes("map") &&
    descriptor.category !== "global_pixel_synthesis" &&
    descriptor.method !== "pixel_synthesis"
  );
}

export function evidenceLabelFor(descriptor: DatasetDescriptor): string {
  switch (descriptor.category) {
    case "historical_lab":
      return "Historical laboratory survey";
    case "historical_field_kit":
      return "Historical field-kit screening";
    case "paired_calibration":
      return "Historical paired kit and laboratory record";
    case "public_supply_monitoring":
      return "Public-supply monitoring — not a household tap result";
    case "regional_monitoring":
      return "Monitoring station — not a household well";
    case "global_pixel_synthesis":
      return "Aggregated pixel — not an individual well";
  }
}

export function formatArsenic(measurement: Measurement | undefined): {
  reading: string;
  numericUgL: number | null;
  censored: boolean;
  qualifier: string | null;
  detectionLimitUgL: number | null;
} {
  if (!measurement) {
    return {
      reading: "Unavailable",
      numericUgL: null,
      censored: false,
      qualifier: null,
      detectionLimitUgL: null,
    };
  }
  const qualifier = measurement.qualifier ?? null;
  const detectionLimitUgL =
    typeof measurement.detection_limit_ug_l === "number" &&
    Number.isFinite(measurement.detection_limit_ug_l)
      ? measurement.detection_limit_ug_l
      : null;
  if (isLeftCensored(measurement)) {
    const mark = qualifier && qualifier !== "<" ? qualifier : "<";
    return {
      reading:
        detectionLimitUgL != null
          ? `${mark} ${detectionLimitUgL} µg/L`
          : qualifier
            ? `${qualifier} (detection limit unavailable)`
            : "Non-detect (detection limit unavailable)",
      numericUgL: null,
      censored: true,
      qualifier,
      detectionLimitUgL,
    };
  }
  if (!Number.isFinite(measurement.normalized_ug_l)) {
    return {
      reading: "Indeterminate",
      numericUgL: null,
      censored: false,
      qualifier,
      detectionLimitUgL,
    };
  }
  return {
    reading: `${qualifier && qualifier !== "=" ? qualifier + " " : ""}${measurement.normalized_ug_l} µg/L`,
    numericUgL: measurement.normalized_ug_l,
    censored: false,
    qualifier,
    detectionLimitUgL,
  };
}

export function classificationLabel(kind: ThresholdClassification): string {
  if (kind === "exceeds") return "Above threshold";
  if (kind === "at_or_below") return "At or below threshold";
  return "Indeterminate";
}

function recordedDate(
  measurement: Measurement | undefined,
  metaDate: string | undefined,
): string | null {
  const raw = (measurement?.collection_date || metaDate || "").trim();
  return raw || null;
}

function coordinateFields(source: WaterSource | undefined): {
  latitude: number | null;
  longitude: number | null;
  coordinateNote: string | null;
} {
  if (!source || !hasCoordinates(source)) {
    return { latitude: null, longitude: null, coordinateNote: null };
  }
  return {
    latitude: source.latitude,
    longitude: source.longitude,
    coordinateNote: source.location_precision?.trim() || null,
  };
}

function retestText(input: {
  scope: CardScope;
  date: string | null;
  method: string;
  freshnessDays: number;
  now: number;
}): string {
  const lines: string[] = [];
  if (input.scope === "demo") {
    lines.push("Fictional sample. Do not use this card operationally.");
  } else if (input.scope === "historical") {
    lines.push(
      "Historical record. Current verification is required before any operational use.",
    );
  } else {
    lines.push(
      "Local record. Confirm access and current conditions in the field.",
    );
  }
  if (input.scope !== "demo") {
    if (!input.date)
      lines.push("No collection date was recorded. Retest before use.");
    else if (stale(input.date, input.now, input.freshnessDays))
      lines.push(
        `Outside the ${input.freshnessDays}-day freshness policy, or the date is not an exact calendar day. Retest.`,
      );
  }
  if (input.method === "field_kit") {
    lines.push("Field-kit screening is not a laboratory confirmation.");
  }
  lines.push(NO_SWITCH);
  return lines.join(" ");
}

function wellUrl(pageUrl: string, dataset: string, id: string): string {
  const base = pageUrl.split(/[?#]/)[0].replace(/\/$/, "");
  return `${base}#map/${dataset}/${encodeURIComponent(id)}`;
}

export function toFieldCard(input: {
  source?: WaterSource;
  measurement?: Measurement;
  meta?: WellMeta;
  id: string;
  datasetId: string;
  datasetName: string;
  mapDataset: string | null;
  dataScope: CardScope;
  evidenceLabel: string;
  provenance: string;
  license: string;
  settings: Settings;
  pageUrl: string;
  planId?: string;
  conflict?: boolean;
  planStatus?: string | null;
  now?: number;
}): FieldCard {
  const now = input.now ?? Date.now();
  const freshnessDays = freshnessDaysFrom(input.settings);
  const arsenic = formatArsenic(input.measurement);
  const date = recordedDate(input.measurement, input.meta?.collectionDate);
  const coords = coordinateFields(input.source);
  const classification = input.measurement
    ? classifyAtThreshold(input.measurement, input.settings.threshold)
    : "indeterminate";
  const method = input.measurement?.method ?? "unknown";
  const scope = input.dataScope;
  const verification =
    scope === "demo"
      ? "Fictional sample"
      : scope === "historical"
        ? "Historical — not verified for current use"
        : input.measurement?.verification_status === "verified"
          ? "Verified measurement"
          : "Pending verification";
  return {
    key: input.planId ?? input.id,
    id: input.id,
    externalId: input.source?.external_id || input.meta?.sampleName || input.id,
    datasetId: input.datasetId,
    datasetName: input.datasetName,
    dataScope: scope,
    evidenceLabel: input.evidenceLabel,
    place: input.meta?.place || input.source?.country || "Unrecorded",
    area: input.meta?.place || input.source?.country || "",
    detail: [input.meta?.secondary, input.meta?.wellType, input.meta?.depth]
      .filter(Boolean)
      .join(" · "),
    ...coords,
    ...arsenic,
    date: scope === "demo" ? null : date,
    classification,
    verification:
      (input.conflict
        ? "Conflicting readings · verification required"
        : verification) +
      (input.planStatus ? " · Plan " + input.planStatus : ""),
    retest:
      (input.planStatus?.startsWith("suspended")
        ? "Plan suspended. Request a new field check immediately. "
        : input.planStatus?.startsWith("pending")
          ? "Pending verification. This plan is not approved. "
          : "") +
      (input.conflict ? "Resolve conflicting measurements before use. " : "") +
      retestText({
        scope,
        date: scope === "demo" ? null : date,
        method,
        freshnessDays,
        now,
      }),
    provenance: input.provenance,
    license: input.license,
    warning: DRINKING_WATER_WARNING,
    url:
      scope !== "historical" ||
      !input.mapDataset ||
      !/^https:\/\//i.test(input.pageUrl)
        ? null
        : wellUrl(input.pageUrl, input.mapDataset, input.id),
    method,
    planStatus: input.planStatus ?? null,
  };
}

export function buildRegistryCards(
  loaded: LoadedDataset,
  settings: Settings,
  pageUrl: string,
  now = Date.now(),
): FieldCard[] {
  if (!isCardEligible(loaded.descriptor)) return [];
  const readings = latest(loaded.batch.measurements, settings.threshold, now);
  const cards: FieldCard[] = [];
  for (const source of loaded.batch.sources) {
    if (isDemoSource(source)) continue;
    const meta = loaded.metaById.get(source.source_id);
    cards.push(
      toFieldCard({
        source,
        measurement: readings.get(source.source_id),
        meta,
        id: source.source_id,
        datasetId: loaded.descriptor.id,
        datasetName: loaded.descriptor.shortName,
        mapDataset: loaded.descriptor.id,
        dataScope: "historical",
        evidenceLabel:
          loaded.descriptor.id === "kh-wellmap-2010" &&
          readings.get(source.source_id)?.method === "institutional"
            ? "Historical institutional record"
            : evidenceLabelFor(loaded.descriptor),
        provenance: loaded.descriptor.citation,
        license: loaded.descriptor.license,
        settings,
        pageUrl,
        now,
      }),
    );
  }
  return cards;
}

export function buildLocalCards(
  sources: readonly WaterSource[],
  measurements: readonly Measurement[],
  settings: Settings,
  pageUrl: string,
  now = Date.now(),
): FieldCard[] {
  const keptSources = sources.filter(
    (s) => !isDemoSource(s) && !isHistoricalSource(s),
  );
  const keptMeasurements = measurements.filter(
    (m) =>
      m.data_scope !== "historical" &&
      m.data_scope !== "demo" &&
      m.dataset_id !== "demo" &&
      !m.source_id.startsWith("DEMO-"),
  );
  const readings = evaluateEvidence(keptMeasurements, settings.threshold, now);
  return keptSources.map((source) =>
    toFieldCard({
      source,
      measurement: readings.get(source.source_id)?.effective,
      conflict: readings.get(source.source_id)?.hasConflict,
      id: source.source_id,
      datasetId: "local",
      datasetName: "Local imports",
      mapDataset: "local",
      dataScope: "operational",
      evidenceLabel:
        readings.get(source.source_id)?.effective?.verification_status ===
        "verified"
          ? "Local verified measurement"
          : "Local import · pending verification",
      provenance:
        readings.get(source.source_id)?.effective?.provenance ||
        source.provenance ||
        "Local browser import",
      license: "Local user data",
      settings,
      pageUrl,
      now,
    }),
  );
}

export function buildPlanCards(
  plans: readonly InterventionPlan[],
  sources: readonly WaterSource[],
  measurements: readonly Measurement[],
  settings: Settings,
  pageUrl: string,
  now = Date.now(),
): FieldCard[] {
  const bySource = new Map(sources.map((s) => [s.source_id, s]));
  const realPlans = plans.filter(
    (p) =>
      p.data_scope !== "demo" &&
      !p.candidate_source_id.startsWith("DEMO-") &&
      !isHistoricalSource(
        bySource.get(p.candidate_source_id) ?? {
          source_id: p.candidate_source_id,
        },
      ) &&
      !isDemoSource(
        bySource.get(p.candidate_source_id) ?? {
          source_id: p.candidate_source_id,
          country: "",
        },
      ) &&
      !p.plan_id.startsWith("DEMO-") &&
      !p.demand_location_id.startsWith("DEMO-"),
  );
  const readings = evaluateEvidence(
    measurements.filter(
      (m) =>
        m.data_scope !== "historical" &&
        m.data_scope !== "demo" &&
        m.dataset_id !== "demo",
    ),
    settings.threshold,
    now,
  );
  return realPlans.map((plan) => {
    const source = bySource.get(plan.candidate_source_id);
    const evidence = readings.get(plan.candidate_source_id);
    const measurement = evidence?.effective;
    return toFieldCard({
      source,
      measurement,
      id: plan.candidate_source_id,
      conflict: evidence?.hasConflict,
      planId: plan.plan_id,
      datasetId: "plans",
      datasetName: "Saved inspection plans",
      mapDataset: source && !isDemoSource(source) ? "local" : null,
      dataScope: "operational",
      evidenceLabel: "Inspection plan · " + plan.plan_id,
      provenance:
        measurement?.provenance ||
        source?.provenance ||
        "Local inspection plan",
      license: "Local user data",
      settings,
      pageUrl,
      planStatus: plan.access_verified
        ? plan.status
        : `${plan.status}, access unverified`,
      now,
    });
  });
}

const DEMO_VALUES = [4, 18, 7.5, 52, 9];

export function buildDemoCards(
  settings: Settings,
  now = Date.now(),
): FieldCard[] {
  return DEMO_VALUES.map((value, i) => {
    const id = `DEMO-0${i + 1}`;
    const measurement: Measurement = {
      measurement_id: id,
      source_id: id,
      analyte: "arsenic",
      value,
      original_unit: "µg/L",
      normalized_ug_l: value,
      collection_date: "",
      method: "lab",
      verification_status: "pending_review",
      dataset_id: "demo",
      provenance: "Fictional sample card — not real household data",
      data_scope: "demo",
    };
    return toFieldCard({
      measurement,
      id,
      datasetId: "demo",
      datasetName: "Demonstration samples",
      mapDataset: null,
      dataScope: "demo",
      evidenceLabel: "Fictional demonstration",
      provenance: "Fictional sample card — not real household data",
      license: "Not a dataset",
      settings,
      pageUrl: "",
      now,
    });
  });
}

export interface CardFilters {
  query: string;
  area: string;
  classification: "any" | ThresholdClassification;
  verification: "any" | "historical" | "pending" | "verified";
  dated: "any" | "dated" | "undated";
  from?: string;
  through?: string;
  plan?: string;
  min: number | null;
  max: number | null;
}

export const EMPTY_FILTERS: CardFilters = {
  query: "",
  area: "",
  classification: "any",
  verification: "any",
  dated: "any",
  min: null,
  max: null,
};

export function filterCards(
  cards: readonly FieldCard[],
  filters: CardFilters,
): FieldCard[] {
  const q = filters.query.trim().toLowerCase();
  return cards.filter((card) => {
    if (q) {
      const hay =
        `${card.id} ${card.externalId} ${card.place} ${card.area} ${card.detail}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (filters.from || filters.through) {
      if (parseExactCollectionTime(card.date ?? undefined) === null)
        return false;
      const day = card.date!.slice(0, 10);
      if (
        (filters.from && day < filters.from) ||
        (filters.through && day > filters.through)
      )
        return false;
    }
    if (filters.plan && card.planStatus?.split(",")[0] !== filters.plan)
      return false;
    if (filters.area && card.area !== filters.area) return false;
    if (
      filters.classification !== "any" &&
      card.classification !== filters.classification
    )
      return false;
    if (
      filters.verification === "historical" &&
      card.dataScope !== "historical"
    )
      return false;
    if (
      filters.verification === "pending" &&
      !/pending/i.test(card.verification)
    )
      return false;
    if (
      filters.verification === "verified" &&
      !/verified measurement/i.test(card.verification)
    )
      return false;
    if (filters.dated === "dated" && !card.date) return false;
    if (filters.dated === "undated" && card.date) return false;
    if (filters.min != null || filters.max != null) {
      if (card.numericUgL == null) return false;
      if (filters.min != null && card.numericUgL < filters.min) return false;
      if (filters.max != null && card.numericUgL > filters.max) return false;
    }
    return true;
  });
}

export function rowsForExport(
  cards: readonly FieldCard[],
  threshold: number,
  freshnessDays: number,
) {
  const scopes = new Set(cards.map((c) => c.dataScope));
  if (
    scopes.has("demo") &&
    (scopes.has("historical") || scopes.has("operational"))
  ) {
    throw new Error(
      "Demonstration records cannot be exported with real records.",
    );
  }
  return cards.map((card) => ({
    well_id: card.id,
    plan_id: card.datasetId === "plans" ? card.key : "",
    plan_status: card.planStatus ?? "",
    method: card.method,
    external_id: card.externalId,
    dataset_id: card.datasetId,
    dataset_name: card.datasetName,
    data_scope: card.dataScope,
    evidence: card.evidenceLabel,
    place: card.place,
    detail: card.detail,
    latitude: card.latitude ?? "",
    longitude: card.longitude ?? "",
    coordinate_note: card.coordinateNote ?? "",
    arsenic_display: card.reading,
    arsenic_ug_l: card.numericUgL ?? "",
    censored: card.censored,
    qualifier: card.qualifier ?? "",
    detection_limit_ug_l: card.detectionLimitUgL ?? "",
    collection_date: card.date ?? "",
    threshold_ug_l: threshold,
    classification: classificationLabel(card.classification),
    verification: card.verification,
    retest: card.retest,
    provenance: card.provenance,
    license: card.license,
    drinking_water_safety: "not determined from arsenic alone",
    household_switching_recommendation: "none",
    freshness_policy_days: freshnessDays,
    record_url: card.url ?? "",
  }));
}

export function visibleCardText(card: FieldCard): string {
  return [
    card.evidenceLabel,
    card.reading,
    card.verification,
    card.retest,
    card.warning,
    classificationLabel(card.classification),
  ].join("\n");
}
