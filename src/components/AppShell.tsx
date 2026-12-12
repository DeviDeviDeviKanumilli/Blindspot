import { useState, useEffect, type ReactNode } from "react";
import { Waves } from "lucide-react";
import type { Settings } from "../types/aquifer";
const labels = {
  ingest: "Ingest & OCR",
  map: "Map & budget",
  replay: "Invalidation & replay",
  cards: "Cards & manifest",
};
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
  const [hash, change] = useState(location.hash);
  const [online, status] = useState(navigator.onLine);
  useEffect(() => {
    const update = () => change(location.hash);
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
  const page = keys.find((k) => "#" + k === hash) ?? "ingest";
  return (
    <>
      <header>
        <strong>
          <Waves /> Aquifer
        </strong>
        <nav>
          {keys.map((k) => (
            <a
              key={k}
              href={"#" + k}
              aria-current={page === k ? "page" : undefined}
            >
              {labels[k]}
            </a>
          ))}
        </nav>
        <span>{online ? "Online" : "Offline"}</span>
      </header>
      <aside>
        Preview only · No field data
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
          Radius{" "}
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
      </aside>
      <main>{pages[page]}</main>
    </>
  );
}
