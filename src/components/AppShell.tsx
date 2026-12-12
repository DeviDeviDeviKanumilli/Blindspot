import { useWorkspace } from "../data/workspace";
import { useState, useEffect, type ReactNode } from "react";
import {
  Waves,
  LayoutDashboard,
  History,
  PanelsTopLeft,
  Files,
  SlidersHorizontal,
} from "lucide-react";
import type { Settings } from "../types/aquifer";
const labels = {
  map: "Dashboard",
  ingest: "Import data",
  replay: "Replay",
  cards: "Field cards",
};
const icons = [LayoutDashboard, Files, History, PanelsTopLeft];
type Page = keyof typeof labels;
export default function AppShell({
  pages,
  settings,
  set,
}: {
  pages: Record<Page, ReactNode>;
  settings: Settings;
  set: (s: Settings) => void;
}) {
  const workspace = useWorkspace();
  const [cached, cache] = useState(false);
  useEffect(() => {
    navigator.serviceWorker?.ready.then(() => cache(true));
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
  const page = keys.find((k) => "#" + k === hash) ?? "map";
  return (
    <>
      <header>
        <div className="wrap bar">
          <strong>
            <Waves size={32} />
            Aquifer
          </strong>
          <small>Workspace</small>
          <nav>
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
          <svg className="tides" viewBox="0 0 220 170" aria-hidden="true">
            {Array.from({ length: 25 }, (_, i) => (
              <path
                key={i}
                d={`M-10 ${15 + 4 * i} C65 ${130 + 2 * i},135 ${-60 + 7 * i},230 ${53 + 4 * i}`}
                fill="none"
                stroke="currentColor"
              />
            ))}
          </svg>
          <span className="network">
            {online ? "Online" : "Offline"}
            {cached ? " · Cached" : ""}
          </span>
        </div>
      </header>
      <div className="strip">
        <div className="wrap bar">
          <b className="crumb">
            Workspace <i>/</i> {labels[page]}
          </b>
          <SlidersHorizontal />
          <a className="counter" href="#replay">
            {workspace.plans.filter((p) => p.status === "suspended").length}{" "}
            suspended
          </a>
          <label>
            Threshold{" "}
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
        </div>
      </div>
      <main className="wrap">
        {keys.map((k) => (
          <div key={k} hidden={page !== k}>
            {k === "ingest" || k === "replay" || k === page ? pages[k] : null}
          </div>
        ))}
      </main>
    </>
  );
}
