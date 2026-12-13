import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import Supercluster from "supercluster";
import { Plus, Minus, Scan, LocateFixed, Layers } from "lucide-react";
import type { Well } from "../views/MapOptimizerView";
import { BaseTiles } from "./BaseTiles";

type Camera = { center: L.LatLng; zoom: number };
const cameras = new Map<string, Camera>();
type Style = "Terrain" | "Streets" | "Coordinates";
type Props = {
  cardIds: ReadonlySet<string>;
  zoomRequest: number;
  rows: Well[];
  all: Well[];
  mode: string;
  selected?: Well;
  hoveredId?: string;
  onHover?: (id: string) => void;
  pick: (id: string) => void;
  threshold: number;
  planning: boolean;
  radius: number;
  grouped: boolean;
  open: boolean;
  expanded: boolean;
};
export function SurveyMap({
  cardIds,
  zoomRequest,
  mode,
  rows,
  all,
  selected,
  hoveredId,
  onHover,
  pick,
  threshold,
  planning,
  radius,
  grouped,
  open,
  expanded,
}: Props) {
  const root = useRef<HTMLDivElement>(null),
    mapRef = useRef<L.Map>(),
    fit = useRef(() => {}),
    locate = useRef<L.CircleMarker>();
  const [style, setStyle] = useState<Style>(
    mode === "local" ? "Coordinates" : "Terrain",
  );
  const [online, network] = useState(navigator.onLine),
    [failed, fail] = useState(false),
    [message, tell] = useState("");
  const [tilesBusy, tilesLoading] = useState(false);
  const [layers, toggle] = useState(false);
  useEffect(() => {
    if (!layers) return;
    const dismiss = (e: KeyboardEvent) => {
      if (e.key === "Escape") toggle(false);
    };
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, [layers]);
  useEffect(() => {
    toggle(false);
  }, [open]);
  const base = failed || !online ? "Coordinates" : style;
  const places = useMemo(() => {
    if (mode !== "bd-araihazar") return [];
    const sums = new Map<
      string,
      { name: string; lat: number; lng: number; n: number }
    >();
    for (const row of all) {
      if (!row.place || row.place === "Unrecorded") continue;
      const a = sums.get(row.place) || {
        name: row.place,
        lat: 0,
        lng: 0,
        n: 0,
      };
      a.lat += row.lat;
      a.lng += row.lng;
      a.n++;
      sums.set(row.place, a);
    }
    return Array.from(sums.values())
      .sort((a, b) => b.n - a.n)
      .map((a) => ({ pos: L.latLng(a.lat / a.n, a.lng / a.n), name: a.name }));
  }, [all, mode]);
  const points = useMemo(() => {
    const tree = new Supercluster<
      { id: string; high: boolean; indet: boolean },
      { above: number; indet: number }
    >({
      radius: 126,
      extent: 512,
      maxZoom: 17,
      minPoints: 3,
      map: (p) => ({ above: +p.high, indet: +p.indet }),
      reduce: (a, b) => {
        a.above += b.above;
        a.indet += b.indet;
      },
    });
    tree.load(
      rows.map((r) => {
        const cls =
          r.classification ??
          (Number.isFinite(r.value)
            ? r.value > threshold
              ? "exceeds"
              : "at_or_below"
            : "indeterminate");
        return {
          type: "Feature",
          geometry: { type: "Point", coordinates: [r.lng, r.lat] },
          properties: {
            id: r.id,
            high: cls === "exceeds",
            indet: cls === "indeterminate",
          },
        };
      }),
    );
    return tree;
  }, [rows, threshold]);
  useEffect(() => {
    const el = root.current!;
    const map = (mapRef.current = L.map(el, {
      zoomControl: false,
      attributionControl: false,
      maxZoom: 20,
      minZoom: 1,
      worldCopyJump: true,
      zoomSnap: 0.25,
      zoomAnimation: false,
      fadeAnimation: false,
      markerZoomAnimation: false,
      preferCanvas: true,
    }));
    map.setView([23.78, 90.62], 13);
    L.control.scale({ imperial: false, position: "bottomright" }).addTo(map);
    let hasSize = !!el.clientWidth;
    const observer = new ResizeObserver(() => {
      if (el.clientWidth) {
        map.invalidateSize({ pan: true, animate: false });
        if (!hasSize) fit.current();
        hasSize = true;
      }
    });
    observer.observe(el);
    const update = () => {
      network(navigator.onLine);
      fail(false);
    };
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      observer.disconnect();
      map.remove();
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  useEffect(() => {
    const map = mapRef.current!;
    if (!all.length) return;
    const bounds = L.latLngBounds(all.map((r) => [r.lat, r.lng]));
    fit.current = () => {
      const narrow = map.getSize().x < 760;
      map.fitBounds(bounds, {
        paddingTopLeft: planning ? [34, 34] : narrow ? [22, 130] : [95, 106],
        paddingBottomRight: planning ? [42, 52] : narrow ? [22, 112] : [95, 98],
        maxZoom: 16,
        animate: false,
      });
    };
    const prior = cameras.get(mode);
    if (root.current?.clientWidth) {
      if (prior) map.setView(prior.center, prior.zoom);
      else fit.current();
    }
    const save = () => {
      if (root.current?.clientWidth)
        cameras.set(mode, { center: map.getCenter(), zoom: map.getZoom() });
    };
    save();
    map.on("moveend", save);
    return () => {
      map.off("moveend", save);
    };
  }, [all, mode]);
  useEffect(() => {
    const map = mapRef.current!;
    tilesLoading(base !== "Coordinates");
    if (base === "Coordinates") return;
    let current = true,
      tiles: L.GridLayer | undefined;
    const attach = (l: L.GridLayer) => {
      if (!current) return;
      tiles = l;
      l.on("loading", () => current && tilesLoading(true));
      l.on("load", () => current && tilesLoading(false));
      l.on("tileerror", () => {
        if (current) fail(true);
      });
      l.addTo(map);
    };
    if (base === "Streets")
      attach(
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxNativeZoom: 19,
          maxZoom: 20,
          keepBuffer: 1,
        }),
      );
    else
      fetch("https://tiles.openfreemap.org/planet", {
        referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(9000),
      })
        .then((r) => r.json())
        .then(({ tiles }) => attach(new BaseTiles(tiles[0])))
        .catch(() => {
          if (current) fail(true);
        });
    return () => {
      current = false;
      tiles?.remove();
    };
  }, [base]);
  useEffect(() => {
    const map = mapRef.current!;
    const layer = L.layerGroup().addTo(map);
    if (planning)
      for (const r of rows)
        if (r.rank) {
          const active = r.id === hoveredId || r.id === selected?.id;
          L.circle([r.lat, r.lng], {
            radius,
            weight: active ? 2 : 1,
            color: active ? "#094d47" : "#0d6861",
            fillOpacity: active ? 0.22 : 0.1,
            interactive: false,
          }).addTo(layer);
        }
    return () => {
      layer.remove();
    };
  }, [planning, rows, radius, hoveredId, selected?.id]);
  useEffect(() => {
    const map = mapRef.current!,
      canvas = document.createElement("canvas");
    canvas.className = "surveyInk";
    map.getPanes().overlayPane.append(canvas);
    const c = canvas.getContext("2d")!;
    type Hit = {
      x: number;
      y: number;
      r: number;
      lat: number;
      lng: number;
      id?: string;
      cluster?: number;
    };
    let hits: Hit[] = [];
    const draw = () => {
      const size = map.getSize(),
        d = Math.min(devicePixelRatio, 2);
      canvas.width = size.x * d;
      canvas.height = size.y * d;
      canvas.style.width = size.x + "px";
      canvas.style.height = size.y + "px";
      L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint([0, 0]));
      c.scale(d, d);
      hits = [];
      const b = map.getBounds().pad(0.05);
      const features = points.getClusters(
        [
          Math.max(-180, b.getWest()),
          Math.max(-90, b.getSouth()),
          Math.min(180, b.getEast()),
          Math.min(90, b.getNorth()),
        ],
        grouped && !planning ? Math.round(map.getZoom()) : 20,
      );
      function dot(
        x: number,
        y: number,
        r: number,
        color: string,
        stroke = "white",
        w = 2,
      ) {
        c.beginPath();
        c.arc(x, y, r, 0, Math.PI * 2);
        c.fillStyle = color;
        c.fill();
        c.strokeStyle = stroke;
        c.lineWidth = w;
        c.stroke();
      }
      c.textBaseline = "middle";
      c.textAlign = "center";
      for (const f of features) {
        const [lng, lat] = f.geometry.coordinates,
          p = f.properties;
        const { x, y } = map.latLngToContainerPoint([lat, lng]);
        if ("cluster" in p) {
          const n = p.point_count,
            r = n >= 1000 ? 22 : n >= 100 ? 18 : n >= 10 ? 15 : 13;
          if (mode === "global-eawag-2020") {
            c.fillStyle = "#58466c";
            c.fillRect(x - r, y - r, 2 * r, 2 * r);
          } else {
            dot(x, y, r, "#164e63", "white", 6);
            c.beginPath();
            c.arc(x, y, r + 0.5, 0, Math.PI * 2);
            c.lineWidth = 3;
            c.strokeStyle = "#3975a0";
            c.stroke();
            const startAngle = -Math.PI / 2;
            const aboveEnd = startAngle + (Math.PI * 2 * p.above) / n;
            if (p.above > 0) {
              c.beginPath();
              c.arc(x, y, r + 0.5, startAngle, aboveEnd);
              c.strokeStyle = "#a74942";
              c.stroke();
            }
            if (p.indet > 0) {
              c.beginPath();
              c.arc(
                x,
                y,
                r + 0.5,
                aboveEnd,
                aboveEnd + (Math.PI * 2 * p.indet) / n,
              );
              c.strokeStyle = "#8251b9";
              c.stroke();
            }
          }
          c.font = "bold 12px system-ui";
          c.fillStyle = "white";
          c.fillText(String(n), x, y + 0.5);
          hits.push({ x, y, r: r + 4, lat, lng, cluster: p.cluster_id });
        } else {
          const r = map.getZoom() >= 16 ? 5 : grouped && !planning ? 4 : 2.6;
          if (mode === "global-eawag-2020") {
            c.fillStyle = p.high ? "#a74942" : "#3975a0";
            c.fillRect(x - r, y - r, 2 * r, 2 * r);
          } else if (p.indet) {
            c.fillStyle = "#8251b9";
            c.fillRect(x - r, y - r, 2 * r, 2 * r);
            c.strokeStyle = "white";
            c.lineWidth = 1;
            c.strokeRect(x - r, y - r, 2 * r, 2 * r);
          } else if (p.high) {
            c.beginPath();
            c.moveTo(x, y - r * 1.25);
            c.lineTo(x + r * 1.25, y);
            c.lineTo(x, y + r * 1.25);
            c.lineTo(x - r * 1.25, y);
            c.closePath();
            c.fillStyle = "#a74942";
            c.fill();
            c.lineWidth = 1;
            c.strokeStyle = "white";
            c.stroke();
          } else dot(x, y, r, "#3975a0", "white", 1);
          if (cardIds.has(p.id)) {
            c.beginPath();
            c.arc(x, y, r + 3, 0, Math.PI * 2);
            c.lineWidth = 2;
            c.strokeStyle = "#172633";
            c.stroke();
          }
          hits.push({ x, y, r: 12, id: p.id, lat, lng });
        }
      }
      if (planning) {
        const activeId = hoveredId || selected?.id;
        const ranked = rows
          .filter((r) => r.rank)
          .sort((a, b) => Number(a.id === activeId) - Number(b.id === activeId));
        for (const r of ranked) {
          const { x, y } = map.latLngToContainerPoint([r.lat, r.lng]);
          const isFocus = r.id === activeId;
          if (size.x < 760 && map.getZoom() < 14 && !isFocus) {
            dot(x, y, 5, "#0d6861", "white", 1.5);
            continue;
          }
          if (isFocus) {
            c.beginPath();
            c.arc(x, y, 18.5, 0, Math.PI * 2);
            c.fillStyle = "rgba(13, 104, 97, 0.22)";
            c.fill();
            dot(x, y, 13.5, "#094742", "white", 2.5);
            c.fillStyle = "white";
            c.font = "700 12.5px system-ui, -apple-system, sans-serif";
          } else {
            dot(x, y, 11, "#0d6861", "white", 2);
            c.fillStyle = "white";
            c.font = "600 11px system-ui, -apple-system, sans-serif";
          }
          c.fillText(String(r.rank), x, y + 0.5);
          hits.push({ x, y, r: isFocus ? 16 : 13, id: r.id, lat: r.lat, lng: r.lng });
        }
      }
      if (grouped && !planning && map.getZoom() < 17) {
        const taken: L.Point[] = [];
        for (const { pos, name } of places) {
          const p = map.latLngToContainerPoint(pos);
          if (
            taken.length >= 12 ||
            p.x < 55 ||
            p.x > size.x - 55 ||
            p.y < 55 ||
            p.y > size.y - 55 ||
            taken.some(
              (a) => Math.abs(a.x - p.x) < 142 && Math.abs(a.y - p.y) < 92,
            )
          )
            continue;
          c.font = "600 13px Manrope, sans-serif";
          const w = c.measureText(name).width / 2;
          const dy = [0, 32, -32, 46, -46].find(
            (d) =>
              !hits.some(
                (h) =>
                  Math.abs(h.x - p.x) < w + h.r + 2 &&
                  Math.abs(h.y - p.y - d) < h.r + 10,
              ),
          );
          if (dy === undefined) continue;
          taken.push(p);
          c.lineWidth = 3;
          c.lineJoin = "round";
          c.strokeStyle = "#ffffffed";
          c.strokeText(name, p.x, p.y + dy);
          c.fillStyle = "#424242";
          c.fillText(name, p.x, p.y + dy);
        }
      }
      if (selected) {
        const { x, y } = map.latLngToContainerPoint([
          selected.lat,
          selected.lng,
        ]);
        c.beginPath();
        c.moveTo(x, y);
        c.bezierCurveTo(x - 4, y - 7, x - 17, y - 17, x - 17, y - 28);
        c.arc(x, y - 28, 17, Math.PI, 2 * Math.PI);
        c.bezierCurveTo(x + 17, y - 17, x + 4, y - 7, x, y);
        c.fillStyle = "#164e63";
        c.fill();
        c.strokeStyle = "white";
        c.lineWidth = 2;
        c.stroke();
        dot(
          x,
          y - 28,
          7,
          selected.classification === "indeterminate"
            ? "#8251b9"
            : selected.classification === "exceeds" ||
                selected.value > threshold
              ? "#a74942"
              : "#3975a0",
        );
      }
    };
    const find = (p: L.Point) => {
      let nearest: Hit | undefined,
        dist = Infinity;
      for (const h of hits) {
        const d = (h.x - p.x) ** 2 + (h.y - p.y) ** 2;
        if (d <= h.r * h.r && d <= dist) {
          dist = d;
          nearest = h;
        }
      }
      return nearest;
    };
    const click = (e: L.LeafletMouseEvent) => {
      const h = find(e.containerPoint);
      if (!h) return;
      if (h.cluster !== undefined)
        map.setView(
          [h.lat, h.lng],
          Math.max(
            map.getZoom() + 1,
            points.getClusterExpansionZoom(h.cluster),
          ),
        );
      else if (h.id) pick(h.id);
    };
    let lastHover = "";
    const hover = (e: L.LeafletMouseEvent) => {
      const hit = find(e.containerPoint);
      map.getContainer().style.cursor = hit ? "pointer" : "";
      if (planning && onHover) {
        const nextId = hit?.id ?? "";
        if (nextId !== lastHover) {
          lastHover = nextId;
          onHover(nextId);
        }
      }
    };
    draw();
    map.on("moveend resize", draw).on("click", click).on("mousemove", hover);
    return () => {
      canvas.remove();
      map
        .off("moveend resize", draw)
        .off("click", click)
        .off("mousemove", hover);
    };
  }, [
    points,
    places,
    selected,
    hoveredId,
    onHover,
    planning,
    grouped,
    rows,
    pick,
    threshold,
    cardIds,
  ]);
  useEffect(() => {
    if (zoomRequest && selected)
      mapRef.current?.setView([selected.lat, selected.lng], 18, {
        animate: false,
      });
  }, [zoomRequest]);
  useEffect(() => {
    if (!selected) return;
    const maintainVisibility = () => {
      const map = mapRef.current!,
        size = map.getSize();
      const pos = L.latLng(selected.lat, selected.lng);
      if (!map.getBounds().contains(pos)) map.panTo(pos, { animate: false });
      const p = map.latLngToContainerPoint(pos),
        mobile = size.x < 760;
      const left = open && !mobile ? Math.min(404, size.x * 0.48) : 48,
        top = mobile ? (expanded ? 47 : 168) : 132,
        bottom =
          mobile && open ? size.y * (expanded ? 0.29 : 0.51) - 40 : size.y - 96;
      if (p.x < left || p.x > size.x - 78 || p.y < top || p.y > bottom)
        map.panBy([p.x - (left + size.x - 78) / 2, p.y - (top + bottom) / 2], {
          animate: false,
        });
    };
    maintainVisibility();
    const map = mapRef.current!;
    map.on("resize", maintainVisibility);
    return () => {
      map.off("resize", maintainVisibility);
    };
  }, [selected, open, expanded, zoomRequest]);
  useEffect(() => {
    const map = mapRef.current!;
    if (!planning || !all.length || selected || map.getZoom() > 16) return;
    const narrow = map.getSize().x < 760;
    map.fitBounds(L.latLngBounds(all.map((r) => [r.lat, r.lng])), {
      paddingTopLeft: [32, 32],
      paddingBottomRight: [48, 56],
      maxZoom: 16,
      animate: false,
    });
  }, [planning]);
  function location() {
    if (!navigator.geolocation) {
      tell("Location unavailable on this device.");
      return;
    }
    tell("Locating…");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const map = mapRef.current!;
        if (!root.current) return;
        const pos = L.latLng(coords.latitude, coords.longitude);
        locate.current?.remove();
        locate.current = L.circleMarker(pos, {
          radius: 8,
          color: "white",
          fillColor: "#2563eb",
          fillOpacity: 1,
        }).addTo(map);
        map.setView(pos, 16);
        tell("");
      },
      () => tell("Location unavailable. Check browser permissions."),
      { timeout: 9000 },
    );
  }
  return (
    <>
      <div
        ref={root}
        className={"surveyBase " + (base === "Coordinates" ? "gridOnly" : "")}
        aria-label="Groundwater map"
      />
      <div className="baseCredit">
        {tilesBusy && <span role="status">Loading base map… </span>}
        {base === "Coordinates" ? (
          failed ? (
            "Map unavailable · Coordinates only"
          ) : (
            "Coordinates only"
          )
        ) : (
          <>
            {base === "Terrain" && (
              <>
                <a href="https://openfreemap.org/">OpenFreeMap</a> ·{" "}
                <a href="https://openmaptiles.org/">OpenMapTiles</a> ·{" "}
              </>
            )}
            <a href="https://www.openstreetmap.org/copyright">
              © OpenStreetMap contributors
            </a>
          </>
        )}
      </div>
      <div
        className="mapTools"
        onKeyDown={(e) => {
          if (e.key === "Escape") toggle(false);
        }}
      >
        {message && <button onClick={() => tell("")}>{message}</button>}
        {layers && (
          <div className="baseMenu">
            <h3>Base map</h3>
            {(["Terrain", "Streets", "Coordinates"] as Style[]).map((k) => (
              <button
                key={k}
                aria-pressed={k === base}
                disabled={!online && k !== "Coordinates"}
                onClick={() => {
                  setStyle(k);
                  fail(false);
                  toggle(false);
                }}
              >
                {k === "Terrain" ? "Light map" : k}
              </button>
            ))}
            <p>Online maps share the visible area with the tile provider.</p>
          </div>
        )}
        <section aria-label="Map controls" className="mapRail">
          <button
            aria-expanded={layers}
            aria-label="Base map"
            title="Base map"
            onClick={() => toggle(!layers)}
          >
            <Layers />
          </button>
          <button
            title="Show my location"
            aria-label="Show my location"
            onClick={() => {
              if (
                confirm(
                  "Center on your location? Online maps request tiles for that area.",
                )
              )
                location();
            }}
          >
            <LocateFixed />
          </button>
          <button
            aria-label="Fit to data"
            title="Fit to data"
            onClick={() => fit.current()}
          >
            <Scan />
          </button>
        </section>
        <div>
          <button aria-label="Zoom in" onClick={() => mapRef.current?.zoomIn()}>
            <Plus />
          </button>
          <button
            aria-label="Zoom out"
            onClick={() => mapRef.current?.zoomOut()}
          >
            <Minus />
          </button>
        </div>
      </div>
    </>
  );
}
