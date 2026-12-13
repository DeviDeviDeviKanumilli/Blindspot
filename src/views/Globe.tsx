import { recall, remember } from "../data/session";
import L from "leaflet";
import { Map as StreetIcon } from "lucide-react";
import { useState, useRef, useLayoutEffect } from "react";
import {
  geoOrthographic,
  geoPath,
  geoCentroid,
  geoContains,
  geoDistance,
  geoGraticule10,
} from "d3-geo";
import { feature } from "topojson-client";
import type { Topology, GeometryCollection } from "topojson-specification";
import iso from "../data/isoRegions.json";
import atlas from "world-atlas/countries-50m.json";
import {
  Search,
  Plus,
  Minus,
  Globe2,
  ChevronRight,
  X,
  ArrowLeft,
  Layers,
  HelpCircle,
} from "lucide-react";
import { MAP_DATASETS } from "../data/registry";
import {
  markNavigatedFromAtlas,
  seedAtlasCameraFromGlobe,
} from "../data/atlasAdapter";
import regions from "../data/hubeau_meta.json";
import "./globe.css";

type Point = [number, number];
const world = atlas as unknown as Topology<{
  countries: GeometryCollection<{ name: string }>;
}>;
const shapes = feature(world, world.objects.countries);
const grid = geoGraticule10();
const centers: Record<string, Point> = {
  "United States": [-98, 39],
  France: [2, 47],
  Mexico: [-102, 23],
  Pakistan: [70, 30],
  Bangladesh: [90, 24],
  Vietnam: [106, 20],
};
const display = new Intl.DisplayNames("en", { type: "region" });
type Place = {
  name: string;
  point: Point;
  shape?: (typeof shapes.features)[number];
  alias?: string;
};
const countries: Place[] = shapes.features.map((shape) => {
  const code = iso[String(shape.id) as keyof typeof iso];
  const original = shape.properties.name;
  const name =
    code && !original.includes("Ashmore")
      ? display.of(code) || original
      : original;
  return {
    name,
    shape,
    point: centers[name] || geoCentroid(shape),
    alias: [
      original,
      code,
      name === "United States" ? "USA" : name === "United Kingdom" ? "UK" : "",
    ].join(" "),
  };
});
// Small islands and territories omitted or grouped in Natural Earth at 1:50m.
const islands: Record<string, Point> = {
  Tuvalu: [179.2, -8.5],
  Tokelau: [-172, -9],
  "Christmas Island": [105.67, -10.48],
  Gibraltar: [-5.35, 36.13],
  "Cocos Islands": [96.83, -12.5],
  "Bouvet Island": [3.4, -54.43],
  "Caribbean Netherlands": [-68.25, 12.18],
  "Svalbard and Jan Mayen": [20, 78],
  "United States Minor Outlying Islands": [166.63, 19.3],
};
for (const [name, point] of Object.entries(islands))
  countries.push({ name, point });
for (const r of regions.filter((r) => r.lon < -10 || r.lon > 15)) {
  countries.push({
    name: r.name,
    point: [r.lon, r.lat],
    alias: r.name === "Guyane" ? "French Guiana" : "",
  });
}
const datasets = (name: string) =>
  MAP_DATASETS.filter(
    (d) => d.country === name || (d.id.startsWith("fr-") && d.region === name),
  );
const covered = countries
  .filter((c) => datasets(c.name).length)
  .sort((a, b) => a.name.localeCompare(b.name));
