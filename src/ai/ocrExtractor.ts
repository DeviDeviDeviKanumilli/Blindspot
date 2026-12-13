import { createWorker } from "tesseract.js";

export const MAX_OCR_FILE_BYTES = 15 * 1024 * 1024;
export const LOW_CONFIDENCE_THRESHOLD = 75;

const SUPPORTED_IMAGE_TYPES = new Set(["image/png", "image/jpeg"]);

export interface OcrDraftFields {
  source_id: string;
  latitude: string;
  longitude: string;
  arsenic: string;
  unit: string;
  collection_date: string;
  warnings: string[];
}

/**
 * Pure heuristic parser for English lab-sheet OCR text. Output is strictly a draft
 * requiring human verification against the source document.
 */
export function parseOcrDraft(text: string): OcrDraftFields {
  const warnings: string[] = [];
  const find = (re: RegExp) => text.match(re)?.[1]?.trim() || "";

  const source_id = find(/(?:well|source)[ _-]*(?:id|no\.?)?[:# ]+([a-z0-9_.-]+)/i);
  const latitude = find(/lat(?:itude)?[: ]+(-?\d+(?:\.\d+)?)/i);
  const longitude = find(/lon(?:gitude)?[: ]+(-?\d+(?:\.\d+)?)/i);
  const rawArsenic = find(/(?:arsenic|\bAs)\b[^0-9<>.-]{0,12}([<>]?\s*-?\d+(?:[.,]\d+)?)/i);
  let arsenic = rawArsenic.replace(/\s+/g, "");
  if (/,/.test(arsenic)) {
    warnings.push("Decimal separator may have been misread as a comma — verify digits.");
    arsenic = arsenic.replace(",", ".");
  }
  if (/^[<>]/.test(arsenic)) {
    warnings.push("Censored value detected — verify lab reporting convention.");
  }

  const unitMatches = [...text.matchAll(/\b(mg\/L|[uµμ]g\/L|ppb)\b/gi)].map((m) =>
    m[1].replace(/^ug\/L$/i, "µg/L").replace(/^[μ]g\/L$/i, "µg/L").replace(/^mg\/l$/i, "mg/L").replace(/^ppb$/i, "ppb"),
  );
  const uniqueUnits = [...new Set(unitMatches)];
  let unit = "";
  if (uniqueUnits.length === 1) {
    unit = uniqueUnits[0];
  } else if (uniqueUnits.length > 1) {
    warnings.push(
      `Multiple units detected (${uniqueUnits.join(", ")}) — select the exact arsenic unit manually.`,
    );
  } else {
    warnings.push("No clear unit (µg/L, mg/L, ppb) detected — enter unit manually.");
  }

  const collection_date = find(/(\d{4}-\d{2}-\d{2})/);
  if (!source_id || !arsenic) {
    warnings.push("One or more key fields could not be extracted — review full OCR text.");
  }

  return {
    source_id,
    latitude,
    longitude,
    arsenic,
    unit,
    collection_date,
    warnings,
  };
}

async function pageImage(file: File, signal?: AbortSignal) {
  const pdf = await import("pdfjs-dist");
  pdf.GlobalWorkerOptions.workerSrc = (
    await import("pdfjs-dist/build/pdf.worker.min.mjs?url")
  ).default;
  const task = pdf.getDocument({ data: await file.arrayBuffer() });
  try {
    if (signal?.aborted) throw new Error("OCR cancelled.");
    const doc = await task.promise;
    if (doc.numPages !== 1) {
      throw new Error(
        `PDF has ${doc.numPages} pages. Choose a single-page PDF so each lab sheet is reviewed individually.`,
      );
    }
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({
      scale: Math.min(3, 3000 / Math.max(base.width, base.height)),
    });
    const canvas = document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvas, viewport }).promise;
    return canvas;
  } finally {
    await task.destroy();
  }
}

export async function extractText(file: File, signal?: AbortSignal) {
  if (!file || file.size === 0) {
    throw new Error("The selected file is empty.");
  }
  if (file.size > MAX_OCR_FILE_BYTES) {
    throw new Error("File exceeds the 15 MB local OCR limit.");
  }

  const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  const isSupportedImage =
    SUPPORTED_IMAGE_TYPES.has(file.type) || /\.(png|jpe?g)$/i.test(file.name);
  if (!isPdf && !isSupportedImage) {
    throw new Error(
      "Unsupported file format for local OCR. Choose a PNG, JPEG, or single-page PDF.",
    );
  }

  const source = isPdf ? await pageImage(file, signal) : file;
  if (signal?.aborted) throw new Error("OCR cancelled.");

  const base = location.origin + "/ocr";
  // Verify bundled local OCR assets are reachable (GET so Workbox precache matches offline).
  const probe = await fetch(base + "/worker.min.js", { method: "GET" }).catch(
    () => null,
  );
  if (!probe || !probe.ok) {
    throw new Error(
      "Local OCR worker assets (/ocr/worker.min.js) are unavailable. Reload online once to cache offline assets.",
    );
  }

  const worker = await createWorker("eng", 1, {
    workerPath: base + "/worker.min.js",
    corePath: base + "/tesseract-core-lstm.wasm.js",
    langPath: base,
  });

  const abortHandler = () => {
    worker.terminate().catch(() => {});
  };
  signal?.addEventListener("abort", abortHandler, { once: true });

  try {
    if (signal?.aborted) throw new Error("OCR cancelled.");
    const { data } = await worker.recognize(
      source,
      {},
      { text: true, blocks: true },
    );
    if (signal?.aborted) throw new Error("OCR cancelled.");
    const words = (data.blocks ?? []).flatMap((b) =>
      b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words)),
    );
    return {
      text: data.text,
      confidence: Math.round(data.confidence),
      words: words.map((w) => ({
        text: w.text,
        confidence: Math.round(w.confidence),
      })),
    };
  } catch (err) {
    if (signal?.aborted) throw new Error("OCR cancelled.");
    throw new Error(
      "Local OCR failed to read this file. Verify the image is a readable English PNG/JPEG or single-page PDF. (" +
        String(err instanceof Error ? err.message : err) +
        ")",
    );
  } finally {
    signal?.removeEventListener("abort", abortHandler);
    await worker.terminate().catch(() => {});
  }
}
