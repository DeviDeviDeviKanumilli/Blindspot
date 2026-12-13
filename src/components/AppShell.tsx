import { lazy, Suspense } from "react";
import AquiferMark from "./AquiferMark";
import Landing from "../views/Landing";
import { useWorkspace } from "../data/workspace";
import { useState, useEffect, type ReactNode } from "react";
import {
  Globe2 as MapIcon,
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
  getCurrentPrecacheUrls,
  type OfflineCacheAudit,
  type OfflineCacheStatus,
} from "../engine/offlineCache";

const Globe = lazy(() => import("../views/Globe"));
const labels = {
  map: "Explore",
  ingest: "Import",
  replay: "Review",
  cards: "Field cards",
};
const icons = [MapIcon, FileUp, History, PanelsTopLeft];
type Page = keyof typeof labels | "stations" | "overview";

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

    const cachedUrls = await getCurrentPrecacheUrls(caches, reg.scope);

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
    const section = hash.match(
      /^#replay\/(queue|calibration|top-villages)$/,
    )?.[1];
    if (section)
      requestAnimationFrame(() =>
        document.getElementById(section)?.scrollIntoView(),
      );
  }, [hash]);

  if (!hash || hash === "#home") return <Landing />;
  const route = hash.slice(1).split("/")[0];
  const page: Page =
    hash === "#replay/india"
      ? "stations"
      : hash === "#replay/overview" || hash === "#replay/trends"
        ? "overview"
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
        <a className="aqlogo" href="#home" aria-label="Aquifer home">
          <AquiferMark />
          Aquifer
        </a>
        <div className="aqnav" role="navigation" aria-label="Workspace">
          {(Object.keys(labels) as (keyof typeof labels)[]).map((k, i) => {
            const Icon = icons[i];
            return (
              <a
                key={k}
                aria-current={
                  (page === "stations" || page === "overview"
                    ? "replay"
                    : page) === k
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
          <span>Settings</span>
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
      <main
        className={page === "map" ? "mapMain" : "wrap fieldMain"}
        data-page={page}
      >
        {(page === "replay" || page === "stations" || page === "overview") && (
          <div className="reviewTabs">
            <a href="#replay" aria-current={page === "replay"}>
              Field review
            </a>
            <a href="#replay/overview" aria-current={page === "overview"}>
              Dashboard
            </a>
            <a href="#replay/india" aria-current={page === "stations"}>
              India station history
            </a>
          </div>
        )}
        {hash === "#map" && (
          <Suspense fallback={<div className="spatial">Loading globe…</div>}>
            <Globe />
          </Suspense>
        )}
        {(Object.keys(pages) as Page[]).map((k) => (
          <div key={k} hidden={page !== k || (k === "map" && hash === "#map")}>
            {(page === k || k === "map" || k === "ingest" || k === "replay") &&
              (k !== "map" || hash !== "#map") &&
              pages[k]}
          </div>
        ))}
      </main>
    </>
  );
}
