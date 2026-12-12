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
const labels = {
  overview: "Overview",
  map: "Well explorer",
  ingest: "Import data",
  replay: "Replay",
  cards: "Field cards",
};
const icons = [LayoutGrid, MapPinned, Files, History, PanelsTopLeft];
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
  const page = keys.find((k) => "#" + k === hash.split("/")[0]) ?? "overview";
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
          <span className="network">
            {online ? "Online" : "Offline"}
            {cached ? " · Cached" : ""}
          </span>
        </div>
      </header>
      <div className="strip">
        <div className="wrap bar">
          {page === "overview" && (
            <div className="locationHeading">
              <h1>
                <MapPin size={23} />
                Araihazar, Bangladesh
              </h1>
              <p>
                Historical arsenic readings ·{" "}
                <a
                  href="https://doi.org/10.1016/j.scitotenv.2013.12.049"
                  target="_blank"
                  rel="noreferrer"
                >
                  Original survey 2000–01
                </a>{" "}
                · Individual test dates unavailable
              </p>
            </div>
          )}
          {page !== "overview" && (
            <a className="counter" href="#replay">
              {workspace.plans.filter((p) => p.status === "suspended").length}{" "}
              suspended household plans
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
        </div>
      </div>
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
