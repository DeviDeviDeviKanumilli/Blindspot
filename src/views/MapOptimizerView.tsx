import { remember } from "../data/session";
import {
  cameFromAtlas,
  isAtlasHash,
  markNavigatedFromAtlas,
} from "../data/atlasAdapter";
import { useCallback, useRef, useEffect, useMemo, useState } from "react";
import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Search,
  X,
  MapPin,
  ChevronDown,
  SlidersHorizontal,
  Info,
  ClipboardList,
  ChevronUp,
  Check,
  Database,
  ArrowLeft,
} from "lucide-react";
import type { Settings } from "../types/aquifer";
import { useWorkspace } from "../data/workspace";
import {
  MAP_DATASETS,
  loadMapDataset,
  type LoadedDataset,
  type MapDatasetId,
} from "../data/registry";
import {
  accessible,
  classifyAtThreshold,
  freshnessDaysFrom,
  distanceMeters,
  hasRoutingCoordinates,
  indexNearby,
  evaluateEvidence,
  findAlternatives,
  isDemoSource,
  isHistoricalSource,
  isLowerArsenicEvidence,
  latest,
  stale,
  type ThresholdClassification,
} from "../engine/spatial";
import { optimize } from "../engine/greedyCoverage";
import { csv } from "../components/export";
import { SurveyMap } from "../components/SurveyMap";
import {
  openCards,
  toggleCardId,
  useCardSelection,
} from "../cards/selection.ts";

export type Well = {
  id: string;
  place: string;
  value: number;
  lat: number;
  lng: number;
  rank?: number;
  classification?: ThresholdClassification;
  displayValue?: string;
};

type ExplorerMode = MapDatasetId | "local";

const fmt = (n: number) => n.toLocaleString("en-US");
const pageSize = 30;

function parseInitialMode(): { mode: ExplorerMode; wellId: string } {
  if (isAtlasHash(location.hash)) {
    return { mode: "bd-araihazar", wellId: "" };
  }
  const parts = location.hash.startsWith("#map/")
    ? location.hash.split("/")
    : [];
  const second = parts[1] === "us" ? "us-usgs-wqp" : parts[1] || "";
  let wellId = parts[2] || "";
  try {
    wellId = decodeURIComponent(wellId);
  } catch {
    /* malformed incoming ID */
  }
  if (second === "local") return { mode: "local", wellId };
  if (MAP_DATASETS.some((d) => d.id === second)) {
    return {
      mode: second as MapDatasetId,
      wellId,
    };
  }
  return { mode: "bd-araihazar", wellId: second };
}