const normalize = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const initial = { lon: 51, lat: 26, z: 1 };
const clamp = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(n, max));
export default function Globe() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, resize] = useState([1, 1]);
  const [street, setStreet] = useState(false);
  const [camera, move] = useState(initial);
  const [place, select] = useState<Place>();
  const [kind, setKind] = useState("");
  const [guide, step] = useState(0);
  const [query, search] = useState("");
  const [browse, list] = useState(false);
  const touches = useRef(new Map<number, Point>());
  const dragged = useRef(false);
  const [w, h] = size;
  const narrow = window.innerWidth <= 950;
  const radius =
    Math.max(
      1,
      Math.min(
        narrow ? w * 0.45 : Math.max(1, w - 300) * 0.46,
        narrow ? h * 0.32 : h * 0.45,
      ),
    ) * camera.z;
  const center: Point = [
    narrow ? w / 2 : 162 + w / 2,
    h * (narrow ? 0.44 : 0.5),
  ];
  const projection = geoOrthographic()
    .rotate([-camera.lon, -camera.lat])
    .translate(center)
    .scale(radius)
    .clipExtent([
      [0, 0],
      [w, h],
    ]);
  const pins: Place[] = [];
  for (const p of new Set([place, ...covered])) {
    if (
      !p ||
      !covered.includes(p) ||
      geoDistance(p.point, [camera.lon, camera.lat]) >= 1.55
    )
      continue;
    const [x, y] = projection(p.point)!;
    if (
      !pins.some((other) => {
        const [a, b] = projection(other.point)!;
        return Math.hypot(x - a, y - b) < 15;
      })
    )
      pins.push(p);
  }
  function zoom(k: number) {
    move((c) => ({ ...c, z: clamp(c.z * k, 0.75, 45) }));
  }
  function focus(p?: Place) {
    setKind("");
    select(p);
    search("");
    list(false);
    move(
      p
        ? {
            lon: p.point[0],
            lat: p.point[1],
            z: p.name === "United States" ? 2 : 3,
          }
        : initial,
    );
  }
  useLayoutEffect(() => {
    const el = canvas.current!;
    const observer = new ResizeObserver(() =>
      resize([el.clientWidth, el.clientHeight]),
    );
    observer.observe(el);
    function wheel(e: WheelEvent) {
      e.preventDefault();
      zoom(Math.exp(-clamp(e.deltaY, -180, 180) * 0.002));
    }
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      observer.disconnect();
      el.removeEventListener("wheel", wheel);
    };
  }, []);
  useLayoutEffect(() => {
    const el = canvas.current!,
      ctx = el.getContext("2d")!;
    const d = Math.min(devicePixelRatio, 2);
    el.width = w * d;
    el.height = h * d;
    ctx.scale(d, d);
    const path = geoPath(projection, ctx);
    const [x, y] = center;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.shadowColor = "#264e582b";
    ctx.shadowBlur = 26;
    ctx.shadowOffsetY = 10;
    ctx.fillStyle = "#a9cbd3";
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.beginPath();
    path(grid);
    ctx.lineWidth = 0.55;
    ctx.strokeStyle = "#6994a357";
    ctx.stroke();
    ctx.beginPath();
    path(shapes);
    ctx.fillStyle = "#f4f1e5";
    ctx.fill();
    ctx.strokeStyle = "#9daaa3";
    ctx.lineWidth = 0.65;
    ctx.stroke();
    for (const p of new Set([...covered, ...(q ? matches : [])])) {
      if (!p.shape) continue;
      ctx.beginPath();
      path(p.shape);
      ctx.fillStyle =
        p === place || (q && matches.includes(p)) ? "#77b5a4" : "#d3e0cf";
      ctx.fill();
      ctx.strokeStyle = "#739c93";
      ctx.stroke();
    }
    const shade = ctx.createRadialGradient(
      x - radius * 0.22,
      y - radius * 0.25,
      radius * 0.28,
      x,
      y,
      radius,
    );
    shade.addColorStop(0, "#fff2");
    shade.addColorStop(0.92, "#23496709");
    shade.addColorStop(1, "#22456438");
    ctx.fillStyle = shade;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
    const boxes: number[][] = [];
    ctx.font = "650 12px Manrope, sans-serif";
    ctx.lineWidth = 3;
    ctx.lineJoin = "round";
    for (const p of [place, ...pins, ...countries]) {
      if (!p || geoDistance(p.point, [camera.lon, camera.lat]) > 1.45) continue;
      const pin = pins.includes(p);
      if (!pin && p !== place && camera.z < 2) continue;
      const [a, b] = projection(p.point)!,
        end = a + ctx.measureText(p.name).width + 14;
      if (end > w || a < 0 || b < 12 || b > h - 12) continue;
      if (boxes.some(([l, t, r]) => a < r && end > l && Math.abs(t - b) < 19))
        continue;
      if (
        pins.some((other) => {
          const [u, v] = projection(other.point)!;
          return other !== p && u > a && u < end + 4 && Math.abs(v - b) < 12;
        })
      )
        continue;
      boxes.push([a, b, end]);
      ctx.strokeStyle = "#ffffffde";
      ctx.fillStyle = pin ? "#153e40" : "#596a70";
      ctx.strokeText(p.name, a + 10, b + 4);
      ctx.fillText(p.name, a + 10, b + 4);
    }
    for (const p of pins) {
      const [a, b] = projection(p.point)!;
      ctx.beginPath();
      ctx.arc(a, b, p === place ? 6.5 : 4.5, 0, Math.PI * 2);
      ctx.fillStyle = "#076e6a";
      ctx.fill();
      ctx.strokeStyle = "white";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }, [camera, size, place, query]);
  const q = normalize(query.trim());
  const exactAlias = (p: Place) =>
    Number(
      !!q &&
        normalize(p.alias || "")
          .split(" ")
          .includes(q),
    );
  const coordinates = q.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  const target: Place | undefined =
    coordinates &&
    Math.abs(+coordinates[1]) <= 90 &&
    Math.abs(+coordinates[2]) <= 180
      ? { name: q, point: [+coordinates[2], +coordinates[1]] }
      : undefined;
  const matches = target
    ? [target]
    : countries
        .filter((p) => normalize(p.name + " " + (p.alias || "")).includes(q))
        .sort(
          (a, b) =>
            Number(normalize(b.name) === q) - Number(normalize(a.name) === q) ||
            exactAlias(b) - exactAlias(a) ||
            Number(normalize(b.name).startsWith(q)) -
              Number(normalize(a.name).startsWith(q)) ||
            a.name.localeCompare(b.name),
        );
  const results = (
    place
      ? datasets(place.name)
      : MAP_DATASETS.filter((d) =>
          q
            ? normalize(
                [
                  d.shortName,
                  d.country,
                  d.collectionDatePrecision,
                  d.citation,
                  d.method,
                  d.recordCount,
                ].join(" "),
              ).includes(q)
            : browse || d.id.startsWith("global"),
        )
  ).filter((d) => !kind || d.method === kind);
  function openGlobalAtlas() {
    markNavigatedFromAtlas(false);
    const targetLat = place ? place.point[1] : camera.lat;
    const targetLng = place ? place.point[0] : camera.lon;
    const targetZoom = place
      ? place.name === "United States"
        ? 4.25
        : 6
      : camera.z > 1.25
        ? Math.min(7, 2.25 + Math.log2(camera.z))
        : 2.25;
    seedAtlasCameraFromGlobe(targetLat, targetLng, targetZoom);
  }
  const show = browse || !!q || !!place;
  return (
    <section className="spatial atlas">
      <div
        style={{ visibility: street ? "hidden" : "visible" }}
        className="atlasWorld"
      >
        <div className="globeTopActions">
          <a
            className="atlasLaunchBtn"
            href="#map/atlas"
            onClick={openGlobalAtlas}
          >
            <Layers size={15} /> Global Atlas
          </a>
          <button
            className="streetToggle"
            title="OpenStreetMap requests tiles for the visible area"
            onClick={() => setStreet(true)}
          >
            <StreetIcon size={17} /> Street map
          </button>
        </div>
        <canvas
          ref={canvas}
          tabIndex={0}
          aria-label="Survey globe. Rotate with arrow keys and zoom with plus or minus."
          onKeyDown={(e) => {
            if (e.key === "+" || e.key === "=") zoom(1.3);
            if (e.key === "-") zoom(1 / 1.3);
            if (e.key.startsWith("Arrow")) {
              e.preventDefault();
              move({
                ...camera,
                lon:
                  camera.lon +
                  (e.key === "ArrowRight"
                    ? 10
                    : e.key === "ArrowLeft"
                      ? -10
                      : 0) /
                    camera.z,
                lat: clamp(
                  camera.lat +
                    (e.key === "ArrowUp"
                      ? 10
                      : e.key === "ArrowDown"
                        ? -10
                        : 0) /
                      camera.z,
                  -89,
                  89,
                ),
              });
            }
          }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            if (!touches.current.size) dragged.current = false;
            touches.current.set(e.pointerId, [e.clientX, e.clientY]);
          }}
          onPointerMove={(e) => {
            const old = touches.current.get(e.pointerId);
            if (!old) return;
            const dx = e.clientX - old[0],
              dy = e.clientY - old[1];
            if (!dragged.current && Math.hypot(dx, dy) < 3) return;
            dragged.current = true;
            touches.current.set(e.pointerId, [e.clientX, e.clientY]);
            const other = [...touches.current].find(
              ([id]) => id !== e.pointerId,
            )?.[1];
            if (other) {
              zoom(
                Math.hypot(e.clientX - other[0], e.clientY - other[1]) /
                  Math.max(1, Math.hypot(old[0] - other[0], old[1] - other[1])),
              );
              return;
            }
            move((c) => ({
              ...c,
              lon: c.lon - (dx * 65) / radius,
              lat: clamp(c.lat + (dy * 65) / radius, -89, 89),
            }));
          }}
          onPointerCancel={(e) => touches.current.delete(e.pointerId)}
          onPointerUp={(e) => {
            touches.current.delete(e.pointerId);
            if (dragged.current) return;
            const { offsetX: x, offsetY: y } = e.nativeEvent;
            if (Math.hypot(x - center[0], y - center[1]) > radius) return;
            const pt = projection.invert!([x, y])!;
            const closest = pins
              .slice()
              .sort(
                (a, b) => geoDistance(a.point, pt) - geoDistance(b.point, pt),
              )[0];
            const p =
              closest && geoDistance(closest.point, pt) * radius < 10
                ? closest
                : countries.find((c) => c.shape && geoContains(c.shape, pt));
            if (p) focus(p);
          }}
        />
        <div
          className="atlasPanel"
          onKeyDown={(e) => {
            if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
            if ((e.target as HTMLElement).closest("select")) return;
            const items = Array.from(
              e.currentTarget.querySelectorAll<HTMLElement>(
                ".atlasFind input,.atlasList button,.atlasList a",
              ),
            );
            e.preventDefault();
            items[
              clamp(
                items.indexOf(e.target as HTMLElement) +
                  (e.key === "ArrowDown" ? 1 : -1),
                0,
                items.length - 1,
              )
            ]?.focus();
          }}
        >
          <div className="atlasFind">
            <Search size={18} />
            <input
              aria-label="Search countries or datasets"
              placeholder="Country, dataset or lat, lon"
              value={query}
              onFocus={() => {
                select(undefined);
                list(true);
              }}
              onChange={(e) => search(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") focus();
                if (e.key === "Enter" && q) {
                  if (matches[0]) {
                    e.currentTarget.blur();
                    focus(matches[0]);
                  } else if (results[0]) location.hash = "map/" + results[0].id;
                }
              }}
            />
            {show && (
              <button aria-label="Clear and reset" onClick={() => focus()}>
                <X size={17} />
              </button>
            )}
          </div>
          <div className="atlasList" key={query + place?.name + browse}>
            {!show && guide > 0 && (
              <div className="guide">
                <b>
                  {guide} / 3 ·{" "}
                  {
                    ["Inspect a survey", "Compare coverage", "Prepare a visit"][
                      guide - 1
                    ]
                  }
                </b>
                <p>
                  {
                    [
                      "Open historical arsenic readings in Araihazar.",
                      "Set a travel radius and choose how many sites to inspect.",
                      "Export field cards and review follow-up checks.",
                    ][guide - 1]
                  }
                </p>
                <a
                  href={
                    guide === 1
                      ? "#map/bd-araihazar"
                      : guide === 2
                        ? "#map/bd-araihazar/plan"
                        : "#cards"
                  }
                >
                  {["Open Araihazar", "Open planner", "Field cards"][guide - 1]}{" "}
                  →
                </a>
                {guide < 3 && (
                  <button onClick={() => step(guide + 1)}>Next</button>
                )}
                <button
                  onClick={() => {
                    remember("aqGuide", "done");
                    step(0);
                  }}
                >
                  {guide < 3 ? "Skip" : "Done"}
                </button>
              </div>
            )}
            {show && (
              <div className="catalogFilters">
                <select
                  aria-label="Measurement type"
                  value={kind}
                  onChange={(e) => setKind(e.target.value)}
                >
                  <option value="">All methods</option>
                  {Array.from(new Set(MAP_DATASETS.map((d) => d.method))).map(
                    (m) => (
                      <option key={m} value={m}>
                        {m.replaceAll("_", " ")}
                      </option>
                    ),
                  )}
                </select>{" "}
                {results.length} datasets
                {q && " · " + matches.length + " places"}
              </div>
            )}
            {!q && !browse && !place && (
              <a
                className="atlasEntryRow"
                href="#map/atlas"
                onClick={openGlobalAtlas}
              >
                <Layers size={16} />
                <span>
                  Open Global Atlas
                  <small>Explore all international datasets on one map</small>
                </span>
                <ChevronRight size={15} />
              </a>
            )}
            {place ? (
              <>
                <button
                  onClick={() => {
                    focus();
                    list(true);
                  }}
                >
                  <ArrowLeft size={15} /> All locations
                </button>
                <h2>{place.name}</h2>
                {!results.length && !kind && (
                  <p>
                    No survey for this location. Browse global layers or{" "}
                    <a href="#ingest">import records</a>.
                  </p>
                )}
              </>
            ) : (
              <>
                <h3>
                  {q
                    ? "Countries"
                    : browse
                      ? "Survey locations"
                      : "Explore by location"}
                </h3>
                {(q
                  ? matches
                  : browse
                    ? covered
                    : covered.filter((c) =>
                        ["Bangladesh", "France", "United States"].includes(
                          c.name,
                        ),
                      )
                ).map((p) => (
                  <button key={p.name} onClick={() => focus(p)}>
                    {p.name}
                    <ChevronRight size={15} />
                  </button>
                ))}
                {!q && !browse && (
                  <button className="allPlaces" onClick={() => list(true)}>
                    Browse all datasets <ChevronRight size={15} />
                  </button>
                )}
                <h3>{q || browse ? "Datasets" : "Global layers"}</h3>
              </>
            )}
            {(!results.length && place && !kind
              ? MAP_DATASETS.filter((d) => d.id.startsWith("global"))
              : results
            ).map((d) => (
              <a key={d.id} href={"#map/" + d.id}>
                <span>
                  {d.shortName}
                  <small>
                    {d.recordCount.toLocaleString()}{" "}
                    {d.method === "pixel_synthesis" ? "pixels" : "records"} ·{" "}
                    {d.method.replaceAll("_", " ")} ·{" "}
                    {Array.from(
                      new Set(
                        d.collectionDatePrecision.match(/(?:19|20)\d{2}/g),
                      ),
                    ).join("–") || "Dates vary"}
                    {d.supportedModes.includes("spatial_optimization")
                      ? " · Planner"
                      : ""}
                  </small>
                </span>
                <ChevronRight size={15} />
              </a>
            ))}
            {q && !matches.length && !results.length && !kind && (
              <p>No matching country or dataset</p>
            )}
            {!q && !place && (
              <a href="#map/local">
                Local imports
                <ChevronRight size={15} />
              </a>
            )}
          </div>
          {!show && (
            <button
              type="button"
              className="atlasGuideBtn"
              aria-expanded={guide > 0}
              onClick={() => step(guide > 0 ? 0 : 1)}
            >
              <HelpCircle size={14} aria-hidden />
              {guide > 0 ? "Hide quick guide" : "Quick guide"}
            </button>
          )}
        </div>
        <div className="atlasTools">
          <button aria-label="Reset globe" onClick={() => focus()}>
            <Globe2 size={19} />
          </button>
          <button aria-label="Zoom in" onClick={() => zoom(1.4)}>
            <Plus size={19} />
          </button>
          <button aria-label="Zoom out" onClick={() => zoom(1 / 1.4)}>
            <Minus size={19} />
          </button>
        </div>
        <div className="atlasKey">Survey locations</div>
      </div>
      {street && (
        <StreetView
          camera={camera}
          close={(point) => {
            setStreet(false);
            if (geoDistance(point, [camera.lon, camera.lat]) > 0.01)
              select(undefined);
            move({ ...camera, lon: point[0], lat: point[1] });
          }}
        />
      )}
    </section>
  );
}

