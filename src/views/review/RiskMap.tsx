import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { BaseTiles } from "../../components/BaseTiles";
import { riskBand, RISK_LIGHT, type RiskWell } from "./risk";

const escape = (t: string) =>
  t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

type Props = {
  wells: RiskWell[];
  threshold: number;
  focus: string | null;
  highlight: string | null;
};

const RADIUS = { below: 1.9, above: 2, severe: 2.2 } as const;

export default function RiskMap({ wells, threshold, focus, highlight }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map>();
  const rendererRef = useRef<L.Canvas>();
  // Bounds wait here while the view is hidden (zero-size container).
  const pendingFit = useRef<L.LatLngBounds | null>(null);
  const [tilesFailed, setTilesFailed] = useState(false);

  useEffect(() => {
    const map = L.map(root.current!, {
      zoomControl: false,
      attributionControl: false,
      preferCanvas: true,
      scrollWheelZoom: false,
      minZoom: 9,
      maxZoom: 17,
      zoomSnap: 0.25,
    }).setView([23.78, 90.63], 12);
    L.control.zoom({ position: "topright" }).addTo(map);
    mapRef.current = map;
    map.createPane("rvWells").style.zIndex = "400";
    map.createPane("rvRing").style.zIndex = "410";
    rendererRef.current = L.canvas({ padding: 0.3, pane: "rvWells" });
    let live = true;
    let tiles: L.GridLayer | undefined;
    fetch("https://tiles.openfreemap.org/planet", {
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(9000),
    })
      .then((r) => r.json())
      .then(({ tiles: t }) => {
        if (!live) return;
        tiles = new BaseTiles(t[0]);
        tiles.on("tileerror", () => live && setTilesFailed(true));
        tiles.addTo(map);
      })
      .catch(() => live && setTilesFailed(true));
    const resize = new ResizeObserver(() => {
      if (!root.current?.clientWidth) return;
      map.invalidateSize();
      if (pendingFit.current) {
        map.fitBounds(pendingFit.current, { maxZoom: 16, animate: false });
        pendingFit.current = null;
      }
    });
    resize.observe(root.current!);
    return () => {
      live = false;
      resize.disconnect();
      tiles?.remove();
      map.remove();
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !wells.length) return;
    const layer = L.layerGroup().addTo(map);
    const ordered = [...wells].sort((a, b) => a.value - b.value);
    for (const w of ordered) {
      const band = riskBand(w.value, threshold);
      L.circleMarker([w.lat, w.lng], {
        renderer: rendererRef.current,
        radius: RADIUS[band],
        stroke: true,
        color: "white",
        weight: 0.45,
        opacity: 0.85,
        fillColor: RISK_LIGHT[band],
        fillOpacity: 0.86,
      })
        .bindTooltip(
          `<b>${escape(w.id)}</b> · ${escape(w.place)}<br>${w.value.toLocaleString()} µg/L · historical lab`,
          { direction: "top", offset: [0, -4], className: "rv-tip" },
        )
        .addTo(layer);
    }
    return () => {
      layer.remove();
    };
  }, [wells, threshold]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !highlight) return;
    const layer = L.layerGroup().addTo(map);
    for (const w of wells)
      if (w.place === highlight)
        L.circleMarker([w.lat, w.lng], {
          pane: "rvRing",
          radius: 5,
          weight: 1.4,
          color: "#132536",
          opacity: 0.95,
          fill: false,
          interactive: false,
        }).addTo(layer);
    return () => {
      layer.remove();
    };
  }, [highlight, wells]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !wells.length) return;
    const pts = (focus ? wells.filter((w) => w.place === focus) : wells).map(
      (w) => [w.lat, w.lng] as [number, number],
    );
    if (!pts.length) return;
    const bounds = L.latLngBounds(pts).pad(focus ? 0.45 : 0.08);
    if (!root.current?.clientWidth) {
      pendingFit.current = bounds;
      return;
    }
    if (focus && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      map.flyToBounds(bounds, { duration: 0.4, maxZoom: 16 });
    } else {
      map.fitBounds(bounds, { animate: false, maxZoom: 16 });
    }
  }, [focus, wells]);

  return (
    <div className="rv-map" data-tiles={tilesFailed ? "off" : "on"}>
      <div ref={root} className="rv-mapCanvas" />
      {!wells.length && (
        <div className="rv-mapLoading">Loading 6,595 survey wells…</div>
      )}
      <div className="rv-mapCredit">
        {tilesFailed
          ? "Base map offline · wells still plotted"
          : "OpenFreeMap · © OpenStreetMap"}
      </div>
    </div>
  );
}
