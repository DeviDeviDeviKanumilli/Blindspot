export type OfflineCacheStatus = "checking" | "cached" | "partial" | "not_cached";

export interface OfflineCacheAudit {
  status: Exclude<OfflineCacheStatus, "checking">;
  missingShell: string[];
  missingLocal: string[];
  missingDatasets: string[];
}

export const REQUIRED_LOCAL_ASSETS = [
  "/index.html",
  "/ocr/worker.min.js",
  "/ocr/tesseract-core-lstm.wasm.js",
  "/ocr/eng.traineddata.gz",
  "/fonts/bengali.woff2",
  "/fonts/devanagari.woff2",
] as const;

export const REQUIRED_LAZY_DATASET_PREFIXES = [
  "pk_2724",
  "ca_gama",
  "usgs_wqp",
  "bgs_national",
  "bgs_mandari",
  "eawag_global",
  "gemstat_gw",
  "kh_wellmap",
  "vn_rrd",
  "mx_lagunera",
] as const;

function normalizePathname(raw: string): string {
  try {
    return new URL(raw, "https://aquifer.local").pathname;
  } catch {
    return raw.split("?")[0] ?? raw;
  }
}

/**
 * Pure release-aware offline cache audit verifying:
 * 1. Core app shell (/index.html + live release JS/CSS assets),
 * 2. Bundled offline OCR worker/model and multilingual fonts,
 * 3. All lazy-loaded international dataset chunks.
 */
export function evaluateOfflineCacheEntries(
  cachedUrls: readonly string[],
  shellAssetUrls: readonly string[],
): OfflineCacheAudit {
  const pathSet = new Set(cachedUrls.map(normalizePathname));
  const paths = [...pathSet];

  const requiredShell = [
    "/index.html",
    ...shellAssetUrls.map(normalizePathname),
  ];
  const missingShell = [...new Set(requiredShell)].filter(
    (p) => !pathSet.has(p),
  );

  const missingLocal = REQUIRED_LOCAL_ASSETS.filter((p) => !pathSet.has(p));

  const missingDatasets = REQUIRED_LAZY_DATASET_PREFIXES.filter((prefix) => {
    const pattern = new RegExp(`/${prefix}(?:-[A-Za-z0-9_-]+)?\\.js$`);
    return !paths.some((p) => pattern.test(p));
  });

  if (missingShell.length > 0) {
    return {
      status: "not_cached",
      missingShell,
      missingLocal,
      missingDatasets,
    };
  }

  if (missingLocal.length > 0 || missingDatasets.length > 0) {
    return {
      status: "partial",
      missingShell,
      missingLocal,
      missingDatasets,
    };
  }

  return {
    status: "cached",
    missingShell: [],
    missingLocal: [],
    missingDatasets: [],
  };
}
