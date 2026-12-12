import { useRef, useEffect } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { LocateFixed } from "lucide-react";
import type { Well } from "../views/MapOptimizerView";

function labels(map: L.Map, rows: Well[]) {
  const groups = new Map<string, Well[]>();
  for (const row of rows)
    if (row.place) {
      if (!groups.has(row.place)) groups.set(row.place, []);
      groups.get(row.place)!.push(row);
    }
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
  return () => map.off("moveend", draw);
}
export function SurveyMap({
  rows,
  selected,
  pick,
  threshold,
  history,
  radius,
}: {
  rows: Well[];
  selected?: Well;
  pick: (id: string) => void;
  threshold: number;
  history: boolean;
  radius?: number;
}) {
  const root = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const fit = useRef(() => {});
  useEffect(() => {
    const map = L.map(root.current!, {
      preferCanvas: true,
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
    };
  }, [rows, history]);
  useEffect(() => {
    const map = mapRef.current!,
      layer = L.layerGroup().addTo(map);
    for (const r of [...rows].sort(
      (a, b) => Number(!!a.rank) - Number(!!b.rank),
    )) {
      const marker = L.circleMarker([r.lat, r.lng], {
        radius: r.rank ? 5.5 : 3,
        weight: r.rank ? 2 : 0.6,
        color: r.rank ? "#14253a" : "#fff",
        fillColor: r.value > threshold ? "#d85a32" : "#1574bb",
        fillOpacity: 0.92,
      }).addTo(layer);
      const text = document.createElement("span");
      text.textContent = r.id + " · " + r.value + " µg/L";
      marker.bindTooltip(text).on("click", () => pick(r.id));
    }
    return () => {
      layer.remove();
    };
  }, [rows, threshold, pick]);
  useEffect(() => {
    if (!selected) return;
    const map = mapRef.current!,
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
    map.setView(pos, Math.max(map.getZoom(), 16), { animate: false });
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
      {history && (
        <a
          className="credit"
          href="https://doi.org/10.4211/hs.8e1373d87419447c945625af13f0a2ea"
        >
          Approximate village centers · Jameel, HydroShare · CC BY 4.0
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
