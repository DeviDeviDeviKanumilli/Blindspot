import { z } from "zod";
import type { Batch, Measurement, WaterSource } from "../types/aquifer.ts";
import { parseExactCollectionTime } from "./spatial.ts";

export const MAX_NORMALIZED_UG_L = 1_000_000_000;
const CENSORED_RE = /^(?:[<>]=?\s*\d|bdl$|nd$|below\s*detect|non[-\s]*detect|n\.?a\.?$)/i;
const SCIENTIFIC_NUMBER_RE = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/;

export const ALLOWED_UNITS = ["ug/L", "μg/L", "µg/L", "mg/L", "ppb"] as const;
export type AllowedUnit = (typeof ALLOWED_UNITS)[number];

export function unitFactorToUgL(unit: AllowedUnit): number {
  return unit === "mg/L" ? 1000 : 1;
}

const coordinateSchema = z
  .string()
  .trim()
  .regex(/^[-+]?(?:\d+\.?\d*|\.\d+)$/, "Enter a valid decimal coordinate")
  .transform(Number)
  .pipe(z.number().finite());

const arsenicSchema = z
  .string()
  .trim()
  .superRefine((val, ctx) => {
    if (!val) {
      ctx.addIssue({ code: "custom", message: "Arsenic concentration is required" });
      return;
    }
    if (CENSORED_RE.test(val)) {
      ctx.addIssue({
        code: "custom",
        message:
          "Censored or non-detect values (e.g. '<1', 'BDL', 'ND') cannot be guessed automatically; confirm numeric lab reporting convention",
      });
      return;
    }
    if (!SCIENTIFIC_NUMBER_RE.test(val)) {
      ctx.addIssue({
        code: "custom",
        message: "Arsenic must be a finite numeric value",
      });
    }
  })
  .transform(Number)
  .pipe(z.number().finite().nonnegative());

const RESERVED_HISTORICAL_PREFIXES = [
  "BD-",
  "PK-R",
  "MND-",
  "BGS-",
  "CA-",
  "USGS-",
  "EAWAG-",
  "GEMS-",
  "KH-",
  "VN-",
  "MX-",
];

export function createRowSchema(now = Date.now(), allowDemo = false) {
  const todayUtc = new Date(now).toISOString().slice(0, 10);
  return z.object({
    source_id: z
      .string()
      .trim()
      .min(1, "Well ID is required")
      .refine(
        (id) => allowDemo || !id.toUpperCase().startsWith("DEMO-"),
        "DEMO- prefix is reserved for fictional scenarios",
      )
      .refine(
        (id) =>
          !RESERVED_HISTORICAL_PREFIXES.some((p) =>
            id.toUpperCase().startsWith(p),
          ),
        "Prefix is reserved for bundled historical reference datasets",
      ),
    latitude: coordinateSchema.pipe(z.number().min(-90).max(90)),
    longitude: coordinateSchema.pipe(z.number().min(-180).max(180)),
    arsenic: arsenicSchema,
    unit: z.enum(ALLOWED_UNITS, {
      message: "Unit must be µg/L, ug/L, mg/L, or ppb (dilute water)",
    }),
    collection_date: z
      .string()
      .trim()
      .refine(
        (d) => parseExactCollectionTime(d) !== null && /^\d{4}-\d{2}-\d{2}$/.test(d),
        "Collection date must be a valid YYYY-MM-DD calendar date",
      )
      .refine((d) => d <= todayUtc, "Future-dated measurements are not accepted"),
    sample_event_id: z.string().trim().optional(),
  });
}

export const rowSchema = createRowSchema();

export interface ValidateBatchOptions {
  /** Stable organization or survey namespace to prevent cross-survey external ID collisions. */
  namespace?: string;
  /** When true, rejects batches without a non-empty namespace slug. */
  requireNamespace?: boolean;
  country?: string;
  source_type?: WaterSource["source_type"];
  location_precision?: string;
  method?: Measurement["method"];
  provenance?: string;
  dataset_id?: string;
  now?: number;
  allowDemo?: boolean;
}

