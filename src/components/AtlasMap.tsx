import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import Supercluster from "supercluster";
import { feature } from "topojson-client";
import type { Topology, GeometryCollection } from "topojson-specification";
import worldAtlas from "world-atlas/countries-50m.json";
import { Plus, Minus, Globe2, Layers, LocateFixed } from "lucide-react";
import { BaseTiles } from "./BaseTiles";
import type {
  AtlasCameraState,
  AtlasObservation,
} from "../data/atlasAdapter";

type BaseStyle = "Terrain" | "Streets" | "Offline";

export interface AtlasFlyRequest {
  lat: number;
  lng: number;
  zoom: number;
  nonce: number;
}

interface Props {
  pointObservations: readonly AtlasObservation[];
  pixelObservations: readonly AtlasObservation[];
  selected?: AtlasObservation;
  initialCamera: AtlasCameraState;
  initialBaseStyle: BaseStyle;
  flyRequest?: AtlasFlyRequest | null;
  onCameraChange: (camera: AtlasCameraState) => void;
  onBaseStyleChange: (style: BaseStyle) => void;
  onSelect: (hits: AtlasObservation[]) => void;
  onBackgroundClick?: () => void;
}

type ClusterProps = {
  idx: number;
  above: number;
  indet: number;
};

type ClusterAcc = {
  above: number;
  indet: number;
};

const COLOR_EXCEEDS = "#a74942";
const COLOR_BELOW = "#3975a0";
const COLOR_INDET = "#8251b9";
const COLOR_CLUSTER_FILL = "#173c47";
const COLOR_PIXEL_CLUSTER_FILL = "rgba(77, 62, 102, 0.84)";

const worldTopology = worldAtlas as unknown as Topology<{
  countries: GeometryCollection<{ name: string }>;
}>;
const worldCountries = feature(worldTopology, worldTopology.objects.countries);

