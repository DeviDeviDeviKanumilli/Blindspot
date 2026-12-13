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
  "bgs_special",
  "bgs_bwdb",
  "eawag_global",
  "gemstat_gw",
  "hubeau",
  "bd_araihazar_kit",
  "hs_paired_points",
  "kh_wellmap",
  "vn_rrd",
  "mx_lagunera",
  "villages",
  "california",
  "india-pre-01",
  "india-pre-02",
  "india-pre-03",
  "india-post-01",
  "india-post-02",
  "india-post-03",
] as const;

// PDF uploads use two lazy JavaScript chunks and a module worker asset.
const REQUIRED_LAZY_LOCAL_ASSETS = [
  { label: "pdf.js", pattern: /\/pdf-[A-Za-z0-9_-]+\.js$/ },
  {
    label: "pdf.worker.min.js",
    pattern: /\/pdf\.worker\.min-[A-Za-z0-9_-]+\.js$/,
  },
  {
    label: "pdf.worker.min.mjs",
    pattern: /\/pdf\.worker\.min-[A-Za-z0-9_-]+\.mjs$/,
  },
] as const;

const WORKBOX_PRECACHE_PREFIX = "workbox-precache-v2-";

/** Workbox's default precache name is scoped to the active service worker. */
export function getCurrentPrecacheCacheName(scope: string): string {
  return `${WORKBOX_PRECACHE_PREFIX}${scope}`;
}

/**
 * Read only the active service worker's Workbox precache. Other CacheStorage
 * entries may belong to an older release and cannot prove this release is ready.
 */
export async function getCurrentPrecacheUrls(
  cacheStorage: Pick<CacheStorage, "keys" | "open">,
  scope: string,
): Promise<string[]> {
  const cacheName = getCurrentPrecacheCacheName(scope);
  if (!(await cacheStorage.keys()).includes(cacheName)) return [];
  const cache = await cacheStorage.open(cacheName);
  return (await cache.keys()).map((request) => request.url);
}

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
  const missingLazyLocal = REQUIRED_LAZY_LOCAL_ASSETS.filter(
    ({ pattern }) => !paths.some((p) => pattern.test(p)),
  ).map(({ label }) => label);

  const missingDatasets = REQUIRED_LAZY_DATASET_PREFIXES.filter((prefix) => {
    const pattern = new RegExp(
      `/${prefix}(?:-[A-Za-z0-9_-]+)?\\.(?:js|json)$`,
    );
    return !paths.some((p) => pattern.test(p));
  });
  const missingAllLocal = [...missingLocal, ...missingLazyLocal];

  if (missingShell.length > 0) {
    return {
      status: "not_cached",
      missingShell,
      missingLocal: missingAllLocal,
      missingDatasets,
    };
  }

  if (missingAllLocal.length > 0 || missingDatasets.length > 0) {
    return {
      status: "partial",
      missingShell,
      missingLocal: missingAllLocal,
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
