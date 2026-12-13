import { useWorkspace } from "../data/workspace";
import { useState, useEffect, type ReactNode } from "react";
import type { Settings } from "../types/aquifer";
const labels = {
  overview: "Overview",
  map: "Well explorer",
  ingest: "Import data",
  replay: "Replay",
  cards: "Field cards",
};
type Page = keyof typeof labels;
export default function AppShell({
  pages,
  tools,
  settings,
  set,
}: {
  tools: Partial<Record<Page, ReactNode>>;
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
            <svg
              aria-hidden="true"
              viewBox="0 0 36 36"
              width="34"
              height="34"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
            >
              {[0, 1, 2, 3, 4].map((i) => (
                <path
                  key={i}
                  d="M2 13C10 13 10 4 18 4S26 13 34 13"
                  transform={`translate(0 ${i * 4.6})`}
                />
              ))}
            </svg>
            Aquifer
          </strong>

          <nav className="primary">
            {keys.map((k) => {
              return (
                <a
                  key={k}
                  href={"#" + k}
                  aria-current={page === k ? "page" : undefined}
                >
                  {labels[k]}
                </a>
              );
            })}
          </nav>
          <span className="network" data-online={online}>
            {online ? "Online" : "Offline"}
            {cached ? " · Cached" : ""}
          </span>
        </div>
      </header>
      <div className="strip" data-page={page}>
        <div className="wrap bar">
          {page === "overview" && (
            <div className="locationHeading">
              <p>
                Groundwater survey
                <a
                  href="https://doi.org/10.1016/j.scitotenv.2013.12.049"
                  target="_blank"
                  rel="noreferrer"
                >
                  2000–01 ↗
                </a>
              </p>
              <h1>Araihazar, Bangladesh</h1>
            </div>
          )}
          {tools[page]}
          {page !== "overview" &&
            workspace.plans.some((p) => p.status === "suspended") && (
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
          {page !== "cards" && (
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
          )}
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