function StreetView({
  camera,
  close,
}: {
  camera: typeof initial;
  close: (p: Point) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map>();
  const [failed, fail] = useState(false);
  useLayoutEffect(() => {
    const m = L.map(root.current!, {
      minZoom: 2,
      maxZoom: 19,
      worldCopyJump: true,
      zoomControl: false,
    });
    map.current = m;
    m.setView(
      [clamp(camera.lat, -85, 85), camera.lon],
      Math.round(4 + Math.log2(camera.z)),
    );
    L.control.zoom({ position: "bottomright" }).addTo(m);
    const layer = L.tileLayer(
      "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
      {
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
        maxZoom: 19,
      },
    )
      .on("tileerror", () => fail(true))
      .on("loading", () => fail(false))
      .addTo(m);
    return () => {
      layer.off("tileerror").off("loading");
      m.remove();
    };
  }, [camera]);
  return (
    <div className="streetView">
      <div ref={root} className="streetCanvas" />
      <button
        className="streetToggle"
        onClick={() => {
          const c = map.current!.getCenter().wrap();
          close([c.lng, c.lat]);
        }}
      >
        <Globe2 size={17} /> Reference map · Back to globe
      </button>
      {failed && (
        <p role="status">Some streets could not load. Check your connection.</p>
      )}
    </div>
  );
}