function formatCompactCount(n: number): string {
  if (n >= 100000) return `${Math.round(n / 1000)}k`;
  if (n >= 10000) return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

function classificationColor(obs: AtlasObservation): string {
  if (obs.classification === "indeterminate") return COLOR_INDET;
  if (obs.classification === "exceeds") return COLOR_EXCEEDS;
  return COLOR_BELOW;
}

/**
 * Renders bundled Natural Earth polygons as an instant, offline-capable geographical
 * backdrop in Leaflet's map pane, so the world is immediately legible before vector tiles
 * arrive and remains fully geographic when offline.
 */
function drawOfflineBackdrop(
  ctx: CanvasRenderingContext2D,
  map: L.Map,
  size: L.Point,
  showGraticule: boolean,
) {
  ctx.fillStyle = "#b7d3da";
  ctx.fillRect(0, 0, size.x, size.y);

  if (showGraticule) {
    ctx.beginPath();
    ctx.strokeStyle = "rgba(86, 128, 140, 0.24)";
    ctx.lineWidth = 0.75;
    for (let lat = -60; lat <= 75; lat += 30) {
      const p1 = map.latLngToContainerPoint([lat, -180]);
      const p2 = map.latLngToContainerPoint([lat, 180]);
      ctx.moveTo(0, p1.y);
      ctx.lineTo(size.x, p2.y);
    }
    for (let lng = -180; lng <= 180; lng += 30) {
      const p1 = map.latLngToContainerPoint([82, lng]);
      const p2 = map.latLngToContainerPoint([-75, lng]);
      if (p1.x >= -20 && p1.x <= size.x + 20) {
        ctx.moveTo(p1.x, 0);
        ctx.lineTo(p2.x, size.y);
      }
    }
    ctx.stroke();
  }

  const drawRing = (ring: number[][], lngShift: number) => {
    for (let i = 0; i < ring.length; i++) {
      const [lng, lat] = ring[i];
      const clampedLat = Math.max(-85, Math.min(85, lat));
      const pt = map.latLngToContainerPoint([clampedLat, lng + lngShift]);
      if (i === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    }
    ctx.closePath();
  };

  // Draw primary world copy and adjacent wrap copies at low zoom so panning never clips continents.
  const shifts = map.getZoom() <= 4 ? [-360, 0, 360] : [0];
  const bounds = map.getBounds().pad(0.15);

  ctx.fillStyle = "#efeee6";
  ctx.strokeStyle = "#adb8b0";
  ctx.lineWidth = map.getZoom() >= 5 ? 0.9 : 0.65;

  for (const shift of shifts) {
    ctx.beginPath();
    for (const f of worldCountries.features) {
      const geom = f.geometry;
      if (!geom) continue;
      if (geom.type === "Polygon") {
        // Quick coarse viewport check on first vertex for high zoom.
        if (map.getZoom() >= 5) {
          const ring = geom.coordinates[0];
          let visible = false;
          for (let i = 0; i < ring.length; i += Math.max(1, Math.floor(ring.length / 12))) {
            const [lng, lat] = ring[i];
            if (
              lat >= bounds.getSouth() - 12 &&
              lat <= bounds.getNorth() + 12 &&
              lng + shift >= bounds.getWest() - 18 &&
              lng + shift <= bounds.getEast() + 18
            ) {
              visible = true;
              break;
            }
          }
          if (!visible) continue;
        }
        for (const ring of geom.coordinates) drawRing(ring, shift);
      } else if (geom.type === "MultiPolygon") {
        for (const poly of geom.coordinates) {
          for (const ring of poly) drawRing(ring, shift);
        }
      }
    }
    ctx.fill("evenodd");
    ctx.stroke();
  }
}

export function AtlasMap({
  pointObservations,
  pixelObservations,
  selected,
  initialCamera,
  initialBaseStyle,
  flyRequest,
  onCameraChange,
  onBaseStyleChange,
  onSelect,
  onBackgroundClick,
}: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map>();
  const locateRef = useRef<L.CircleMarker>();
  const onCameraRef = useRef(onCameraChange);
  const onSelectRef = useRef(onSelect);
  const onBgClickRef = useRef(onBackgroundClick);
  onCameraRef.current = onCameraChange;
  onSelectRef.current = onSelect;
  onBgClickRef.current = onBackgroundClick;

  const [style, setStyle] = useState<BaseStyle>(initialBaseStyle);
  const [online, setOnline] = useState(
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );
  const [tileFailed, setTileFailed] = useState(false);
  const [tilesBusy, setTilesBusy] = useState(false);
  const [basemapMenuOpen, setBasemapMenuOpen] = useState(false);
  const [locStatus, setLocStatus] = useState("");

  const activeBase: BaseStyle = tileFailed || !online ? "Offline" : style;

  useEffect(() => {
    if (!basemapMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setBasemapMenuOpen(false);
    };
    const onDown = (e: PointerEvent) => {
      if (!(e.target as Element).closest(".atlasBaseMenu,.atlasBaseBtn")) {
        setBasemapMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [basemapMenuOpen]);

  // Build isolated spatial index for individual point observations (lab, kit, monitoring, local).
  const pointIndex = useMemo(() => {
    const tree = new Supercluster<ClusterProps, ClusterAcc>({
      radius: 56,
      extent: 512,
      maxZoom: 15,
      minPoints: 3,
      map: (p) => ({ above: p.above, indet: p.indet }),
      reduce: (a, b) => {
        a.above += b.above;
        a.indet += b.indet;
      },
    });
    if (pointObservations.length > 0) {
      tree.load(
        pointObservations.map((obs, idx) => ({
          type: "Feature" as const,
          geometry: {
            type: "Point" as const,
            coordinates: [obs.lng, obs.lat],
          },
          properties: {
            idx,
            above: obs.classification === "exceeds" ? 1 : 0,
            indet: obs.classification === "indeterminate" ? 1 : 0,
          },
        })),
      );
    }
    return tree;
  }, [pointObservations]);

  // Completely isolated spatial index for aggregated Eawag 1 km² pixel synthesis cells.
  // Never merged into individual well clusters.
  const pixelIndex = useMemo(() => {
    const tree = new Supercluster<ClusterProps, ClusterAcc>({
      radius: 68,
      extent: 512,
      maxZoom: 11,
      minPoints: 3,
      map: (p) => ({ above: p.above, indet: p.indet }),
      reduce: (a, b) => {
        a.above += b.above;
        a.indet += b.indet;
      },
    });
    if (pixelObservations.length > 0) {
      tree.load(
        pixelObservations.map((obs, idx) => ({
          type: "Feature" as const,
          geometry: {
            type: "Point" as const,
            coordinates: [obs.lng, obs.lat],
          },
          properties: {
            idx,
            above: obs.classification === "exceeds" ? 1 : 0,
            indet: obs.classification === "indeterminate" ? 1 : 0,
          },
        })),
      );
    }
    return tree;
  }, [pixelObservations]);

  // Initialize Leaflet map once.
  useEffect(() => {
    const el = rootRef.current!;
    const map = (mapRef.current = L.map(el, {
      zoomControl: false,
      attributionControl: false,
      minZoom: 2,
      maxZoom: 19,
      worldCopyJump: true,
      zoomSnap: 0.25,
      zoomAnimation: false,
      fadeAnimation: false,
      markerZoomAnimation: false,
      preferCanvas: true,
      maxBounds: [
        [-85, -540],
        [85, 540],
      ],
      maxBoundsViscosity: 0.65,
    }));

    map.setView([initialCamera.lat, initialCamera.lng], initialCamera.zoom, {
      animate: false,
    });
    L.control.scale({ imperial: false, position: "bottomright" }).addTo(map);

    const saveCamera = () => {
      if (!el.clientWidth) return;
      const c = map.getCenter().wrap();
      onCameraRef.current({ lat: c.lat, lng: c.lng, zoom: map.getZoom() });
    };
    map.on("moveend", saveCamera);

    const observer = new ResizeObserver(() => {
      if (el.clientWidth) {
        map.invalidateSize({ pan: false, animate: false });
      }
    });
    observer.observe(el);

    const onNet = () => {
      setOnline(navigator.onLine);
      setTileFailed(false);
    };
    window.addEventListener("online", onNet);
    window.addEventListener("offline", onNet);

    return () => {
      observer.disconnect();
      map.off("moveend", saveCamera);
      map.remove();
      mapRef.current = undefined;
      window.removeEventListener("online", onNet);
      window.removeEventListener("offline", onNet);
    };
  }, []);

  // Respond to external fly-to requests (place search, dataset focus, record zoom).
  useEffect(() => {
    if (!flyRequest || !mapRef.current) return;
    mapRef.current.setView([flyRequest.lat, flyRequest.lng], flyRequest.zoom, {
      animate: false,
    });
  }, [flyRequest]);

  // Manage online vector/raster tile layers.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    setTilesBusy(activeBase !== "Offline");
    if (activeBase === "Offline") return;

    let alive = true;
    let layer: L.GridLayer | undefined;

    const attach = (l: L.GridLayer) => {
      if (!alive) return;
      layer = l;
      l.on("loading", () => alive && setTilesBusy(true));
      l.on("load", () => alive && setTilesBusy(false));
      l.on("tileerror", () => {
        if (alive) {
          setTileFailed(true);
          setTilesBusy(false);
        }
      });
      l.addTo(map);
    };

    if (activeBase === "Streets") {
      attach(
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxNativeZoom: 19,
          maxZoom: 19,
          keepBuffer: 1,
        }),
      );
    } else {
      fetch("https://tiles.openfreemap.org/planet", {
        referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(9000),
      })
        .then((r) => r.json())
        .then(({ tiles }) => attach(new BaseTiles(tiles[0])))
        .catch(() => {
          if (alive) {
            setTileFailed(true);
            setTilesBusy(false);
          }
        });
    }

    return () => {
      alive = false;
      layer?.remove();
    };
  }, [activeBase]);

  // Built-in offline geographical backdrop canvas rendered in mapPane behind tiles.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const backdrop = document.createElement("canvas");
    backdrop.className = "atlasBackdrop";
    const tilePane = map.getPanes().tilePane;
    tilePane.parentElement?.insertBefore(backdrop, tilePane);
    const ctx = backdrop.getContext("2d")!;

    const renderBackdrop = () => {
      const size = map.getSize();
      const d = Math.min(window.devicePixelRatio || 1, 2);
      backdrop.width = size.x * d;
      backdrop.height = size.y * d;
      backdrop.style.width = `${size.x}px`;
      backdrop.style.height = `${size.y}px`;
      L.DomUtil.setPosition(backdrop, map.containerPointToLayerPoint([0, 0]));
      ctx.setTransform(d, 0, 0, d, 0, 0);
      drawOfflineBackdrop(ctx, map, size, activeBase === "Offline");
    };

    renderBackdrop();
    map.on("moveend resize zoomend", renderBackdrop);
    return () => {
      map.off("moveend resize zoomend", renderBackdrop);
      backdrop.remove();
    };
  }, [activeBase]);

  // Render evidence overlay canvas (pixels underneath, individual observations & clusters on top).
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const canvas = document.createElement("canvas");
    canvas.className = "atlasOverlay";
    map.getPanes().overlayPane.append(canvas);
    const c = canvas.getContext("2d")!;

    type Hit = {
      x: number;
      y: number;
      r: number;
      lat: number;
      lng: number;
      kind: "point" | "pixel" | "point_cluster" | "pixel_cluster";
      clusterId?: number;
      obs?: AtlasObservation;
    };
    let hits: Hit[] = [];
    let hoveredKey = "";

    const draw = () => {
      const size = map.getSize();
      if (!size.x || !size.y) return;
      const d = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = size.x * d;
      canvas.height = size.y * d;
      canvas.style.width = `${size.x}px`;
      canvas.style.height = `${size.y}px`;
      L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint([0, 0]));
      c.setTransform(d, 0, 0, d, 0, 0);
      c.clearRect(0, 0, size.x, size.y);
      hits = [];

      const zoom = map.getZoom();
      const clusterZoom = Math.max(0, Math.round(zoom));
      const b = map.getBounds().pad(0.08);
      const bbox: [number, number, number, number] = [
        Math.max(-180, b.getWest()),
        Math.max(-85, b.getSouth()),
        Math.min(180, b.getEast()),
        Math.min(85, b.getNorth()),
      ];

      c.textBaseline = "middle";
      c.textAlign = "center";

      // PASS 1: Eawag 1 km² aggregated grid cells (always drawn underneath individual wells).
      if (pixelObservations.length > 0) {
        const pixelFeatures = pixelIndex.getClusters(bbox, clusterZoom);
        for (const f of pixelFeatures) {
          const [lng, lat] = f.geometry.coordinates;
          const p = f.properties as
            | (ClusterProps & { cluster?: false })
            | (ClusterAcc & { cluster: true; cluster_id: number; point_count: number });
          const { x, y } = map.latLngToContainerPoint([lat, lng]);
          if (x < -30 || x > size.x + 30 || y < -30 || y > size.y + 30) continue;

          if ("cluster" in p && p.cluster) {
            const n = p.point_count;
            const half = n >= 5000 ? 17 : n >= 500 ? 15 : n >= 50 ? 13 : 11;
            const side = half * 2;
            const rx = 4;

            // Soft white halo + muted slate-plum rounded square
            c.beginPath();
            c.roundRect(x - half - 1.5, y - half - 1.5, side + 3, side + 3, rx + 1);
            c.fillStyle = "rgba(255, 255, 255, 0.85)";
            c.fill();

            c.beginPath();
            c.roundRect(x - half, y - half, side, side, rx);
            c.fillStyle = COLOR_PIXEL_CLUSTER_FILL;
            c.fill();

            // Restrained bottom split bar inside square (above vs at/below threshold)
            const barW = side - 4;
            const barH = 2.5;
            const barX = x - half + 2;
            const barY = y + half - 4.5;
            const aboveW = (barW * p.above) / n;
            c.fillStyle = COLOR_BELOW;
            c.fillRect(barX, barY, barW, barH);
            if (aboveW > 0) {
              c.fillStyle = COLOR_EXCEEDS;
              c.fillRect(barX, barY, aboveW, barH);
            }

            c.font = `700 ${n >= 1000 ? 10 : 10.5}px Manrope, system-ui, sans-serif`;
            c.fillStyle = "#ffffff";
            c.fillText(formatCompactCount(n), x, y - 1);

            hits.push({
              x,
              y,
              r: half + 4,
              lat,
              lng,
              kind: "pixel_cluster",
              clusterId: p.cluster_id,
            });
          } else {
            const obs = pixelObservations[(p as ClusterProps).idx];
            if (!obs) continue;
            const half = zoom >= 13 ? 6 : zoom >= 10 ? 4.5 : 3.5;
            const col = classificationColor(obs);
            c.save();
            c.globalAlpha = 0.72;
            c.fillStyle = col;
            c.fillRect(x - half, y - half, half * 2, half * 2);
            c.globalAlpha = 0.9;
            c.strokeStyle = "#ffffff";
            c.lineWidth = 1;
            c.strokeRect(x - half, y - half, half * 2, half * 2);
            c.restore();

            hits.push({
              x,
              y,
              r: Math.max(9, half + 4),
              lat,
              lng,
              kind: "pixel",
              obs,
            });
          }
        }
      }

      // PASS 2: Individual observations & clusters (lab, field_kit, monitoring, opt-in local).
      if (pointObservations.length > 0) {
        const pointFeatures = pointIndex.getClusters(bbox, clusterZoom);
        for (const f of pointFeatures) {
          const [lng, lat] = f.geometry.coordinates;
          const p = f.properties as
            | (ClusterProps & { cluster?: false })
            | (ClusterAcc & { cluster: true; cluster_id: number; point_count: number });
          const { x, y } = map.latLngToContainerPoint([lat, lng]);
          if (x < -30 || x > size.x + 30 || y < -30 || y > size.y + 30) continue;

          if ("cluster" in p && p.cluster) {
            const n = p.point_count;
            const r =
              n >= 10000
                ? 20.5
                : n >= 1000
                  ? 18
                  : n >= 100
                    ? 15.5
                    : n >= 10
                      ? 13.5
                      : 11.5;

            const isHovered = hoveredKey === `pc:${p.cluster_id}`;

            // Subtle drop shadow / outer white halo
            c.beginPath();
            c.arc(x, y, r + (isHovered ? 3.5 : 2.5), 0, Math.PI * 2);
            c.fillStyle = "rgba(255, 255, 255, 0.94)";
            c.fill();

            // Inner dark slate-teal core
            c.beginPath();
            c.arc(x, y, r - 1.5, 0, Math.PI * 2);
            c.fillStyle = isHovered ? "#134e4a" : COLOR_CLUSTER_FILL;
            c.fill();

            // Threshold split arc ring around cluster
            const ringR = r + 0.25;
            c.lineWidth = 2.6;
            c.beginPath();
            c.arc(x, y, ringR, 0, Math.PI * 2);
            c.strokeStyle = COLOR_BELOW;
            c.stroke();

            const start = -Math.PI / 2;
            const aboveEnd = start + (Math.PI * 2 * p.above) / n;
            if (p.above > 0) {
              c.beginPath();
              c.arc(x, y, ringR, start, aboveEnd);
              c.strokeStyle = COLOR_EXCEEDS;
              c.stroke();
            }
            if (p.indet > 0) {
              c.beginPath();
              c.arc(x, y, ringR, aboveEnd, aboveEnd + (Math.PI * 2 * p.indet) / n);
              c.strokeStyle = COLOR_INDET;
              c.stroke();
            }

            c.font = `700 ${n >= 1000 ? 10.5 : 11}px Manrope, system-ui, sans-serif`;
            c.fillStyle = "#ffffff";
            c.fillText(formatCompactCount(n), x, y + 0.5);

            hits.push({
              x,
              y,
              r: r + 5,
              lat,
              lng,
              kind: "point_cluster",
              clusterId: p.cluster_id,
            });
          } else {
            const obs = pointObservations[(p as ClusterProps).idx];
            if (!obs) continue;
            const col = classificationColor(obs);
            const r = zoom >= 15 ? 5.2 : zoom >= 11 ? 4.4 : 3.8;

            if (obs.evidenceType === "field_kit") {
              // Diamond: Field-kit screening observation
              const s = r * 1.28;
              c.beginPath();
              c.moveTo(x, y - s);
              c.lineTo(x + s, y);
              c.lineTo(x, y + s);
              c.lineTo(x - s, y);
              c.closePath();
              c.fillStyle = col;
              c.fill();
              c.strokeStyle = "#ffffff";
              c.lineWidth = 1.25;
              c.stroke();
            } else if (obs.evidenceType === "monitoring") {
              // Triangle: Monitoring station
              const h = r * 1.35;
              c.beginPath();
              c.moveTo(x, y - h);
              c.lineTo(x + h * 0.92, y + h * 0.72);
              c.lineTo(x - h * 0.92, y + h * 0.72);
              c.closePath();
              c.fillStyle = col;
              c.fill();
              c.strokeStyle = "#ffffff";
              c.lineWidth = 1.25;
              c.stroke();
            } else if (obs.evidenceType === "local") {
              // Circle with double outer accent ring: Opt-in local import
              c.beginPath();
              c.arc(x, y, r + 2.4, 0, Math.PI * 2);
              c.strokeStyle = "#173c35";
              c.lineWidth = 1.5;
              c.stroke();
              c.beginPath();
              c.arc(x, y, r, 0, Math.PI * 2);
              c.fillStyle = col;
              c.fill();
              c.strokeStyle = "#ffffff";
              c.lineWidth = 1.3;
              c.stroke();
            } else {
              // Filled circle: Laboratory observation
              c.beginPath();
              c.arc(x, y, r, 0, Math.PI * 2);
              c.fillStyle = col;
              c.fill();
              c.strokeStyle = "#ffffff";
              c.lineWidth = 1.3;
              c.stroke();
              // Paired calibration pinpoint dot
              if (obs.isPairedCalibration) {
                c.beginPath();
                c.arc(x, y, Math.max(1.3, r * 0.34), 0, Math.PI * 2);
                c.fillStyle = "#ffffff";
                c.fill();
              }
            }

            hits.push({
              x,
              y,
              r: 11,
              lat,
              lng,
              kind: "point",
              obs,
            });
          }
        }
      }

      // PASS 3: Selected observation highlight pin / frame
      if (selected) {
        const { x, y } = map.latLngToContainerPoint([selected.lat, selected.lng]);
        const col = classificationColor(selected);
        if (selected.isAggregatePixel) {
          c.beginPath();
          c.roundRect(x - 10, y - 10, 20, 20, 4);
          c.strokeStyle = "#173c47";
          c.lineWidth = 2.5;
          c.stroke();
          c.fillStyle = col;
          c.fillRect(x - 6, y - 6, 12, 12);
          c.strokeStyle = "#ffffff";
          c.lineWidth = 1.5;
          c.strokeRect(x - 6, y - 6, 12, 12);
        } else {
          // Crisp map pin above selected point
          c.beginPath();
          c.moveTo(x, y);
          c.bezierCurveTo(x - 3.5, y - 6, x - 14, y - 15, x - 14, y - 24);
          c.arc(x, y - 24, 14, Math.PI, 2 * Math.PI);
          c.bezierCurveTo(x + 14, y - 15, x + 3.5, y - 6, x, y);
          c.fillStyle = "#163b47";
          c.fill();
          c.strokeStyle = "#ffffff";
          c.lineWidth = 2;
          c.stroke();

          c.beginPath();
          c.arc(x, y - 24, 5.5, 0, Math.PI * 2);
          c.fillStyle = col;
          c.fill();
          c.strokeStyle = "#ffffff";
          c.lineWidth = 1.5;
          c.stroke();
        }
      }
    };

    const findBestHit = (pt: L.Point): Hit | undefined => {
      // Prioritize individual point hits and point clusters over underlying pixel layers.
      const order: Hit["kind"][] = [
        "point",
        "point_cluster",
        "pixel",
        "pixel_cluster",
      ];
      for (const kind of order) {
        let best: Hit | undefined;
        let bestDist = Infinity;
        for (const h of hits) {
          if (h.kind !== kind) continue;
          const d2 = (h.x - pt.x) ** 2 + (h.y - pt.y) ** 2;
          if (d2 <= h.r * h.r && d2 < bestDist) {
            bestDist = d2;
            best = h;
          }
        }
        if (best) return best;
      }
      return undefined;
    };

    const onClick = (e: L.LeafletMouseEvent) => {
      const hit = findBestHit(e.containerPoint);
      if (!hit) {
        onBgClickRef.current?.();
        return;
      }

      if (hit.kind === "point_cluster" && hit.clusterId !== undefined) {
        const nextZoom = Math.min(
          16,
          Math.max(map.getZoom() + 1.5, pointIndex.getClusterExpansionZoom(hit.clusterId)),
        );
        map.setView([hit.lat, hit.lng], nextZoom, { animate: false });
        return;
      }

      if (hit.kind === "pixel_cluster" && hit.clusterId !== undefined) {
        const nextZoom = Math.min(
          13,
          Math.max(map.getZoom() + 1.5, pixelIndex.getClusterExpansionZoom(hit.clusterId)),
        );
        map.setView([hit.lat, hit.lng], nextZoom, { animate: false });
        return;
      }

      if (hit.obs) {
        // Collect all overlapping visible observations within 11px of the clicked point
        // so users can inspect every distinct record at coincident or overlapping coordinates.
        const nearby: { obs: AtlasObservation; dist: number }[] = [];
        const seen = new Set<string>();
        for (const candidate of hits) {
          if (!candidate.obs || seen.has(candidate.obs.atlasId)) continue;
          const d2 = (candidate.x - hit.x) ** 2 + (candidate.y - hit.y) ** 2;
          if (d2 <= 121) {
            seen.add(candidate.obs.atlasId);
            nearby.push({ obs: candidate.obs, dist: d2 });
          }
        }
        nearby.sort((a, b) => {
          if (a.obs.atlasId === hit.obs!.atlasId) return -1;
          if (b.obs.atlasId === hit.obs!.atlasId) return 1;
          // Non-pixel individual observations first, then by distance, then deterministic ID.
          if (a.obs.isAggregatePixel !== b.obs.isAggregatePixel) {
            return a.obs.isAggregatePixel ? 1 : -1;
          }
          return a.dist - b.dist || a.obs.atlasId.localeCompare(b.obs.atlasId);
        });
        onSelectRef.current(nearby.map((n) => n.obs));
      }
    };

    const onMove = (e: L.LeafletMouseEvent) => {
      const hit = findBestHit(e.containerPoint);
      map.getContainer().style.cursor = hit ? "pointer" : "";
      const nextKey =
        hit?.kind === "point_cluster" ? `pc:${hit.clusterId}` : "";
      if (nextKey !== hoveredKey) {
        hoveredKey = nextKey;
        draw();
      }
    };

    draw();
    map.on("moveend resize zoomend", draw);
    map.on("click", onClick);
    map.on("mousemove", onMove);

    return () => {
      canvas.remove();
      map.off("moveend resize zoomend", draw);
      map.off("click", onClick);
      map.off("mousemove", onMove);
    };
  }, [pointIndex, pixelIndex, pointObservations, pixelObservations, selected]);

  function locateMe() {
    if (!navigator.geolocation) {
      setLocStatus("Location unavailable.");
      return;
    }
    setLocStatus("Locating…");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const map = mapRef.current;
        if (!map) return;
        const pos = L.latLng(coords.latitude, coords.longitude);
        locateRef.current?.remove();
        locateRef.current = L.circleMarker(pos, {
          radius: 7,
          color: "#ffffff",
          weight: 2,
          fillColor: "#195c51",
          fillOpacity: 1,
        }).addTo(map);
        map.setView(pos, 11, { animate: false });
        setLocStatus("");
      },
      () => setLocStatus("Location permission denied."),
      { timeout: 9000 },
    );
  }

  return (
    <>
      <div
        ref={rootRef}
        className="atlasMapCanvas"
        aria-label="Unified global groundwater arsenic atlas"
      />

      <div className="atlasCredit">
        {tilesBusy && <span role="status">Loading map… · </span>}
        {activeBase === "Offline" ? (
          tileFailed ? (
            "Offline basemap (Natural Earth)"
          ) : (
            "Offline basemap"
          )
        ) : (
          <>
            {activeBase === "Terrain" && (
              <>
                <a href="https://openfreemap.org/" target="_blank" rel="noreferrer">
                  OpenFreeMap
                </a>{" "}
                ·{" "}
                <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">
                  OpenMapTiles
                </a>{" "}
                ·{" "}
              </>
            )}
            <a
              href="https://www.openstreetmap.org/copyright"
              target="_blank"
              rel="noreferrer"
            >
              © OpenStreetMap
            </a>
          </>
        )}
      </div>

      <div className="atlasMapControls">
        {locStatus && (
          <button
            type="button"
            className="atlasLocPill"
            onClick={() => setLocStatus("")}
          >
            {locStatus}
          </button>
        )}

        {basemapMenuOpen && (
          <div className="atlasBaseMenu" role="dialog" aria-label="Base map">
            <div className="atlasBaseMenuTitle">Base map</div>
            {(
              [
                ["Terrain", "Light map"],
                ["Streets", "Streets"],
                ["Offline", "Offline coastlines"],
              ] as const
            ).map(([key, label]) => (
              <button
                type="button"
                key={key}
                aria-pressed={key === activeBase}
                disabled={!online && key !== "Offline"}
                onClick={() => {
                  setStyle(key);
                  setTileFailed(false);
                  onBaseStyleChange(key);
                  setBasemapMenuOpen(false);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        <div className="atlasControlGroup" role="group" aria-label="Map tools">
          <button
            type="button"
            className="atlasBaseBtn"
            aria-expanded={basemapMenuOpen}
            aria-label="Base map style"
            title="Base map style"
            onClick={() => setBasemapMenuOpen((o) => !o)}
          >
            <Layers size={17} />
          </button>
          <button
            type="button"
            aria-label="My location"
            title="Center on my location"
            onClick={locateMe}
          >
            <LocateFixed size={17} />
          </button>
          <button
            type="button"
            aria-label="Reset world view"
            title="Reset world view"
            onClick={() => {
              mapRef.current?.setView([22, 14], 2.2, { animate: false });
            }}
          >
            <Globe2 size={17} />
          </button>
        </div>

        <div className="atlasControlGroup" role="group" aria-label="Zoom">
          <button
            type="button"
            aria-label="Zoom in"
            title="Zoom in"
            onClick={() => mapRef.current?.zoomIn(1, { animate: false })}
          >
            <Plus size={17} />
          </button>
          <button
            type="button"
            aria-label="Zoom out"
            title="Zoom out"
            onClick={() => mapRef.current?.zoomOut(1, { animate: false })}
          >
            <Minus size={17} />
          </button>
        </div>
      </div>
    </>
  );
}
