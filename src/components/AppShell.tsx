import { useWorkspace } from "../data/workspace";
import { useState, useEffect, type ReactNode } from "react";
import {
  Waves,
  LayoutGrid,
  MapPinned,
  History,
  PanelsTopLeft,
  Files,
  MapPin,
} from "lucide-react";
import type { Settings } from "../types/aquifer";
import { DEFAULT_FRESHNESS_DAYS } from "../engine/spatial";

const labels = {
  overview: "Overview",
  map: "Well explorer",
  ingest: "Import data",
  replay: "Replay",
  cards: "Field cards",
};
const icons = [LayoutGrid, MapPinned, Files, History, PanelsTopLeft];
type Page = keyof typeof labels;

type CacheStatus = "checking" | "cached" | "partial" | "not_cached";

const REQUIRED_STATIC_ASSETS = [
  "/index.html",
  "/ocr/worker.min.js",
  "/ocr/tesseract-core-lstm.wasm.js",
  "/ocr/eng.traineddata.gz",
  "/fonts/bengali.woff2",
  "/fonts/devanagari.woff2",
];

/**
 * Verifies that the active service worker and Cache Storage contain the current
 * release's HTML shell, active JS/CSS bundle URLs from the live document, and
 * bundled offline OCR + font assets — rather than merely checking non-empty cache.
 */
async function checkOfflineCacheReady(): Promise<CacheStatus> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return "not_cached";
  }
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg || !reg.active || reg.active.state !== "activated") {
      return "not_cached";
    }
    if (typeof caches === "undefined") return "not_cached";

    const requiredUrls = new Set<string>(REQUIRED_STATIC_ASSETS);
    if (typeof document !== "undefined") {
      document
        .querySelectorAll<HTMLScriptElement>('script[type="module"][src]')
        .forEach((el) => {
          const url = new URL(el.src, location.origin);
          if (url.origin === location.origin) requiredUrls.add(url.pathname);
        });
      document
        .querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"][href]')
        .forEach((el) => {
          const url = new URL(el.href, location.origin);
          if (url.origin === location.origin) requiredUrls.add(url.pathname);
        });
    }

    let matched = 0;
    for (const assetPath of requiredUrls) {
      const hit =
        (await caches.match(assetPath, { ignoreSearch: true })) ??
        (assetPath === "/index.html"
          ? await caches.match("/", { ignoreSearch: true })
          : undefined);
      if (hit) matched++;
    }
    if (matched === requiredUrls.size) return "cached";
    return matched > 0 ? "partial" : "not_cached";
  } catch {
    return "not_cached";
  }
}

