import { z } from "zod";
import type { Batch } from "../types/aquifer";
const number = z
  .string()
  .trim()
  .regex(/^[-+]?(?:\d+\.?\d*|\.\d+)$/)
  .transform(Number)
  .pipe(z.number().finite());
export const rowSchema = z.object({
  source_id: z
    .string()
    .trim()
    .min(1)
    .refine((id) => !id.startsWith("DEMO-")),
  latitude: number.pipe(z.number().min(-90).max(90)),
  longitude: number.pipe(z.number().min(-180).max(180)),
  arsenic: number.pipe(z.number().nonnegative()),
  unit: z.enum(["ug/L", "μg/L", "µg/L", "mg/L"]),
  collection_date: z.iso
    .date()
    .refine((d) => d <= new Date().toISOString().slice(0, 10)),
});
export function validateBatch(input: unknown): Batch {
  const rows = z.array(rowSchema).min(1).parse(input);
  if (new Set(rows.map((r) => r.source_id)).size !== rows.length)
    throw Error("Use one reading per source in each upload.");
  const dataset_id = crypto.randomUUID();
  return {
    sources: rows.map((r) => ({
      source_id: r.source_id,
      external_id: r.source_id,
      country: "unknown",
      latitude: r.latitude,
      longitude: r.longitude,
      location_precision: "unknown",
      source_type: "drinking_well",
      ownership: "unknown",
      sharing_status: "unknown",
      operational_status: "unknown",
      preferred_language: "und",
    })),
    measurements: rows.map((r) => ({
      measurement_id: crypto.randomUUID(),
      source_id: r.source_id,
      analyte: "arsenic",
      value: r.arsenic,
      original_unit: r.unit,
      normalized_ug_l: r.arsenic * (r.unit === "mg/L" ? 1000 : 1),
      collection_date: r.collection_date,
      method: "user_entry",
      verification_status: "pending_review",
      dataset_id,
    })),
  };
}