export function slugNamespace(raw: string | undefined): string {
  if (!raw) return "";
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function stableHash(input: string): string {
  // Deterministic 64-bit FNV-1a hex digest (runs in both browser and Node without async WebCrypto).
  let h1 = 0x811c9dc5;
  let h2 = 0xcbf29ce4;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x01000193);
  }
  return (
    (h1 >>> 0).toString(16).padStart(8, "0") +
    (h2 >>> 0).toString(16).padStart(8, "0")
  );
}

export function validateBatch(
  input: unknown,
  options: ValidateBatchOptions = {},
): Batch {
  const now = options.now ?? Date.now();
  const schema = createRowSchema(now, options.allowDemo ?? false);
  const rows = z.array(schema).min(1, "Provide at least one measurement row").parse(input);

  const ns = slugNamespace(options.namespace);
  if (options.requireNamespace && !ns) {
    throw new Error(
      "A stable dataset or organization namespace is required to prevent external ID collisions across surveys.",
    );
  }
  const internalIds = rows.map((r) => (ns ? `${ns}:${r.source_id}` : r.source_id));
  const eventKeys = rows.map(
    (r, i) => `${internalIds[i]}|${r.collection_date}|${r.sample_event_id ?? ""}`,
  );
  if (new Set(eventKeys).size !== rows.length) {
    throw new Error(
      "Use one reading per source per upload (or supply distinct sample_event_id values for independent replicate samples).",
    );
  }

  const country = options.country?.trim() || "unknown";
  const sourceType = options.source_type ?? "drinking_well";
  if (sourceType !== "drinking_well" && sourceType !== "monitoring_well") {
    throw new Error("Unsupported source type.");
  }
  const locationPrecision = options.location_precision?.trim() || "unknown";
  const method: Measurement["method"] = options.method ?? "user_entry";
  const provenance =
    options.provenance?.trim() ||
    (ns ? `Local import (${ns})` : "Local import (unverified transcription)");
  const dataset_id =
    options.dataset_id?.trim() ||
    (ns
      ? `import:${ns}`
      : `import:${stableHash(JSON.stringify(rows.map((r) => [r.source_id, r.collection_date, r.arsenic, r.unit])))}`);

  const sourceMap = new Map<string, WaterSource>();
  const measurements: Measurement[] = [];

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const source_id = internalIds[i];
    const normalized = r.arsenic * unitFactorToUgL(r.unit);
    if (!Number.isFinite(normalized) || normalized < 0 || normalized > MAX_NORMALIZED_UG_L) {
      throw new Error(
        `Normalized arsenic value for ${r.source_id} is out of valid finite range.`,
      );
    }

    const existingSrc = sourceMap.get(source_id);
    if (existingSrc) {
      if (
        Math.abs(existingSrc.latitude - r.latitude) > 1e-5 ||
        Math.abs(existingSrc.longitude - r.longitude) > 1e-5
      ) {
        throw new Error(
          `Conflicting coordinates within upload for source ${r.source_id}.`,
        );
      }
    } else {
      sourceMap.set(source_id, {
        source_id,
        external_id: r.source_id,
        ...(ns ? { namespace: ns } : {}),
        country,
        latitude: r.latitude,
        longitude: r.longitude,
        location_precision: locationPrecision,
        source_type: sourceType,
        ownership: "unknown",
        sharing_status: "unknown",
        operational_status: "unknown",
        preferred_language: "und",
        provenance,
        data_scope: "operational",
      });
    }

    const sampleEvent = r.sample_event_id?.trim() || "";
    const deterministicId = `m:${stableHash(
      JSON.stringify([
        source_id,
        "arsenic",
        r.collection_date,
        normalized,
        r.unit,
        method,
        sampleEvent,
      ]),
    )}`;

    measurements.push({
      measurement_id: deterministicId,
      source_id,
      analyte: "arsenic",
      value: r.arsenic,
      original_unit: r.unit,
      normalized_ug_l: normalized,
      collection_date: r.collection_date,
      method,
      // User imports and OCR approvals ALWAYS remain pending verification.
      verification_status: "pending_review",
      dataset_id,
      provenance,
      data_scope: "operational",
      ...(sampleEvent ? { sample_event_id: sampleEvent } : {}),
    });
  }

  return { sources: [...sourceMap.values()], measurements };
}