export default function MapView({
  settings,
  budget,
  set,
  update,
}: {
  settings: Settings;
  budget: number;
  update: (s: Settings) => void;
  set: (n: number) => void;
}) {
  const local = useWorkspace();
  const initial = useMemo(parseInitialMode, []);
  type Panel =
    "search" | "datasets" | "filter" | "info" | "plan" | "record" | "";
  const [panel, show] = useState<Panel>(
    initial.wellId === "plan" ? "plan" : initial.wellId ? "record" : "",
  );
  const [expanded, expand] = useState(false);
  const [grouped, group] = useState(true);
  const [zoomRequest, zoomIn] = useState(0);
  const [retry, attempt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const back = useRef<Panel>("");
  const [mode, choose] = useState<ExplorerMode>(initial.mode);
  const [selected, pick] = useState(
    initial.wellId === "plan" ? "" : initial.wellId,
  );
  const [priorityOnly, restrict] = useState(false);
  const [query, search] = useState("");
  const [scope, filter] = useState("all");
  const drawer = useRef<HTMLElement>(null);
  const spatial = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const resize = () => {
      const el = spatial.current;
      if (!el) return;
      if (
        document.activeElement === input.current &&
        window.innerWidth < 760 &&
        viewport.height < window.innerHeight - 100
      ) {
        el.style.height =
          Math.max(
            206,
            viewport.height -
              el.getBoundingClientRect().top +
              viewport.offsetTop,
          ) + "px";
        el.dataset.typing = "true";
      } else {
        el.style.removeProperty("height");
        delete el.dataset.typing;
      }
    };
    viewport.addEventListener("resize", resize);
    window.addEventListener("focusout", resize);
    return () => {
      viewport.removeEventListener("resize", resize);
      window.removeEventListener("focusout", resize);
    };
  }, []);
  useEffect(() => {
    if (panel && panel !== "search")
      drawer.current?.focus({ preventScroll: true });
  }, [panel]);
  const [order, sort] = useState("rank");
  const [page, go] = useState(0);
  const [cardSelect, setCardSelect] = useState(false);
  const [hoveredId, setHoveredId] = useState("");
  const cardState = useCardSelection();
  const cardIds = useMemo(
    () => new Set(cardState.selected[mode]),
    [cardState, mode],
  );

  const [loaded, setLoaded] = useState<LoadedDataset | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  function switchTo(next: ExplorerMode, id = "") {
    setCardSelect(false);
    choose(next);
    pick(id === "plan" ? "" : id);
    search("");
    filter("all");
    go(0);
    restrict(false);
    back.current = "";
    show(id === "plan" ? "plan" : id ? "record" : "");
    expand(false);
    window.history.replaceState(
      null,
      "",
      "#map/" + next + (id ? "/" + encodeURIComponent(id) : ""),
    );
  }
  useEffect(() => {
    const sync = () => {
      if (isAtlasHash(location.hash)) return;
      if (location.hash.startsWith("#map/")) {
        const { mode, wellId } = parseInitialMode();
        switchTo(mode, wellId);
      }
    };
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  const inspect = useCallback(
    (id: string) => {
      if (panel !== "record")
        back.current = panel === "search" || panel === "plan" ? panel : "";
      pick(id);
      show("record");
      expand(false);
      input.current?.blur();
    },
    [panel],
  );
  function close() {
    if (panel === "plan") {
      location.hash = "map/" + mode;
      return;
    }
    if (panel === "record") {
      pick("");
      show(back.current);
      back.current = "";
    } else show("");
    expand(false);
    input.current?.blur();
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.defaultPrevented &&
        !e.isComposing &&
        !(
          e.target instanceof Element &&
          e.target.closest("input, select, textarea, [contenteditable]")
        ) &&
        !document.querySelector(".aqpolicy,.baseMenu") &&
        input.current?.offsetWidth
      ) {
        e.preventDefault();
        input.current.focus();
        input.current.select();
      }
      if (!panel) return;
      if (
        e.key === "Escape" &&
        !document.querySelector(".aqpolicy,.baseMenu") &&
        document.querySelector(".spatial")?.clientWidth
      )
        close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [panel]);
  const planning =
    panel === "plan" || (panel === "record" && back.current === "plan");
  const isLocal = mode === "local";

  useEffect(() => {
    if (isLocal) {
      setLoaded(null);
      setLoadError("");
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoaded(null);
    setLoading(true);
    setLoadError("");
    loadMapDataset(mode)
      .then((ds) => {
        if (!cancelled) {
          setLoaded(ds);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoaded(null);
          setLoadError(
            "Could not load these observations. Reconnect and try again.",
          );
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [mode, isLocal, retry]);

  const descriptor = MAP_DATASETS.find((d) => d.id === mode);
  const supportsOptimization =
    isLocal ||
    (descriptor?.supportedModes.includes("spatial_optimization") ?? false);
  const demand =
    priorityOnly && settings.threshold === 10 ? 50 : settings.threshold;
  const freshnessDays = freshnessDaysFrom(settings);

  const batch = useMemo(() => {
    if (!isLocal) {
      return loaded?.descriptor.id === mode
        ? loaded.batch
        : { sources: [], measurements: [] };
    }
    // Strictly isolate fictional DEMO- and historical records from local operational imports.
    const realSources = local.sources.filter(
      (s) => !isDemoSource(s) && !isHistoricalSource(s),
    );
    const realIds = new Set(realSources.map((s) => s.source_id));
    return {
      sources: realSources,
      measurements: local.measurements.filter((m) => realIds.has(m.source_id)),
    };
  }, [isLocal, loaded, local, mode]);

  const levels = useMemo(
    () => latest(batch.measurements, settings.threshold),
    [batch, settings.threshold],
  );

  const operationalEligibleCount = useMemo(() => {
    if (!isLocal || !batch.sources.length) return 0;
    const evMap = evaluateEvidence(batch.measurements, settings.threshold);
    return batch.sources.filter(
      (s) =>
        s.source_type === "drinking_well" &&
        !isDemoSource(s) &&
        !isHistoricalSource(s) &&
        hasRoutingCoordinates(s, false) &&
        accessible(s) &&
        isLowerArsenicEvidence(evMap.get(s.source_id), settings),
    ).length;
  }, [isLocal, batch, settings]);

  const { result } = useMemo(() => {
    if (!planning || !supportsOptimization || !batch.sources.length) {
      return {
        result: {
          source_ids: [] as string[],
          greedy: 0,
          density: 0,
          random_mean: 0,
        },
        optMs: 0,
      };
    }
    const t0 = performance.now();
    const res = optimize(batch, budget, settings, {
      demandThreshold: demand,
      mode: isLocal ? "pending_screening" : "historical",
    });
    return { result: res, optMs: performance.now() - t0 };
  }, [
    planning,
    supportsOptimization,
    batch,
    budget,
    settings,
    demand,
    isLocal,
  ]);

  const sourceMap = useMemo(
    () => new Map(batch.sources.map((s) => [s.source_id, s])),
    [batch.sources],
  );

  const rows = useMemo(() => {
    const rankMap = new Map(result.source_ids.map((id, i) => [id, i + 1]));
    return batch.sources
      .filter((s) => levels.has(s.source_id))
      .map((s) => {
        const meta = loaded?.metaById.get(s.source_id);
        const reading = levels.get(s.source_id)!;
        const classification = classifyAtThreshold(reading, settings.threshold);
        const dl = reading.detection_limit_ug_l;
        const displayValue = reading.censored
          ? dl != null && dl > 0
            ? classification === "indeterminate"
              ? `< ${dl} µg/L (indeterminate)`
              : `< ${dl} µg/L`
            : `${reading.qualifier || "ND"} (no DL · indeterminate)`
          : `${reading.normalized_ug_l} µg/L`;
        return {
          id: s.source_id,
          place: isLocal
            ? s.namespace
              ? `${s.namespace} · ${s.country}`
              : s.country !== "unknown"
                ? s.country
                : ""
            : meta?.place || "",
          lat: s.latitude,
          lng: s.longitude,
          value: reading.censored ? Number.NaN : reading.normalized_ug_l,
          classification,
          displayValue,
          rank: rankMap.get(s.source_id),
        };
      })
      .sort((a, b) => {
        const ra = a.rank ?? Infinity;
        const rb = b.rank ?? Infinity;
        if (ra !== rb) return ra - rb;
        const va = Number.isFinite(a.value) ? a.value : -Infinity;
        const vb = Number.isFinite(b.value) ? b.value : -Infinity;
        return vb - va;
      });
  }, [batch, isLocal, loaded, levels, result, settings.threshold]);

  const regionalSummary = useMemo(() => {
    if (panel !== "info" || !rows.length) return [];
    const groups = new Map<
      string,
      { name: string; total: number; above: number; indeterminate: number }
    >();
    for (const r of rows) {
      const name = r.place || "Unrecorded";
      const entry = groups.get(name) ?? {
        name,
        total: 0,
        above: 0,
        indeterminate: 0,
      };
      entry.total++;
      if (r.classification === "exceeds") entry.above++;
      else if (r.classification === "indeterminate") entry.indeterminate++;
      groups.set(name, entry);
    }
    return [...groups.values()].sort(
      (a, b) =>
        b.above - a.above ||
        b.above / Math.max(1, b.total - b.indeterminate) -
          a.above / Math.max(1, a.total - a.indeterminate),
    );
  }, [panel, rows]);

  const chosen = rows.find((r) => r.id === selected);
  const chosenSource = chosen ? sourceMap.get(chosen.id) : undefined;
  const chosenMeta =
    chosen && !isLocal ? loaded?.metaById.get(chosen.id) : undefined;
  const chosenReading = chosen ? levels.get(chosen.id) : undefined;
  const above = rows.filter((r) => r.classification === "exceeds").length;
  const indeterminateCount = rows.filter(
    (r) => r.classification === "indeterminate",
  ).length;
  const determinateTotal = rows.length - indeterminateCount;

  const matches = useMemo(() => {
    const text = query.toLowerCase().trim();
    const list = rows.filter((r) => {
      const sampleName = !isLocal
        ? (loaded?.metaById.get(r.id)?.sampleName ?? "")
        : "";
      const textHit =
        !text ||
        (r.id + " " + r.place + " " + sampleName).toLowerCase().includes(text);
      if (!textHit) return false;
      if (scope === "all") return true;
      if (scope === "plan") return !!r.rank;
      if (scope === "above") return r.classification === "exceeds";
      if (scope === "indeterminate")
        return r.classification === "indeterminate";
      return r.classification === "at_or_below";
    });
    if (order !== "rank") {
      list.sort((a, b) => {
        const va = Number.isFinite(a.value) ? a.value : -Infinity;
        const vb = Number.isFinite(b.value) ? b.value : -Infinity;
        return order === "asc" ? va - vb : vb - va;
      });
    }
    return list;
  }, [rows, scope, query, order, isLocal, loaded]);

  const current = Math.min(
    page,
    Math.max(0, Math.ceil(matches.length / pageSize) - 1),
  );
  const offset = current * pageSize;
  const plan = rows.filter((r) => r.rank).sort((a, b) => a.rank! - b.rank!);
  const near = useMemo(() => {
    if (!chosenSource || !supportsOptimization) return [];
    if (isLocal)
      return findAlternatives(
        chosenSource,
        batch.sources,
        evaluateEvidence(batch.measurements, settings.threshold),
        settings,
      ).map((a) => ({ id: a.source.source_id, d: a.distance_m }));
    return indexNearby(
      batch.sources,
      settings.radius,
    )(chosenSource)
      .filter((s) => {
        if (s.source_id === chosenSource.source_id) return false;
        const reading = levels.get(s.source_id);
        return (
          reading !== undefined &&
          classifyAtThreshold(reading, settings.threshold) === "at_or_below"
        );
      })
      .map((s) => ({ id: s.source_id, d: distanceMeters(chosenSource, s) }))
      .sort((a, b) => a.d - b.d);
  }, [chosenSource, batch, isLocal, supportsOptimization, levels, settings]);

  const pixel = descriptor?.category === "global_pixel_synthesis";
  const unit = pixel ? "pixels" : "wells";
  const visible = useMemo(
    () =>
      planning || scope === "all"
        ? rows
        : rows.filter((r) =>
            scope === "above"
              ? r.classification === "exceeds"
              : scope === "indeterminate"
                ? r.classification === "indeterminate"
                : r.classification === "at_or_below",
          ),
    [planning, scope, rows],
  );
  const threshold = (
    <label>
      Arsenic threshold
      <select
        aria-label="Arsenic threshold"
        value={settings.threshold}
        onChange={(e) =>
          update({
            ...settings,
            threshold: +e.target.value as Settings["threshold"],
          })
        }
      >
        {[10, 50].map((v) => (
          <option value={v} key={v}>
            {v} µg/L
          </option>
        ))}
      </select>
    </label>
  );
  const open = (p: Panel) => {
    if (planning) return;

    show(p === panel ? "" : p);
    expand(false);
  };
  const titles = {
    search: "Search results",
    datasets: "Datasets",
    info: "Dataset details",
    plan: "Inspection results",
    filter: "Map filters",
    record: pixel ? "Regional pixel" : "Well details",
    "": "",
  };
  const exportPlanCsv = () =>
    csv(
      `inspections-${mode}`,
      plan.map((r) => {
        const src = sourceMap.get(r.id);
        const m = levels.get(r.id);
        return {
          data_scope: isLocal ? "operational_pending" : "historical",
          dataset_id: mode,
          method: m?.method ?? "unknown",
          rank: r.rank,
          id: r.id,
          external_id: src?.external_id ?? r.id,
          locality: r.place,
          latitude: r.lat,
          longitude: r.lng,
          arsenic_ug_l: r.value,
          threshold_ug_l: settings.threshold,
          demand_cutoff_ug_l: demand,
          straight_line_radius_m: settings.radius,
          verification_status: isLocal
            ? (m?.verification_status ?? "pending_review")
            : "historical_unverified",
          access_status: src?.sharing_status ?? "unknown",
          action: "Verify access and retest before operational use",
          provenance:
            descriptor?.citation ?? src?.provenance ?? "Local browser import",
          license: descriptor?.license ?? "Local user data",
        };
      }),
    );
  useEffect(() => {
    if (
      supportsOptimization &&
      rows.length &&
      location.hash.startsWith("#map/") &&
      !isAtlasHash(location.hash)
    ) {
      remember("aqPlanner", "#map/" + mode + "/plan");
      window.dispatchEvent(new Event("surveychange"));
    }
  }, [mode, rows.length, supportsOptimization]);
  return (
    <>
      {planning && (
        <header className="planControls" aria-label="Inspection planner controls">
          <div className="planSurvey">
            <span className="planTag">Survey</span>
            <select
              aria-label="Planning survey"
              value={mode}
              onChange={(e) =>
                (location.hash = "map/" + e.target.value + "/plan")
              }
            >
              {MAP_DATASETS.filter((d) =>
                d.supportedModes.includes("spatial_optimization"),
              ).map((d) => (
                <option value={d.id} key={d.id}>
                  {d.shortName}
                </option>
              ))}
              <option value="local">Local imports</option>
            </select>
          </div>
          <div className="planParams">
            <div className="planControlGroup">
              <span className="planTag">Threshold</span>
              <div
                className="planSeg"
                role="group"
                aria-label="Arsenic threshold"
              >
                {([10, 50] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={settings.threshold === v}
                    onClick={() => update({ ...settings, threshold: v })}
                  >
                    {v} µg/L
                  </button>
                ))}
              </div>
            </div>
            <div className="planControlGroup">
              <span className="planTag">Radius</span>
              <div className="planSeg" role="group" aria-label="Search radius">
                {([50, 100, 200] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={settings.radius === v}
                    onClick={() => update({ ...settings, radius: v })}
                  >
                    {v} m
                  </button>
                ))}
              </div>
            </div>
            <label className="planControlGroup planBudget">
              <span className="planTag">Budget</span>
              <select
                aria-label="Budget"
                value={budget}
                onChange={(e) => set(+e.target.value)}
              >
                {[5, 10, 20, 50, 100].map((n) => (
                  <option key={n} value={n}>
                    {n} sites
                  </option>
                ))}
              </select>
            </label>
            {settings.threshold === 10 && (
              <label className="check planPriority">
                <input
                  type="checkbox"
                  checked={priorityOnly}
                  onChange={(e) => restrict(e.target.checked)}
                />
                <span>Prioritize &gt;50 µg/L</span>
              </label>
            )}
          </div>
          <div className="planActions">
            <button
              type="button"
              className="planSecondary"
              disabled={!plan.length}
              onClick={exportPlanCsv}
              title="Export ranked sites as CSV"
            >
              <Download size={14} aria-hidden />
              CSV
            </button>
            {!pixel && (
              <button
                type="button"
                className="export"
                disabled={!plan.length}
                onClick={() => {
                  openCards(
                    mode,
                    plan.map((r) => r.id),
                    true,
                    mode +
                      "|" +
                      plan.length +
                      " ranked sites · " +
                      settings.radius +
                      " m · " +
                      settings.threshold +
                      " µg/L",
                  );
                }}
              >
                Create {plan.length} cards
              </button>
            )}
          </div>
        </header>
      )}
      <div
        ref={spatial}
        data-planning={planning}
        data-pixel={pixel}
        className="spatial"
        data-panel={panel}
        data-expanded={expanded}
      >
        {(loaded?.descriptor.id === mode || isLocal) && (
          <SurveyMap
            zoomRequest={zoomRequest}
            key={mode}
            mode={mode}
            rows={visible}
            all={rows}
            cardIds={cardIds}
            selected={chosen}
            hoveredId={hoveredId}
            onHover={setHoveredId}
            pick={(id) => {
              if (cardSelect && !pixel) toggleCardId(mode, id);
              else inspect(id);
            }}
            threshold={settings.threshold}
            grouped={grouped}
            planning={planning}
            radius={settings.radius}
            open={!!panel && !planning}
            expanded={expanded}
          />
        )}
        {!planning && (
          <button className="surveyStatus" onClick={() => open("filter")}>
            {pixel ? "Aggregate pixels" : isLocal ? "Local" : "Historical"} ·{" "}
            {settings.threshold} µg/L ·{" "}
            {scope === "all"
              ? "All"
              : scope === "below"
                ? "At or below"
                : scope}{" "}
            · {fmt(visible.length)}{" "}
            {visible.length === 1 ? (pixel ? "pixel" : "well") : unit}
          </button>
        )}
        <div className="floatTools">
          <div className="findBar">
            <Search />
            <input
              ref={input}
              aria-label="Search records"
              aria-keyshortcuts="/"
              placeholder={
                pixel ? "Search pixel ID or region" : "Search well ID or place"
              }
              value={query}
              onFocus={() => {
                show("search");
                expand(false);
              }}
              onChange={(e) => {
                search(e.target.value);
                show("search");
                go(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && matches[0]) inspect(matches[0].id);
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  document
                    .querySelector<HTMLButtonElement>(".hitList button")
                    ?.focus();
                }
              }}
            />
            {!query && <kbd aria-hidden="true">/</kbd>}
            {query && (
              <button
                aria-label="Clear search"
                onClick={() => {
                  search("");
                  input.current?.focus();
                }}
              >
                <X />
              </button>
            )}
            <button
              className="sliders"
              aria-label="Map filters"
              aria-pressed={scope !== "all" || panel === "filter"}
              title="Map filters"
              onClick={() => open("filter")}
            >
              <SlidersHorizontal />
            </button>
          </div>
          <button
            className="sourceBtn"
            aria-expanded={panel === "datasets"}
            onClick={() => open("datasets")}
          >
            <Database />
            <span>
              {descriptor?.shortName || "Local imports"}
              <small>{descriptor?.categoryLabel || "Browser records"}</small>
            </span>
            <ChevronDown />
          </button>
        </div>
        {!pixel && (
          <button
            className="cardMode"
            title="Toggle records by clicking individual wells"
            aria-pressed={cardSelect}
            onClick={() => setCardSelect((on) => !on)}
          >
            {cardSelect ? "Done selecting" : "Select for cards"}
          </button>
        )}
        {supportsOptimization && rows.length > 0 && (
          <button
            aria-expanded={panel === "plan"}
            className="planBtn"
            onClick={() => {
              location.hash = "map/" + mode + "/plan";
            }}
          >
            <ClipboardList />
            <span>
              Plan<span> inspections</span>
            </span>
          </button>
        )}
        {!pixel && (cardState.selected[mode]?.length ?? 0) > 0 && (
          <button className="cardChip" onClick={() => openCards(mode)}>
            {cardState.selected[mode]!.length} field cards
          </button>
        )}
        {!!panel && (
          <section
            ref={drawer}
            tabIndex={-1}
            className="mapDrawer"
            aria-label={titles[panel]}
            key={panel}
          >
            <div className="drawerTitle">
              {panel === "record" && back.current && (
                <button aria-label="Back" onClick={close}>
                  <ArrowLeft />
                </button>
              )}
              <h2>{titles[panel]}</h2>
              <button
                className="expandBtn"
                aria-label={expanded ? "Collapse" : "Expand"}
                onClick={() => expand(!expanded)}
              >
                {expanded ? <ChevronDown /> : <ChevronUp />}
              </button>
              <button
                aria-label="Close panel"
                onClick={() => {
                  close();
                }}
              >
                <X />
              </button>
            </div>
            <div
              className="drawerContent"
              key={panel === "search" ? current : chosen?.id}
            >
              {panel === "datasets" && (
                <>
                  <a
                    className="dataRow"
                    href="#map/atlas"
                    onClick={() => markNavigatedFromAtlas(false)}
                  >
                    <span>
                      Global Atlas
                      <small>All datasets on one interactive map</small>
                    </span>
                  </a>
                  <a
                    className="dataRow"
                    href="#map"
                    onClick={() => markNavigatedFromAtlas(false)}
                  >
                    Back to globe
                  </a>
                  {MAP_DATASETS.map((d) => (
                    <button
                      className="dataRow"
                      key={d.id}
                      aria-pressed={mode === d.id}
                      onClick={() => switchTo(d.id)}
                    >
                      <span>
                        {d.shortName}
                        <small>{d.categoryLabel}</small>
                      </span>
                      {mode === d.id && <Check />}
                    </button>
                  ))}
                  <button
                    className="dataRow"
                    aria-pressed={isLocal}
                    onClick={() => switchTo("local")}
                  >
                    <span>
                      Local imports<small>Stored on this device</small>
                    </span>
                    {isLocal && <Check />}
                  </button>
                </>
              )}
              {panel === "filter" && (
                <>
                  {threshold}
                  <label>
                    Show
                    <select
                      aria-label="Visible readings"
                      value={scope}
                      onChange={(e) => {
                        filter(e.target.value);
                        go(0);
                        pick("");
                      }}
                    >
                      <option value="all">All readings</option>
                      <option value="above">Above · {fmt(above)}</option>
                      <option value="below">
                        At or below ·{" "}
                        {fmt(rows.length - above - indeterminateCount)}
                      </option>
                      {indeterminateCount > 0 && (
                        <option value="indeterminate">
                          Indeterminate (ND &gt; {settings.threshold} or no DL)
                        </option>
                      )}
                    </select>
                  </label>
                  <label>
                    Group nearby points
                    <input
                      type="checkbox"
                      checked={grouped}
                      onChange={(e) => group(e.target.checked)}
                    />
                  </label>
                  <p>
                    Numbers count nearby {unit}. Ring colors show the share on
                    each side of the threshold.
                  </p>
                  <button className="primaryMap" onClick={close}>
                    Show {fmt(visible.length)} {unit}
                  </button>
                </>
              )}
              {panel === "search" && (
                <>
                  <label>
                    {fmt(matches.length)} matches
                    <button
                      onClick={() => {
                        sort(order === "asc" ? "desc" : "asc");
                        go(0);
                      }}
                    >
                      Arsenic <ArrowUpDown />
                    </button>
                  </label>
                  <div
                    className="hitList"
                    onKeyDown={(e) => {
                      const el = e.target as HTMLElement;
                      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                        e.preventDefault();
                        const row = el.closest(".cardHit") ?? el;
                        const next =
                          e.key === "ArrowDown"
                            ? row.nextElementSibling
                            : row.previousElementSibling;
                        (
                          next?.querySelector("button") ||
                          (next as HTMLElement) ||
                          input.current
                        )?.focus();
                      }
                    }}
                  >
                    {matches.slice(offset, offset + pageSize).map((r) => (
                      <div className="cardHit" key={r.id}>
                        {!pixel && (
                          <input
                            type="checkbox"
                            aria-label={`Select ${r.id} for field cards`}
                            checked={cardIds.has(r.id)}
                            onChange={() => toggleCardId(mode, r.id)}
                          />
                        )}
                        <button
                          className="dataRow"
                          aria-pressed={selected === r.id}
                          onClick={() => inspect(r.id)}
                        >
                          <span>
                            {r.id}
                            <small>{r.place}</small>
                          </span>
                          <b>{r.displayValue ?? `${r.value} µg/L`}</b>
                        </button>
                      </div>
                    ))}
                  </div>
                  {!matches.length ? (
                    <p>No matches. Try another name or adjust the filters.</p>
                  ) : (
                    <div className="pages">
                      <button
                        disabled={!current}
                        aria-label="Previous"
                        onClick={() => go(current - 1)}
                      >
                        <ChevronLeft />
                      </button>
                      {offset + 1}–{Math.min(offset + pageSize, matches.length)}{" "}
                      of {fmt(matches.length)}
                      <button
                        aria-label="Next"
                        disabled={offset + pageSize >= matches.length}
                        onClick={() => go(current + 1)}
                      >
                        <ChevronRight />
                      </button>
                    </div>
                  )}
                </>
              )}
              {panel === "record" && !chosen && (
                <p>
                  {loading
                    ? "Loading record…"
                    : "Record unavailable in this dataset. Search by ID or place."}
                </p>
              )}
              {panel === "record" && chosen && (
                <>
                  {cameFromAtlas() && (
                    <a
                      className="dataRow"
                      href="#map/atlas"
                      style={{
                        minHeight: 36,
                        marginBottom: 8,
                        fontSize: 12.5,
                        color: "#195c51",
                        textDecoration: "none",
                      }}
                    >
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        <ArrowLeft size={14} /> Back to Global Atlas
                      </span>
                    </a>
                  )}
                  <h3>{chosen.id}</h3>
                  <p>
                    {chosen.place} {chosenMeta?.sampleName}
                  </p>
                  <div className="reading">
                    {chosen.displayValue ?? `${chosen.value} µg/L`}
                    <small>
                      {pixel
                        ? "Pixel average"
                        : chosenReading?.method === "field_kit"
                          ? "Field-kit bin"
                          : descriptor?.instrument || chosenReading?.method}
                    </small>
                  </div>
                  <p className="evidenceNote">
                    {chosenMeta?.collectionDate ||
                      chosenReading?.collection_date ||
                      "Date unavailable"}{" "}
                    ·{" "}
                    {isLocal
                      ? chosenReading?.verification_status?.replaceAll("_", " ")
                      : "Historical · current status unverified"}
                  </p>{" "}
                  <button className="jump" onClick={() => zoomIn((n) => n + 1)}>
                    <MapPin />
                    Zoom to record
                  </button>
                  {!pixel && (
                    <button
                      className="export"
                      onClick={() => openCards(mode, [chosen.id])}
                    >
                      Create field card
                    </button>
                  )}
                  {chosenMeta?.secondary && <p>{chosenMeta.secondary}</p>}
                  <dl>
                    {Object.entries({
                      ...(chosenReading &&
                      chosenReading.original_unit &&
                      !/^[µμu]g\/l$/i.test(chosenReading.original_unit) &&
                      Number.isFinite(chosenReading.value)
                        ? {
                            "Original reading": `${chosenReading.censored ? (chosenReading.qualifier || "<") + " " : ""}${chosenReading.value} ${chosenReading.original_unit}`,
                          }
                        : {}),
                      Date:
                        chosenMeta?.collectionDate ||
                        chosenReading?.collection_date ||
                        "Unavailable",
                      Source: pixel
                        ? "1 km² synthesis"
                        : chosenMeta?.wellType ||
                          chosenSource?.source_type.replaceAll("_", " "),
                      Access: pixel
                        ? "Not applicable"
                        : chosenSource?.sharing_status,
                      Evidence: isLocal
                        ? chosenReading?.verification_status
                        : descriptor?.categoryLabel,
                      Coordinates:
                        chosen.lat.toFixed(5) + ", " + chosen.lng.toFixed(5),
                    }).map(([key, v]) => (
                      <div key={key}>
                        <dt>{key}</dt>
                        <dd>{v}</dd>
                      </div>
                    ))}
                  </dl>
                  <p>
                    {pixel
                      ? "Regional averages cannot characterize individual wells."
                      : "Confirm access and retest before use. This reading cannot establish drinking-water safety."}
                  </p>
                  {supportsOptimization && (
                    <details>
                      <summary>
                        {isLocal
                          ? "Eligible alternatives"
                          : "Nearby readings at or below " +
                            settings.threshold +
                            " µg/L"}{" "}
                        ({near.length})
                      </summary>
                      <p>
                        Within {settings.radius} m straight-line. Verify access
                        and retest.
                      </p>
                      {near.slice(0, 12).map((r) => (
                        <button
                          className="dataRow"
                          key={r.id}
                          onClick={() => inspect(r.id)}
                        >
                          {r.id}
                          <span>{Math.round(r.d)} m</span>
                        </button>
                      ))}
                    </details>
                  )}
                  <details>
                    <summary>
                      {chosenMeta?.sampleDatesCount
                        ? "Latest retained reading"
                        : "Measurement history"}
                    </summary>
                    {batch.measurements
                      .filter((m) => m.source_id === chosen.id)
                      .sort((a, b) =>
                        b.collection_date.localeCompare(a.collection_date),
                      )
                      .map((m) => (
                        <p key={m.measurement_id}>
                          {m.collection_date || "Undated"} ·{" "}
                          {m.censored
                            ? m.detection_limit_ug_l != null
                              ? `< ${m.detection_limit_ug_l} µg/L`
                              : `${m.qualifier || "ND"} (no DL)`
                            : `${m.normalized_ug_l} µg/L`}
                          {m.sample_event_id
                            ? ` · Event ${m.sample_event_id}`
                            : ""}
                          {isLocal &&
                          stale(m.collection_date, Date.now(), freshnessDays)
                            ? " · Retest needed"
                            : ""}
                        </p>
                      ))}
                  </details>
                  {descriptor && (
                    <a
                      href={descriptor.provenanceUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {descriptor.shortName} · Source and methods
                    </a>
                  )}
                </>
              )}
              {panel === "plan" && (
                <>
                  {isLocal && (
                    <p className="planNote">
                      Local imports are <code>pending_review</code> with
                      unverified access ({operationalEligibleCount} of{" "}
                      {rows.length} operationally eligible).
                    </p>
                  )}
                  {descriptor?.method === "field_kit" && (
                    <p className="planNote">
                      Field-kit screening bins (ITS Econo Quick) — not lab
                      assays; recorded 0 µg/L does not prove absence.
                    </p>
                  )}
                  {loading && <p role="status">Loading observations…</p>}
                  {loadError && <p role="alert">{loadError}</p>}
                  {isLocal && !rows.length && (
                    <a href="#ingest">
                      Import readings on this device to start planning
                    </a>
                  )}
                  <section className="planCoverage">
                    <div className="planCoverageTop">
                      <h3>Coverage</h3>
                      <span className="planScopeTag">
                        {isLocal ? "Local screening" : "Historical survey"}
                      </span>
                    </div>
                    <div className="planHeadline">
                      <div className="planFigure">
                        <strong>{fmt(result.greedy)}</strong>
                        <span>records reached</span>
                      </div>
                      {result.greedy > 0 && (
                        <span className="planLift">
                          {result.density > 0 &&
                            `${(result.greedy / result.density).toFixed(2)}× density`}
                          {result.density > 0 && result.random_mean > 0 && " · "}
                          {result.random_mean > 0 &&
                            `${(result.greedy / result.random_mean).toFixed(2)}× random`}
                        </span>
                      )}
                    </div>
                    <p className="planScopeDesc">
                      Distinct readings above {demand} µg/L within{" "}
                      {settings.radius} m straight-line of {plan.length}{" "}
                      candidate sites (≤ {settings.threshold} µg/L).
                    </p>
                    <div className="planBars">
                      {Object.entries({
                        "Greedy coverage": result.greedy,
                        "Highest density": result.density,
                        "Random mean": +result.random_mean.toFixed(1),
                      }).map(([k, n], idx) => (
                        <div className="planBarRow" key={k}>
                          <span className="planBarLabel">{k}</span>
                          <span className="planBarTrack" aria-hidden>
                            <i
                              data-primary={idx === 0 ? "true" : undefined}
                              style={{
                                width:
                                  (n /
                                    Math.max(1, result.greedy, result.density)) *
                                    100 +
                                  "%",
                              }}
                            />
                          </span>
                          <b>{n}</b>
                        </div>
                      ))}
                    </div>
                    <details className="planMethod">
                      <summary>Coverage method &amp; limits</summary>
                      <p>
                        Greedy selection adds the candidate site covering the
                        most uncovered elevated records. Random mean is the
                        analytical expectation for the same budget.
                      </p>
                      <p>
                        Straight-line range does not measure walking distance,
                        access permission, or current drinking-water safety.
                      </p>
                    </details>
                  </section>
                  <div className="planListHead">
                    <h3>
                      Ranked sites <span>{plan.length}</span>
                    </h3>
                    <div className="planListActions">
                      <button
                        type="button"
                        disabled={!plan.length}
                        onClick={exportPlanCsv}
                      >
                        <Download size={13} aria-hidden /> CSV
                      </button>
                    </div>
                  </div>
                  <div
                    className="hitList planRankedList"
                    onMouseLeave={() => setHoveredId("")}
                  >
                    {plan.map((r) => (
                      <button
                        key={r.id}
                        data-active={
                          hoveredId === r.id || selected === r.id
                            ? "true"
                            : undefined
                        }
                        onMouseEnter={() => setHoveredId(r.id)}
                        onFocus={() => setHoveredId(r.id)}
                        onBlur={() => setHoveredId("")}
                        onClick={() => inspect(r.id)}
                      >
                        <i className="rankPin" aria-hidden>
                          {r.rank}
                        </i>
                        <span className="rankMeta">
                          {r.id}
                          <small>{r.place || "Unrecorded"}</small>
                        </span>
                        <b>{r.displayValue ?? `${r.value} µg/L`}</b>
                      </button>
                    ))}
                  </div>
                </>
              )}
              {panel === "info" && (
                <>
                  <h3>{descriptor?.name || "Local imports"}</h3>
                  <strong>
                    {isLocal
                      ? "Local readings"
                      : pixel
                        ? "Regional averages · not individual wells"
                        : "Historical observations"}{" "}
                    ·{" "}
                    {rows.length > indeterminateCount
                      ? (
                          (100 * above) /
                          (rows.length - indeterminateCount)
                        ).toFixed(1) +
                        "% above threshold among classified records"
                      : "No classified records"}
                  </strong>
                  {descriptor?.disabledOptimizationReason && (
                    <p>{descriptor.disabledOptimizationReason}</p>
                  )}
                  {isLocal && (
                    <p
                      className="notice"
                      style={{ fontSize: 12, marginBottom: 8 }}
                    >
                      <strong>
                        Pending screening ≠ operational eligibility:
                      </strong>{" "}
                      Local imports remain <code>pending_review</code> with
                      unverified access. Operationally eligible wells right now:{" "}
                      <strong>{operationalEligibleCount}</strong> of{" "}
                      {rows.length}.
                    </p>
                  )}
                  <p>
                    {fmt(rows.length)} {unit} · {fmt(above)} above{" "}
                    {settings.threshold} µg/L
                    {indeterminateCount > 0
                      ? ` · ${fmt(indeterminateCount)} indeterminate`
                      : ""}
                  </p>
                  {descriptor && (
                    <>
                      <a
                        target="_blank"
                        rel="noreferrer"
                        href={descriptor.provenanceUrl}
                      >
                        {descriptor.citation}
                      </a>
                      <details>
                        <summary>License, methods and limitations</summary>
                        <p>{descriptor.license}</p>
                        {mode === "bd-araihazar" && (
                          <p>
                            Village labels approximate the center of recorded
                            wells. Group numbers count observations. Rings show
                            their split at the selected arsenic threshold.
                          </p>
                        )}
                        {mode === "us-usgs-wqp" && (
                          <button
                            className="dataRow"
                            onClick={async () => {
                              const { californiaRecords } =
                                await import("../data/california");
                              csv(
                                "California-USGS-2022-23",
                                californiaRecords.rows.map((r) => ({
                                  ...r,
                                  analyte: "Filtered arsenic",
                                  provider: "USGS",
                                })),
                              );
                            }}
                          >
                            Export archived California histories (2022–23)
                            <Download />
                          </button>
                        )}
                        <p>{descriptor.collectionDatePrecision}</p>
                        <p>{descriptor.geographicPrecision}</p>
                        {descriptor.limitations.map((l) => (
                          <p key={l}>{l}</p>
                        ))}
                      </details>
                    </>
                  )}
                  <details>
                    <summary>Arsenic distribution (µg/L)</summary>
                    {[10, 50, 100, 200, 500, Infinity].map((v, i, a) => (
                      <label key={v}>
                        {i
                          ? ">" + a[i - 1] + (isFinite(v) ? "–" + v : "")
                          : "≤10 (determinate)"}
                        <b>
                          {fmt(
                            rows.filter((r) => {
                              if (i === 0) {
                                return (
                                  r.classification !== "indeterminate" &&
                                  (Number.isNaN(r.value) || r.value <= 10)
                                );
                              }
                              return (
                                Number.isFinite(r.value) &&
                                r.value > a[i - 1] &&
                                r.value <= v
                              );
                            }).length,
                          )}
                        </b>
                      </label>
                    ))}
                    {indeterminateCount > 0 && (
                      <label>
                        Indeterminate (ND &gt; {settings.threshold} or no DL)
                        <b>{fmt(indeterminateCount)}</b>
                      </label>
                    )}
                  </details>
                  {descriptor?.temporalSummary && (
                    <section className="coverage" style={{ marginBottom: 10 }}>
                      <h3>Temporal threshold crossings</h3>
                      <p style={{ fontSize: 12, margin: "4px 0" }}>
                        <strong>
                          {fmt(descriptor.temporalSummary.multiDateWells)}
                        </strong>{" "}
                        repeatedly sampled wells (
                        {fmt(descriptor.temporalSummary.totalMeasurements)} lab
                        tests):{" "}
                        <strong>
                          {fmt(
                            (settings.threshold === 50
                              ? descriptor.temporalSummary.crossings50
                              : descriptor.temporalSummary.crossings10
                            ).any_consecutive,
                          )}
                        </strong>{" "}
                        wells crossed {settings.threshold} µg/L between
                        consecutive determinate observations (excluding
                        indeterminate non-detects;{" "}
                        {fmt(
                          (settings.threshold === 50
                            ? descriptor.temporalSummary.crossings50
                            : descriptor.temporalSummary.crossings10
                          ).first_to_last_up,
                        )}{" "}
                        net upward /{" "}
                        {fmt(
                          (settings.threshold === 50
                            ? descriptor.temporalSummary.crossings50
                            : descriptor.temporalSummary.crossings10
                          ).first_to_last_down,
                        )}{" "}
                        net downward).
                      </p>
                      {descriptor.temporalSummary.annualTrends && (
                        <details style={{ fontSize: 12, marginTop: 6 }}>
                          <summary>
                            Annual Municipal raw-water trend (2010–2019)
                          </summary>
                          <table
                            style={{
                              width: "100%",
                              fontSize: 11,
                              marginTop: 4,
                            }}
                          >
                            <thead>
                              <tr>
                                <th style={{ textAlign: "left" }}>Year</th>
                                <th style={{ textAlign: "right" }}>Tested</th>
                                <th style={{ textAlign: "right" }}>&gt;10</th>
                                <th style={{ textAlign: "right" }}>%</th>
                              </tr>
                            </thead>
                            <tbody>
                              {descriptor.temporalSummary.annualTrends.map(
                                (y) => (
                                  <tr key={y.year}>
                                    <td>{y.year}</td>
                                    <td style={{ textAlign: "right" }}>
                                      {fmt(y.municipal_wells_tested)}
                                    </td>
                                    <td style={{ textAlign: "right" }}>
                                      {y.above_10}
                                    </td>
                                    <td style={{ textAlign: "right" }}>
                                      {y.pct_above_10.toFixed(1)}%
                                    </td>
                                  </tr>
                                ),
                              )}
                            </tbody>
                          </table>
                        </details>
                      )}
                    </section>
                  )}
                  <section className="coverage">
                    <h3>
                      {descriptor?.regionLabel || "Region"} exceedance summary (
                      {regionalSummary.length}{" "}
                      {(descriptor?.regionLabel || "region").toLowerCase() ===
                      "county"
                        ? "counties"
                        : `${(descriptor?.regionLabel || "region").toLowerCase()}s`}
                      )
                    </h3>
                    <p>
                      {descriptor?.category === "global_pixel_synthesis"
                        ? "1 km² pixels"
                        : "Determinate wells"}{" "}
                      above {settings.threshold} µg/L:{" "}
                      <strong>
                        {fmt(above)} / {fmt(determinateTotal)} (
                        {determinateTotal
                          ? ((100 * above) / determinateTotal).toFixed(1)
                          : "0.0"}
                        %)
                      </strong>
                      {indeterminateCount > 0
                        ? ` · ${fmt(indeterminateCount)} indeterminate non-detect(s) excluded from denominator.`
                        : "."}
                    </p>
                    <div
                      style={{
                        maxHeight: 240,
                        overflowY: "auto",
                        marginTop: 8,
                      }}
                    >
                      <table style={{ width: "100%", fontSize: 12 }}>
                        <thead>
                          <tr>
                            <th style={{ textAlign: "left" }}>
                              {descriptor?.regionLabel || "Region"}
                            </th>
                            <th style={{ textAlign: "right" }}>n</th>
                            <th style={{ textAlign: "right" }}>
                              &gt;{settings.threshold}
                            </th>
                            <th style={{ textAlign: "right" }}>%</th>
                          </tr>
                        </thead>
                        <tbody>
                          {regionalSummary.map((d) => (
                            <tr key={d.name}>
                              <td>{d.name}</td>
                              <td style={{ textAlign: "right" }}>
                                {fmt(d.total)}
                              </td>
                              <td style={{ textAlign: "right" }}>
                                {fmt(d.above)}
                              </td>
                              <td style={{ textAlign: "right" }}>
                                {d.total - d.indeterminate
                                  ? (
                                      (100 * d.above) /
                                      (d.total - d.indeterminate)
                                    ).toFixed(1)
                                  : "—"}
                                %
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                  <button
                    className="export"
                    disabled={!regionalSummary.length}
                    onClick={() =>
                      csv(
                        `regional-summary-${mode}`,
                        regionalSummary.map((d) => ({
                          data_scope:
                            descriptor?.category ?? "historical_regional",
                          dataset_id: mode,
                          region: d.name,
                          records: d.total,
                          indeterminate: d.indeterminate,
                          above_threshold: d.above,
                          threshold_ug_l: settings.threshold,
                          determinate_exceedance_pct:
                            d.total - d.indeterminate
                              ? (
                                  (100 * d.above) /
                                  (d.total - d.indeterminate)
                                ).toFixed(1)
                              : "",
                          provenance: descriptor?.citation ?? "",
                          license: descriptor?.license ?? "",
                        })),
                      )
                    }
                  >
                    <Download size={16} />
                    Export {descriptor?.regionLabel?.toLowerCase() ||
                      "region"}{" "}
                    summary CSV
                  </button>
                </>
              )}
            </div>
          </section>
        )}
        {!panel && (loading || loadError || !rows.length) && (
          <div className="mapNotice" role="status">
            {loading ? (
              "Loading observations…"
            ) : loadError ? (
              <>
                {loadError}
                <button onClick={() => attempt(retry + 1)}>Try again</button>
              </>
            ) : (
              <>
                No readings saved on this device.{" "}
                <a href="#ingest">Import readings</a>
              </>
            )}
          </div>
        )}
        <button
          title="Arsenic readings, distribution and provenance"
          className="mapKey"
          aria-label={planning ? "Explore this survey" : "Dataset details"}
          onClick={() =>
            planning ? (location.hash = "map/" + mode) : open("info")
          }
        >
          <b>{pixel ? "Pixel averages" : "Arsenic"} (µg/L)</b>
          {grouped && !planning && (
            <span className="groupKey">
              <b>3</b>Count
            </span>
          )}
          <span>
            <i className="belowKey" />
            {"≤ " + settings.threshold}
          </span>
          <span>
            <i className="aboveKey" />
            {"> " + settings.threshold}
          </span>
          {indeterminateCount > 0 && (
            <span>
              <i className="indeterminateKey" />
              Indeterminate ({fmt(indeterminateCount)})
            </span>
          )}
          <Info />
        </button>
      </div>
    </>
  );
}
