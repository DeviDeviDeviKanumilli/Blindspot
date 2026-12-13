import { useWorkspace } from "../data/workspace";
import { useState, useEffect, type ReactNode } from "react";
import {
  Map as MapIcon,
  FileUp,
  History,
  PanelsTopLeft,
  CloudOff,
  SlidersHorizontal,
  X,
} from "lucide-react";
import type { Settings } from "../types/aquifer";
import { DEFAULT_FRESHNESS_DAYS } from "../engine/spatial";
import {
  evaluateOfflineCacheEntries,
  type OfflineCacheAudit,
  type OfflineCacheStatus,
} from "../engine/offlineCache";

const labels = {
  map: "Explore",
  ingest: "Import",
  replay: "Review",
  cards: "Field cards",
};
const icons = [MapIcon, FileUp, History, PanelsTopLeft];
type Page = keyof typeof labels | "stations";

async function checkOfflineCacheReady(): Promise<{
  status: OfflineCacheStatus;
  audit?: OfflineCacheAudit;
}> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return { status: "not_cached" };
  }
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg || !reg.active || reg.active.state !== "activated") {
      return { status: "not_cached" };
    }
    if (typeof caches === "undefined") return { status: "not_cached" };

    const shellUrls: string[] = [];
    if (typeof document !== "undefined") {
      document
        .querySelectorAll<HTMLScriptElement>('script[type="module"][src]')
        .forEach((s) => {
          if (s.src) shellUrls.push(s.src);
        });
      document
        .querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"][href]')
        .forEach((l) => {
          if (l.href) shellUrls.push(l.href);
        });
    }

    const keys = await caches.keys();
    const cachedUrls: string[] = [];
    for (const key of keys) {
      const cache = await caches.open(key);
      const reqs = await cache.keys();
      for (const req of reqs) cachedUrls.push(req.url);
    }

    const audit = evaluateOfflineCacheEntries(cachedUrls, shellUrls);
    return { status: audit.status, audit };
  } catch {
    return { status: "not_cached" };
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
  const [cacheState, setCacheState] = useState<{
    status: OfflineCacheStatus;
    audit?: OfflineCacheAudit;
  }>({ status: "checking" });

  useEffect(() => {
    let active = true;
    const refresh = () => {
      checkOfflineCacheReady().then((next) => {
        if (active) setCacheState(next);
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

  const [policy, showPolicy] = useState(false);
  useEffect(() => {
    if (!policy) return;
    const dismiss = (event: PointerEvent) => {
      if (!(event.target as Element).closest(".aqpolicy,.policyButton"))
        showPolicy(false);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [policy]);
  useEffect(() => {
    showPolicy(false);
    if (hash === "#replay/calibration")
      requestAnimationFrame(() =>
        document.getElementById("calibration")?.scrollIntoView(),
      );
  }, [hash]);

  const route = hash.slice(1).split("/")[0];
  const page: Page =
    hash === "#replay/india"
      ? "stations"
      : Object.hasOwn(labels, route)
        ? (route as Page)
        : "map";
  const count = workspace.plans.filter((p) => p.status === "suspended").length;

  const missingCount =
    (cacheState.audit?.missingLocal.length ?? 0) +
    (cacheState.audit?.missingDatasets.length ?? 0);
  const cacheLabel =
    cacheState.status === "cached"
      ? "Offline ready (app, OCR & datasets cached)"
      : cacheState.status === "partial"
        ? `Partially cached (${missingCount} dataset/OCR asset${missingCount === 1 ? "" : "s"} missing)`
        : cacheState.status === "checking"
          ? "Checking offline cache…"
          : "Not cached for offline";

  return (
    <>
      <div className="aqbar">
        <a className="aqlogo" href="#map" aria-label="Aquifer map">
          <svg
            viewBox="0 0 34 36"
            width="32"
            height="34"
            fill="none"
            aria-hidden="true"
          >
            <path
              fill="#087870"
              d="M17 1C12 8 3 16 3 22a14 14 0 0 0 28 0C31 16 22 8 17 1"
            />
            <path
              d="M3 23c11 0 12-9 24-10M4 29c13-1 14-10 27-10M10 34c9-2 12-9 21-9"
              stroke="white"
              strokeWidth="2.1"
            />
          </svg>
          Aquifer
        </a>
        <div className="aqnav">
          {(Object.keys(labels) as (keyof typeof labels)[]).map((k, i) => {
            const Icon = icons[i];
            return (
              <a
                key={k}
                aria-current={
                  (page === "stations" ? "replay" : page) === k
                    ? "page"
                    : undefined
                }
                href={"#" + k}
              >
                <Icon />
                {labels[k]}
                {k === "replay" && count > 0 && (
                  <b title="Suspended plans">{count}</b>
                )}
              </a>
            );
          })}
        </div>
        {!online && (
          <span className="offline">
            <CloudOff />
            Offline
          </span>
        )}
        <button
          className="policyButton"
          title="Workspace settings"
          aria-label="Workspace settings"
          aria-expanded={policy}
          onClick={() => showPolicy(!policy)}
        >
          <SlidersHorizontal />
        </button>
      </div>
      {policy && (
        <div
          className="aqpolicy"
          onKeyDown={(e) => {
            if (e.key === "Escape") showPolicy(false);
          }}
        >
          <div className="drawerTitle">
            <h2>Workspace settings</h2>
            <button
              autoFocus
              aria-label="Close settings"
              onClick={() => showPolicy(false)}
            >
              <X />
            </button>
          </div>
          <p data-cache-status={cacheState.status}>
            {online ? "Online" : "Offline"} · {cacheLabel}
          </p>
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

          <p>
            Changing these settings rechecks active plans atomically. Freshness
            is a configurable demonstration policy.
          </p>
        </div>
      )}
      {policyNotice && (
        <div className="policyNote" role="status">
          {policyNotice}
          <button onClick={onDismissNotice}>
            <X />
          </button>
        </div>
      )}
      <main className={page === "map" ? "mapMain" : "wrap fieldMain"}>
        {(page === "replay" || page === "stations") && (
          <div className="reviewTabs">
            <a href="#replay" aria-current={page === "replay"}>
              Field review
            </a>
            <a href="#replay/india" aria-current={page === "stations"}>
              India station history
            </a>
          </div>
        )}
        {(Object.keys(pages) as Page[]).map((k) => (
          <div key={k} hidden={page !== k}>
            {(page === k || k === "map" || k === "ingest" || k === "replay") &&
              pages[k]}
          </div>
        ))}
      </main>
    </>
  );
}
