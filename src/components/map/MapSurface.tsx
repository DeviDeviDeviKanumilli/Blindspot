import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  Circle,
  CircleMarker,
  MapContainer,
  Pane,
  Polyline,
  TileLayer,
  Tooltip,
  useMap,
  useMapEvents,
} from "react-leaflet";
import type { Measurement, WaterSource } from "../../types/aquifer";
import type { Alternative } from "../../engine/spatial";

const initialCenter: [number, number] = [23.79, 90.4];
const streetTiles =
  import.meta.env.VITE_MAP_TILE_URL ||
  "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const streetAttribution =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
type Position = { center: [number, number]; accuracy: number };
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
          pane="aq-coordinate-grid"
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
          pane="aq-coordinate-grid"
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
  alternatives,
}: {
  sources: WaterSource[];
  readings: Map<string, Measurement>;
  threshold: number;
  selectedId: string | null;
  onSelect: (sourceId: string) => void;
  focusSource: WaterSource | null;
  alternatives: readonly Alternative[];
}) {
  const map = useRef<L.Map>(null);
  const [visibleCount, setVisibleCount] = useState(0);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [streets, setStreets] = useState(false);
  const [tilesMissing, setTilesMissing] = useState(false);
  const [position, setPosition] = useState<Position | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState("");
  const showStreets = online && streets;

  useEffect(() => {
    const update = () => {
      setOnline(navigator.onLine);
      setTilesMissing(false);
    };
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  const tileEvents = useMemo(
    () => ({
      tileerror: () => setTilesMissing(true),
      tileload: () => setTilesMissing(false),
    }),
    [],
  );

  function showLocation() {
    if (!navigator.geolocation) {
      setLocationError("This browser cannot provide your location.");
      return;
    }
    setLocating(true);
    setLocationError("");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const center: Position["center"] = [coords.latitude, coords.longitude];
        setPosition({ center, accuracy: coords.accuracy });
        map.current?.setView(center, Math.max(map.current.getZoom(), 15));
        setLocating(false);
      },
      ({ code }) => {
        setLocating(false);
        setLocationError(
          code === 1
            ? "Location access was blocked. You can allow it in your browser’s site settings."
            : "Your location is unavailable right now. Try again when your device has a location fix.",
        );
      },
      { timeout: 10_000, maximumAge: 30_000 },
    );
  }

  function returnToWells() {
    const source = focusSource ?? sources[0];
    if (source) map.current?.setView([source.latitude, source.longitude], 13);
  }

  return (
    <div role="region" aria-label="Interactive well map">
      <div className="aq-map-actions">
        <label>
          Base map
          <select
            value={streets ? "streets" : "grid"}
            onChange={(event) => {
              setStreets(event.target.value === "streets");
              setTilesMissing(false);
            }}
          >
            <option value="streets">OpenStreetMap streets</option>
            <option value="grid">Coordinate grid</option>
          </select>
        </label>
        <button type="button" disabled={locating} onClick={showLocation}>
          {locating ? "Finding your location…" : "Show my location"}
        </button>
        {position && (
          <>
            <button type="button" onClick={returnToWells}>
              Back to wells
            </button>
            <button
              type="button"
              onClick={() => {
                setPosition(null);
                setLocationError("");
                returnToWells();
              }}
            >
              Hide location
            </button>
          </>
        )}
        {locationError && <p role="status">{locationError}</p>}
        {!locationError && position && (
          <p role="status">
            Your location is on the map
            {Number.isFinite(position.accuracy) && position.accuracy > 0
              ? `, accurate to about ${Math.round(position.accuracy).toLocaleString()} m`
              : ""}
            .
          </p>
        )}
      </div>
      <div className="aq-map-surface">
        <MapContainer
          ref={map}
          center={initialCenter}
          zoom={8}
          minZoom={5}
          maxZoom={18}
          scrollWheelZoom
          keyboard
          preferCanvas
          zoomControl
        >
          <Pane
            name="aq-coordinate-grid"
            style={{ zIndex: 190, pointerEvents: "none" }}
          >
            <CoordinateGrid />
          </Pane>
          {showStreets && (
            <TileLayer
              url={streetTiles}
              attribution={streetAttribution}
              eventHandlers={tileEvents}
              maxNativeZoom={19}
              updateWhenIdle
              referrerPolicy="strict-origin-when-cross-origin"
            />
          )}
          {focusSource &&
            alternatives.map(({ source }) => (
              <Polyline
                key={source.source_id}
                interactive={false}
                positions={[
                  [focusSource.latitude, focusSource.longitude],
                  [source.latitude, source.longitude],
                ]}
                pathOptions={{ color: "#0f4c5c", weight: 2, dashArray: "5 6" }}
              />
            ))}
          <ViewportMarkers
            sources={sources}
            readings={readings}
            threshold={threshold}
            selectedId={selectedId}
            onSelect={onSelect}
            onVisibleCount={setVisibleCount}
          />
          <FlyToSelection source={focusSource} />
          {position && (
            <Pane name="aq-device-location" style={{ zIndex: 450 }}>
              {Number.isFinite(position.accuracy) && position.accuracy > 0 && (
                <Circle
                  center={position.center}
                  radius={position.accuracy}
                  interactive={false}
                  pathOptions={{
                    color: "#1d4ed8",
                    weight: 1,
                    fillOpacity: 0.08,
                  }}
                />
              )}
              <CircleMarker
                center={position.center}
                radius={7}
                pathOptions={{
                  color: "#fff",
                  weight: 2,
                  fillColor: "#1d4ed8",
                  fillOpacity: 1,
                }}
              >
                <Tooltip permanent direction="top">
                  Your location
                </Tooltip>
              </CircleMarker>
            </Pane>
          )}
        </MapContainer>
        <div className="aq-map-scale-note" aria-live="polite">
          <span>{visibleCount.toLocaleString()} visible markers</span>
        </div>
      </div>
      {streets && (!online || tilesMissing) && (
        <p className="aq-map-base-status" role="status">
          {online
            ? "Some street tiles are unavailable. The coordinate grid is still available."
            : "Offline coordinate grid · Streets load when you’re online."}
        </p>
      )}
    </div>
  );
}
