import { useEffect, useMemo, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  CircleMarker,
  MapContainer,
  Polyline,
  Tooltip,
  useMap,
  useMapEvents,
} from "react-leaflet";
import type { Measurement, WaterSource } from "../../types/aquifer";

const initialCenter: [number, number] = [23.79, 90.4];
const gridStyle = {
  color: "#8fa89a",
  opacity: 0.62,
  weight: 1,
};

const colors = {
  low: "#0c806c",
  moderate: "#e5a037",
  high: "#c64c43",
  unknown: "#879895",
};

function tier(value: number | undefined): keyof typeof colors {
  if (value === undefined) return "unknown";
  if (value <= 10) return "low";
  if (value <= 50) return "moderate";
  return "high";
}

function gridCoordinates(min: number, max: number): number[] {
  const target = (max - min) / 7;
  if (!Number.isFinite(target) || target <= 0) return [];
  const unit = 10 ** Math.floor(Math.log10(target));
  const step =
    ([1, 2, 5, 10].find((factor) => factor * unit >= target) ?? 10) * unit;
  const coordinates: number[] = [];
  for (
    let index = Math.ceil(min / step);
    index <= Math.floor(max / step);
    index++
  ) {
    coordinates.push(index * step);
  }
  return coordinates;
}

function CoordinateGrid() {
  const map = useMap();
  const [bounds, setBounds] = useState(() => map.getBounds());
  useMapEvents({
    moveend: () => setBounds(map.getBounds()),
    resize: () => setBounds(map.getBounds()),
  });
  const south = bounds.getSouth();
  const north = bounds.getNorth();
  const west = bounds.getWest();
  const east = bounds.getEast();

  return (
    <>
      {gridCoordinates(south, north).map((latitude) => (
        <Polyline
          key={`lat-${latitude}`}
          pane="tilePane"
          interactive={false}
          positions={[
            [latitude, west],
            [latitude, east],
          ]}
          pathOptions={gridStyle}
        />
      ))}
      {gridCoordinates(west, east).map((longitude) => (
        <Polyline
          key={`lon-${longitude}`}
          pane="tilePane"
          interactive={false}
          positions={[
            [south, longitude],
            [north, longitude],
          ]}
          pathOptions={gridStyle}
        />
      ))}
    </>
  );
}

function FlyToSelection({ source }: { source: WaterSource | null }) {
  const map = useMap();
  useEffect(() => {
    if (!source) return;
    map.flyTo(
      [source.latitude, source.longitude],
      Math.max(map.getZoom(), 12),
      {
        duration: 0.5,
      },
    );
  }, [map, source?.source_id]);
  return null;
}

function ViewportMarkers({
  sources,
  readings,
  threshold,
  selectedId,
  onSelect,
  onVisibleCount,
}: {
  sources: WaterSource[];
  readings: Map<string, Measurement>;
  threshold: number;
  selectedId: string | null;
  onSelect: (sourceId: string) => void;
  onVisibleCount: (count: number) => void;
}) {
  const map = useMap();
  const [bounds, setBounds] = useState(() => map.getBounds());
  const renderer = useMemo(() => L.canvas({ padding: 0.4 }), []);
  useMapEvents({
    moveend: () => setBounds(map.getBounds()),
    zoomend: () => setBounds(map.getBounds()),
  });
  const visible = useMemo(
    () =>
      sources.filter((source) =>
        bounds.contains([source.latitude, source.longitude]),
      ),
    [bounds, sources],
  );
  useEffect(
    () => onVisibleCount(visible.length),
    [onVisibleCount, visible.length],
  );

  return (
    <>
      {visible.map((source) => {
        const reading = readings.get(source.source_id);
        const value = reading?.normalized_ug_l;
        const readingTier = tier(value);
        const isSelected = source.source_id === selectedId;
        const overThreshold = value !== undefined && value > threshold;
        return (
          <CircleMarker
            key={source.source_id}
            center={[source.latitude, source.longitude]}
            radius={isSelected ? 8 : overThreshold ? 6 : 5}
            renderer={renderer}
            pathOptions={{
              color: isSelected ? "#123f38" : "#fffdf7",
              weight: isSelected ? 3 : 1.5,
              fillColor: colors[readingTier],
              fillOpacity: 0.96,
            }}
            eventHandlers={{ click: () => onSelect(source.source_id) }}
          >
            <Tooltip direction="top" offset={[0, -8]}>
              <span className="aq-map-tooltip">
                <b>{source.external_id}</b>
                <br />
                {value === undefined
                  ? "No verified reading"
                  : `${value} µg/L · ${readingTier}`}
              </span>
            </Tooltip>
          </CircleMarker>
        );
      })}
    </>
  );
}

export default function MapSurface({
  sources,
  readings,
  threshold,
  selectedId,
  onSelect,
  focusSource,
}: {
  sources: WaterSource[];
  readings: Map<string, Measurement>;
  threshold: number;
  selectedId: string | null;
  onSelect: (sourceId: string) => void;
  focusSource: WaterSource | null;
}) {
  const [visibleCount, setVisibleCount] = useState(0);
  return (
    <div
      className="aq-map-surface"
      role="region"
      aria-label="Interactive well map"
    >
      <MapContainer
        center={initialCenter}
        zoom={8}
        minZoom={5}
        maxZoom={18}
        scrollWheelZoom
        keyboard
        preferCanvas
        attributionControl={false}
        zoomControl
      >
        <CoordinateGrid />
        <ViewportMarkers
          sources={sources}
          readings={readings}
          threshold={threshold}
          selectedId={selectedId}
          onSelect={onSelect}
          onVisibleCount={setVisibleCount}
        />
        <FlyToSelection source={focusSource} />
      </MapContainer>
      <div className="aq-map-scale-note" aria-live="polite">
        <span>{visibleCount.toLocaleString()} visible markers</span>
        <span>Canvas renderer</span>
      </div>
    </div>
  );
}
