import L from "leaflet";
import { VectorTile } from "@mapbox/vector-tile";
import Pbf from "pbf";

// Draw only the visible OpenMapTiles features, leaving the observation layer independent.
export class BaseTiles extends L.GridLayer {
  constructor(private template: string) {
    super({
      tileSize: 512,
      maxNativeZoom: 20,
      keepBuffer: 1,
      updateWhenIdle: true,
    });
  }
  createTile(coords: L.Coords, done: L.DoneCallback) {
    const tile = document.createElement("canvas");
    const d = Math.min(2, devicePixelRatio);
    tile.width = tile.height = 512 * d;
    const c = tile.getContext("2d")!;
    c.scale(d, d);
    // Above native resolution, redraw a clipped child at screen resolution.
    // A 512px vector tile covers four of Leaflet's 256px tiles.
    const factor = 2 ** Math.max(0, coords.z - 15);
    const ox = (coords.x % factor) * 512;
    const oy = (coords.y % factor) * 512;
    const url = L.Util.template(this.template, {
      x: Math.floor(coords.x / factor),
      y: Math.floor(coords.y / factor),
      z: Math.min(14, coords.z - 1),
    });
    fetch(url, {
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(12000),
    })
      .then(async (res) => {
        if (!res.ok) throw Error("Map unavailable");
        const data = new VectorTile(new Pbf(await res.arrayBuffer()));
        const z = coords.z - 1;
        const colors: Record<string, string> = {
          wood: "#d9e4d3",
          forest: "#d9e4d3",
          park: "#dfe9d8",
          grass: "#e5ebdb",
          farmland: "#eeeede",
          residential: "#eeebe3",
          industrial: "#e8e4e0",
          wetland: "#dce6df",
          sand: "#f0efe6",
          cemetery: "#dfe5d8",
          scrub: "#e2e7d9",
          agriculture: "#eeebe3",
        };
        c.fillStyle = "#f0efe6";
        c.fillRect(0, 0, 512, 512);
        function draw(name: string, outline = false) {
          const layer = data.layers[name];
          if (!layer) return;
          const scale = (512 * factor) / layer.extent;
          for (let i = 0; i < layer.length; i++) {
            const f = layer.feature(i),
              kind = String(f.properties.class);
            if (f.type === 1) continue;
            let color = colors[kind],
              width = 0;
            switch (name) {
              case "water":
                color = "#a8c9d1";
                break;
              case "waterway":
                color = "#a8c9d1";
                width = kind === "river" ? 4 : 1.7;
                break;
              case "boundary":
                if (Number(f.properties.admin_level) > (z <= 4 ? 2 : 4)) continue;
                color = "#a9afa3";
                width = 1;
                break;
              case "building":
                color = "#dce6df";
                break;
              case "transportation": {
                const major = [
                  "motorway",
                  "trunk",
                  "primary",
                  "secondary",
                ].includes(kind);
                if (
                  [
                    "path",
                    "track",
                    "service",
                    "rail",
                    "minor_construction",
                  ].includes(kind) &&
                  z < 14
                )
                  continue;
                width =
                  (major ? 5.6 : kind === "tertiary" ? 3.9 : 2.3) *
                    (z < 10 ? 0.5 : Math.sqrt(factor)) +
                  (outline ? 1.4 : 0);
                color = outline ? "#d3ccbd" : major ? "#f8edd2" : "#fffdfa";
                break;
              }
            }
            if (!color) continue;
            c.beginPath();
            for (const path of f.loadGeometry())
              path.forEach((pt, j) =>
                j
                  ? c.lineTo(pt.x * scale - ox, pt.y * scale - oy)
                  : c.moveTo(pt.x * scale - ox, pt.y * scale - oy),
              );
            if (width) {
              c.lineWidth = width;
              c.strokeStyle = color;
              c.stroke();
            } else {
              c.fillStyle = color;
              c.fill("evenodd");
            }
          }
        }
        draw("landcover");
        draw("landuse");
        draw("water");
        draw("waterway");
        draw("boundary");
        if (z >= 13) draw("building");
        draw("transportation", true);
        draw("transportation");
        const labels = data.layers.place,
          taken: number[][] = [];
        if (labels)
          for (let i = 0; i < labels.length; i++) {
            const f = labels.feature(i),
              p = f.properties;
            const text = String(
              p["name:en"] || p["name:latin"] || p.name || "",
            );
            if (!text || f.type !== 1) continue;
            if (z <= 3 && String(p.class) === "continent") continue;
            const pt = f.loadGeometry()[0][0],
              x = (pt.x * 512 * factor) / labels.extent - ox,
              y = (pt.y * 512 * factor) / labels.extent - oy;
            c.font =
              (["city", "town", "country"].includes(String(p.class))
                ? "600 16"
                : "500 13") + "px Manrope, sans-serif";
            const w = c.measureText(text).width / 2;
            if (
              x < w ||
              x > 512 - w ||
              y < 12 ||
              y > 500 ||
              taken.some(
                ([a, b, h]) =>
                  Math.abs(y - b) < 38 && Math.abs(x - a) < w + h + 38,
              )
            )
              continue;
            taken.push([x, y, w]);
            c.textAlign = "center";
            c.lineWidth = 3;
            c.strokeStyle = "#ffffffda";
            c.strokeText(text, x, y);
            c.fillStyle = "#52615c";
            c.fillText(text, x, y);
          }
        const names = data.layers.transportation_name;
        if (names && z >= 9)
          for (let i = 0; i < names.length; i++) {
            const f = names.feature(i),
              label = String(f.properties.ref || "");
            if (!label || label.length > 6 || f.type !== 2) continue;
            const line = f.loadGeometry()[0];
            const mid = line[Math.floor(line.length / 2)];
            const x = (mid.x * 512 * factor) / names.extent - ox,
              y = (mid.y * 512 * factor) / names.extent - oy;
            if (
              x < 30 ||
              x > 482 ||
              y < 20 ||
              y > 492 ||
              taken.some(([a, b]) => Math.hypot(x - a, y - b) < 145)
            )
              continue;
            taken.push([x, y, 25]);
            c.textAlign = "center";
            c.font = "600 11px system-ui";
            const w = c.measureText(label).width + 10;
            c.beginPath();
            c.roundRect(x - w / 2, y - 9, w, 18, 4);
            c.fillStyle = "#f8f8f8";
            c.fill();
            c.strokeStyle = "#a9afa3";
            c.lineWidth = 1;
            c.stroke();
            c.fillStyle = "#666666";
            c.fillText(label, x, y + 4);
          }
        done(undefined, tile);
      })
      .catch((err) => done(err, tile));
    return tile;
  }
}