export default function AppShell({
  pages,
  settings,
  set,
  policyNotice,
  onDismissNotice,
}: {
  pages: Record<Page, ReactNode>;
  settings: Settings;
  set: (s: Settings) => void;
  policyNotice?: string;
  onDismissNotice?: () => void;
}) {
  const workspace = useWorkspace();
  const [cacheStatus, setCacheStatus] = useState<CacheStatus>("checking");

  useEffect(() => {
    let active = true;
    const refresh = () => {
      checkOfflineCacheReady().then((status) => {
        if (active) setCacheStatus(status);
      });
    };
    refresh();
    navigator.serviceWorker?.addEventListener("controllerchange", refresh);
    navigator.serviceWorker?.ready.then(refresh).catch(() => {});
    const timer = window.setTimeout(refresh, 2500);
    return () => {
      active = false;
      window.clearTimeout(timer);
      navigator.serviceWorker?.removeEventListener("controllerchange", refresh);
    };
  }, []);

  const [hash, change] = useState(location.hash);
  const [online, status] = useState(navigator.onLine);
  useEffect(() => {
    const update = () => {
      change(location.hash);
      window.scrollTo(0, 0);
    };
    const network = () => status(navigator.onLine);
    window.addEventListener("hashchange", update);
    window.addEventListener("online", network);
    window.addEventListener("offline", network);
    return () => {
      window.removeEventListener("hashchange", update);
      window.removeEventListener("online", network);
      window.removeEventListener("offline", network);
    };
  }, []);

  const keys = Object.keys(labels) as Page[];
  const page = keys.find((k) => "#" + k === hash.split("/")[0]) ?? "overview";
  const cacheLabel =
    cacheStatus === "cached"
      ? "Offline ready (cached)"
      : cacheStatus === "partial"
        ? "Partial cache (reload online)"
        : cacheStatus === "checking"
          ? "Checking cache…"
          : "Not yet cached";

  return (
    <>
      <header className="topNav">
        <div className="wrap bar">
          <strong>
            <Waves size={32} />
            Aquifer
          </strong>

          <nav className="primary">
            {keys.map((k, i) => {
              const Icon = icons[i];
              return (
                <a
                  key={k}
                  href={"#" + k}
                  aria-current={page === k ? "page" : undefined}
                >
                  <Icon />
                  {labels[k]}
                </a>
              );
            })}
          </nav>
          <span
            className="network"
            title="Offline operation requires one successful online load to populate the service-worker cache. Data is stored locally in this browser profile only."
          >
            {online ? "Online" : "Offline"} · {cacheLabel}
          </span>
        </div>
      </header>
      <div className="strip">
        <div className="wrap bar">
          {page === "overview" && (
            <div className="locationHeading">
              <p>
                <MapPin size={15} /> Araihazar, Bangladesh · Historical survey{" "}
                <a
                  href="https://doi.org/10.1016/j.scitotenv.2013.12.049"
                  target="_blank"
                  rel="noreferrer"
                >
                  2000–01 context
                </a>
              </p>
              <h1>Groundwater overview</h1>
            </div>
          )}
          {page !== "overview" && (
            <a className="counter" href="#replay">
              {workspace.plans.filter((p) => p.status === "suspended").length}{" "}
              suspended plans
            </a>
          )}
          <label>
            Arsenic threshold{" "}
            <select
              value={settings.threshold}
              onChange={(e) =>
                set({
                  ...settings,
                  threshold: +e.target.value as Settings["threshold"],
                })
              }
            >
              {[10, 50].map((n) => (
                <option key={n} value={n}>
                  {n} µg/L
                </option>
              ))}
            </select>
          </label>
          <label>
            Search radius{" "}
            <select
              value={settings.radius}
              onChange={(e) =>
                set({
                  ...settings,
                  radius: +e.target.value as Settings["radius"],
                })
              }
            >
              {[50, 100, 200].map((n) => (
                <option key={n} value={n}>
                  {n} m
                </option>
              ))}
            </select>
          </label>
          <label title="Demonstration freshness assumption — configurable policy, not a universal retesting standard.">
            Freshness policy{" "}
            <select
              value={settings.freshness_days ?? DEFAULT_FRESHNESS_DAYS}
              onChange={(e) =>
                set({
                  ...settings,
                  freshness_days: +e.target.value,
                })
              }
            >
              <option value={180}>180 days</option>
              <option value={365}>365 days (demo default)</option>
              <option value={730}>730 days</option>
            </select>
          </label>
        </div>
      </div>
      {policyNotice && (
        <div className="wrap" role="status" aria-live="polite" style={{ paddingTop: 10 }}>
          <p className="notice" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
            <span>{policyNotice}</span>
            {onDismissNotice && (
              <button className="plain" onClick={onDismissNotice}>
                Dismiss
              </button>
            )}
          </p>
        </div>
      )}
      <main
        className={
          page === "map"
            ? "workspace"
            : page === "overview"
              ? "dashboardHome"
              : "wrap"
        }
      >
        {keys.map((k) => (
          <div key={k} hidden={page !== k}>
            {k === "ingest" || k === "replay" || k === page ? pages[k] : null}
          </div>
        ))}
      </main>
    </>
  );
}
