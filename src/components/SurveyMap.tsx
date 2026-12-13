import { useRef, useEffect, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { LocateFixed } from "lucide-react";
import type { Well } from "../views/MapOptimizerView";

const LARGE_DATASET_CAP = 7500;

function labels(map: L.Map, rows: Well[]) {
  const groups = new Map<string, Well[]>();
  for (const row of rows)
    if (row.place) {
      if (!groups.has(row.place)) groups.set(row.place, []);
      groups.get(row.place)!.push(row);
    }
  // Avoid drawing a single generic region label across tens of thousands of points
  if (groups.size <= 1) return undefined;
  const centers = [...groups]
    .sort((a, b) => b[1].length - a[1].length)
    .map(([name, list]) => ({
      name,
      pos: L.latLng(
        list.reduce((s, r) => s + r.lat, 0) / list.length,
        list.reduce((s, r) => s + r.lng, 0) / list.length,
      ),
    }));
  const layer = L.layerGroup().addTo(map);
  function draw() {
    layer.clearLayers();
    const accepted: L.Point[] = [];
    for (const { name, pos } of centers) {
      const p = map.latLngToContainerPoint(pos);
      if (
        !map.getBounds().contains(pos) ||
        accepted.some(
          (q) => Math.abs(p.x - q.x) < 130 && Math.abs(p.y - q.y) < 72,
        )
      )
        continue;
      accepted.push(p);
      const el = document.createElement("span");
      el.textContent = name;
      L.marker(pos, {
        interactive: false,
        keyboard: false,
        icon: L.divIcon({
          className: "locality",
          html: el,
          iconSize: [130, 20],
        }),
      }).addTo(layer);
    }
  }
  draw();
  map.on("moveend", draw);
  return () => {
    map.off("moveend", draw);
    layer.remove();
  };
}

export function SurveyMap({
  rows,
  selected,
  pick,
  threshold,
  history,
  radius,
  creditText,
  creditUrl,
}: {
  rows: Well[];
  selected?: Well;
  pick: (id: string) => void;
  threshold: number;
  history: boolean;
  radius?: number;
  creditText?: string;
  creditUrl?: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const rendererRef = useRef<L.Canvas | null>(null);
  const fit = useRef(() => {});
  const [sampleNote, setSampleNote] = useState("");

  useEffect(() => {
    const renderer = L.canvas({ padding: 0.4 });
    rendererRef.current = renderer;
    const map = L.map(root.current!, {
      preferCanvas: true,
      renderer,
      zoomSnap: 0.1,
      maxZoom: 19,
      attributionControl: false,
    }).setView([23.78, 90.62], 13);
    mapRef.current = map;
    const bounds = L.latLngBounds(
      rows.map((r) => [r.lat, r.lng] as L.LatLngTuple),
    );
    fit.current = () => {
      if (bounds.isValid() && root.current?.clientWidth)
        map.fitBounds(bounds, {
          padding: [26, 24],
          maxZoom: 16,
          animate: false,
        });
    };
    fit.current();
    let width = root.current!.clientWidth;
    const observer = new ResizeObserver(() => {
      if (!root.current?.clientWidth) return;
      map.invalidateSize();
      if (width !== root.current.clientWidth) {
        width = root.current.clientWidth;
        fit.current();
      }
    });
    observer.observe(root.current!);
    const unbindLabels = history ? labels(map, rows) : undefined;
    L.control.scale({ imperial: false }).addTo(map);
    return () => {
      observer.disconnect();
      unbindLabels?.();
      map.remove();
      mapRef.current = null;
      rendererRef.current = null;
    };
  }, [rows, history]);

  // Viewport-aware canvas marker rendering for smooth performance even at 20,575+ points.
  useEffect(() => {
    const map = mapRef.current;
    const renderer = rendererRef.current;
    if (!map || !renderer) return;
    const layer = L.layerGroup().addTo(map);
    const hoverTip = L.tooltip({ direction: "top", offset: [0, -6] });

    function drawMarkers() {
      layer.clearLayers();
      const useViewportFilter = rows.length > LARGE_DATASET_CAP;
      const bounds = useViewportFilter ? map!.getBounds().pad(0.15) : null;

      const visible = bounds
        ? rows.filter((r) => r.rank || bounds.contains([r.lat, r.lng]))
        : rows;

      let toRender = visible;
      if (visible.length > LARGE_DATASET_CAP) {
        // Never drop ranked candidates; show elevated exceedances first, capping canvas draw cost smoothly even for 56,000+ global pixels.
        const rankedPts: Well[] = [];
        const elevatedPts: Well[] = [];
        const background: Well[] = [];
        for (const r of visible) {
          if (r.rank) rankedPts.push(r);
          else if (r.value > threshold) elevatedPts.push(r);
          else background.push(r);
        }
        const stride = (arr: Well[], cap: number) => {
          if (arr.length <= cap) return arr;
          const step = Math.ceil(arr.length / cap);
          const out: Well[] = [];
          for (let i = 0; i < arr.length; i += step) out.push(arr[i]);
          return out;
        };
        const elevShown = stride(elevatedPts, Math.max(2500, LARGE_DATASET_CAP - 1500));
        const bgCap = Math.max(1000, LARGE_DATASET_CAP - rankedPts.length - elevShown.length);
        const bgShown = stride(background, bgCap);
        toRender = [...bgShown, ...elevShown, ...rankedPts];
        setSampleNote(
          elevShown.length === elevatedPts.length
            ? `Zoom in to view all ${visible.length.toLocaleString()} records in frame (all ${(elevatedPts.length + rankedPts.length).toLocaleString()} elevated & candidate sites shown)`
            : `Zoom in to view all ${visible.length.toLocaleString()} records in frame (displaying ${toRender.length.toLocaleString()} sampled points at wide zoom)`,
        );
      } else {
        setSampleNote("");
      }

      // Draw unranked first, then ranked candidates on top.
      const ordered = [...toRender].sort(
        (a, b) => Number(!!a.rank) - Number(!!b.rank),
      );
      for (const r of ordered) {
        const marker = L.circleMarker([r.lat, r.lng], {
          renderer: renderer!,
          radius: r.rank ? 5.5 : rows.length > 10000 ? 2.5 : 3,
          weight: r.rank ? 2 : 0.6,
          color: r.rank ? "#14253a" : "#fff",
          fillColor:
            r.classification === "indeterminate"
              ? "#64748b"
              : r.classification === "exceeds" || r.value > threshold
                ? "#d85a32"
                : "#1574bb",
          fillOpacity: 0.9,
        }).addTo(layer);
        marker.on("mouseover", () => {
          const el = document.createElement("span");
          const label =
            r.classification === "indeterminate"
              ? `${r.displayValue ?? "ND"} (indeterminate)`
              : `${r.displayValue ?? r.value} µg/L`;
          el.textContent = `${r.id} · ${label}`;
          hoverTip.setLatLng([r.lat, r.lng]).setContent(el).addTo(map!);
        });
        marker.on("mouseout", () => {
          map!.removeLayer(hoverTip);
        });
        marker.on("click", () => pick(r.id));
      }
    }

    drawMarkers();
    if (rows.length > LARGE_DATASET_CAP) {
      map.on("moveend", drawMarkers);
    }
    return () => {
      if (rows.length > LARGE_DATASET_CAP) {
        map.off("moveend", drawMarkers);
      }
      map.removeLayer(hoverTip);
      layer.remove();
    };
  }, [rows, threshold, pick]);

  useEffect(() => {
    if (!selected || !mapRef.current) return;
    const map = mapRef.current,
      pos = L.latLng(selected.lat, selected.lng);
    const circle = L.circleMarker(pos, {
      radius: 11,
      weight: 3,
      color: "#111c2d",
      fill: false,
      interactive: false,
    }).addTo(map);
    const area = radius
      ? L.circle(pos, {
          radius,
          weight: 1.5,
          color: "#193d64",
          dashArray: "5 4",
          fillOpacity: 0.05,
          interactive: false,
        }).addTo(map)
      : null;
    map.setView(pos, Math.max(map.getZoom(), 15), { animate: false });
    return () => {
      circle.remove();
      area?.remove();
    };
  }, [selected, rows, radius]);

  return (
    <div className="canvas">
      <div className="geo" ref={root} />
      <button
        className="fit"
        aria-label="Fit all wells"
        title="Fit all wells"
        onClick={() => {
          pick("");
          fit.current();
        }}
      >
        <LocateFixed size={17} />
      </button>
      {sampleNote && (
        <span
          style={{
            position: "absolute",
            top: 10,
            left: 50,
            zIndex: 500,
            background: "rgba(255,255,255,0.92)",
            padding: "4px 10px",
            borderRadius: 999,
            fontSize: 12,
            border: "1px solid #cbd5e1",
          }}
        >
          {sampleNote}
        </span>
      )}
      {history && (
        <a
          className="credit"
          href={
            creditUrl ||
            "https://doi.org/10.4211/hs.8e1373d87419447c945625af13f0a2ea"
          }
          target="_blank"
          rel="noreferrer"
        >
          {creditText || "Approximate village centers · Jameel, HydroShare · CC BY 4.0"}
        </a>
      )}
      {!rows.length && (
        <a className="emptyMap" href="#ingest">
          Import a CSV to map your wells
        </a>
      )}
    </div>
  );
}
