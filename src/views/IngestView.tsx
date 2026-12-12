import { stale } from "../engine/spatial";
import { extractText } from "../ai/ocrExtractor";
import { useRef, useState } from "react";
import {
  Upload,
  Download,
  Table2,
  CheckCircle2,
  Plus,
  Trash2,
  RotateCcw,
} from "lucide-react";
import Papa from "papaparse";
import type { Settings, Batch } from "../types/aquifer";
import { rowSchema, validateBatch } from "../engine/validation";

const columns = [
  "source_id",
  "latitude",
  "longitude",
  "arsenic",
  "unit",
  "collection_date",
] as const;
type Row = Record<(typeof columns)[number], string>;
const sample = ["4", "18", "7.5", "52", "9"].map((arsenic, i) => ({
  source_id: "SAMPLE-0" + (i + 1),
  latitude: "23.78" + (102 + i * 17),
  longitude: "90.62" + (120 + i * 31),
  arsenic,
  unit: "µg/L",
  collection_date: "2026-10-0" + (i + 1),
}));
export default function Ingest({
  settings,
  onApprove,
}: {
  settings: Settings;
  onApprove: (batch: Batch) => Promise<void>;
}) {
  const [words, confidence] = useState<{ text: string; confidence: number }[]>(
    [],
  );
  const [ocr, show] = useState("");
  const [notes, note] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const [rows, set] = useState<Row[]>(sample);
  const [name, title] = useState("");
  const [msg, say] = useState("");
  const [busy, lock] = useState(false);
  const [page, go] = useState(0);
  const start = page * 10;
  const invalid = rows.filter((r) => !rowSchema.safeParse(r).success).length;
  function replace(next: Row[], label: string) {
    show("");
    confidence([]);
    note("");
    set(next);
    title(label);
    go(0);
    say("");
  }
  async function load(f?: File) {
    if (!f || busy) return;
    lock(true);
    try {
      if (f.type.startsWith("image/") || /\.pdf$/i.test(f.name)) {
        say("Reading the image on this device…");
        const scan = await extractText(f);
        const find = (re: RegExp) => scan.text.match(re)?.[1] || "";
        replace(
          [
            {
              source_id: find(
                /(?:well|source)[ _]*(?:id)?[:# ]+([a-z0-9_-]+)/i,
              ),
              latitude: find(/lat(?:itude)?[: ]+(-?[0-9.]+)/i),
              longitude: find(/lon(?:gitude)?[: ]+(-?[0-9.]+)/i),
              arsenic: find(/(?:arsenic|As)[: ]+(-?[0-9.]+)/i),
              unit: find(/([umµμ]g\/L)/),
              collection_date: find(/(\d{4}-\d{2}-\d{2})/),
            },
          ],
          f.name,
        );
        confidence(scan.words);
        show(scan.text || "No text detected. Fill in the row manually.");
        note(
          "OCR confidence " +
            scan.confidence +
            "% · Check every field against the image.",
        );
        return;
      }
      let content = await f.text();
      if (/\.(geojson|json)$/i.test(f.name)) {
        const geo = JSON.parse(content);
        if (
          geo.type !== "FeatureCollection" ||
          !Array.isArray(geo.features) ||
          !geo.features.length
        )
          throw Error("Use a GeoJSON FeatureCollection of well points.");
        content = Papa.unparse(
          geo.features.map(
            (item: {
              geometry: { type: string; coordinates: number[] };
              properties: Record<string, unknown>;
            }) => {
              if (
                item.geometry?.type !== "Point" ||
                !item.geometry.coordinates.slice(0, 2).every(Number.isFinite)
              )
                throw Error(
                  "Use Point geometry with numeric longitude and latitude.",
                );
              return {
                longitude: item.geometry.coordinates[0],
                latitude: item.geometry.coordinates[1],
                ...Object.fromEntries(
                  Object.entries(item.properties ?? {}).filter(
                    ([key]) =>
                      !/^(lat|latitude|lng|lon|longitude|gps_n|gps_e)$/i.test(
                        key,
                      ),
                  ),
                ),
              };
            },
          ),
        );
      }
      const result = Papa.parse<Record<string, string>>(content, {
        header: true,
        skipEmptyLines: "greedy",
        transform: (s) => s.trim(),
      });
      const keys = result.meta.fields || [];
      const match = (re: RegExp) =>
        keys.find((k) =>
          re.test(k.toLowerCase().replace(/[^a-z0-9µμ]/g, "")),
        ) || "";
      const mapping = {
        source_id: match(
          /^(sourceid|wellid|well|tubewell|tubewellid|id|station)$/,
        ),
        latitude: match(/^(lat|latitude|gpsn)$/),
        longitude: match(/^(lon|lng|longitude|gpse)$/),
        arsenic: match(/^(arsenic|as)([muµμ]gl|ppb)?$/),
        unit: match(/^(unit|units|originalunit)$/),
        collection_date: match(/^(collectiondate|date|testdate|sampledate)$/),
      };
      if (
        result.errors.length ||
        !result.data.length ||
        !mapping.source_id ||
        !mapping.arsenic
      )
        throw Error(
          "Check headers against the CSV template. Previous rows unchanged.",
        );
      if (
        new Set(Object.values(mapping).filter(Boolean)).size !==
        Object.values(mapping).filter(Boolean).length
      )
        throw Error("Ambiguous column mapping. Check your headers.");
      const inferred = /mg.?l/i.test(mapping.arsenic)
        ? "mg/L"
        : /([µμu]g.?l|ppb)/i.test(mapping.arsenic)
          ? "µg/L"
          : "";
      if (
        inferred &&
        mapping.unit &&
        result.data.some(
          (r) =>
            r[mapping.unit] &&
            r[mapping.unit].replace(/[μµ]/, "u") !== inferred.replace("µ", "u"),
        )
      )
        throw Error("The arsenic header and unit column disagree.");
      replace(
        result.data.map(
          (r) =>
            Object.fromEntries(
              columns.map((c) => [
                c,
                r[mapping[c]] || (c === "unit" ? inferred : ""),
              ]),
            ) as Row,
        ),
        f.name,
      );
      note(
        columns
          .map(
            (c) =>
              (mapping[c] || (c === "unit" && inferred) || "Missing") +
              " → " +
              c,
          )
          .join(" · "),
      );
    } catch (e) {
      say(String(e));
    } finally {
      lock(false);
    }
  }
  async function submit() {
    lock(true);
    try {
      const batch = validateBatch(rows);
      await onApprove(batch);
      replace(sample, "");
      say("Saved locally for verification. See Replay for the review queue.");
    } catch (e) {
      say(
        String(e).includes("Not implemented")
          ? "Saving is unavailable until the data engine is connected. Your edits are still here."
          : String(e),
      );
    } finally {
      lock(false);
    }
  }
  return (
    <div className="intake">
      <section
        className="hero"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          load(e.dataTransfer.files[0]);
        }}
      >
        <div className="copy">
          <h1>Import well data</h1>
          <p>
            Drop a CSV, GeoJSON, single-page PDF or lab photo here. Check each
            reading before saving.
          </p>
          <div className="actions">
            <button disabled={busy} onClick={() => file.current?.click()}>
              <Upload />
              Choose file
            </button>
            <input
              type="file"
              hidden
              accept=".csv,.geojson,.json,.pdf,text/csv,image/png,image/jpeg"
              ref={file}
              onChange={(e) => {
                load(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <button
              disabled={busy}
              className="plain"
              onClick={() =>
                replace(
                  [
                    {
                      source_id: "",
                      latitude: "",
                      longitude: "",
                      unit: "µg/L",
                      arsenic: "",
                      collection_date: "",
                    },
                  ],
                  "Manual entry",
                )
              }
            >
              Enter one reading
            </button>
            <a
              download="aquifer-template.csv"
              href={
                "data:text/csv;charset=utf-8," +
                encodeURIComponent(columns.join(",") + "\n")
              }
            >
              <Download />
              Download template
            </a>
          </div>
        </div>
      </section>
      {notes && <p className="notice">{notes}</p>}
      {ocr && <pre style={{ whiteSpace: "pre-wrap" }}>{ocr}</pre>}
      {msg && <p role="status">{msg}</p>}
      <section className="sheet">
        <div className="head">
          <Table2 />
          <h2>Review readings</h2>
          <span className="tag">{name || "Sample data"}</span>
          <button
            className="plain"
            disabled={busy}
            onClick={() => replace(sample, "")}
          >
            <RotateCcw />
            Reset sample
          </button>
        </div>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {[
                  "Well ID",
                  "Latitude",
                  "Longitude",
                  "Arsenic",
                  "Unit",
                  "Test date",
                  "Threshold",
                  "",
                ].map((c) => (
                  <th key={c}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.slice(start, start + 10).map((r, i) => {
                const parsed = rowSchema.safeParse(r);
                const above =
                  parsed.success &&
                  parsed.data.arsenic * (r.unit === "mg/L" ? 1000 : 1) >
                    settings.threshold;
                return (
                  <tr key={i}>
                    {columns.map((c) => (
                      <td key={c}>
                        <input
                          aria-label={c + " row " + (start + i + 1)}
                          disabled={busy}
                          aria-invalid={parsed.error?.issues.some(
                            (x) => x.path[0] === c,
                          )}
                          value={r[c]}
                          onChange={(e) => {
                            say("");
                            set(
                              rows.map((row, j) =>
                                j === start + i
                                  ? { ...row, [c]: e.target.value }
                                  : row,
                              ),
                            );
                          }}
                        />
                        {ocr && (
                          <small className="confidence">
                            {r[c]
                              ? words.find((w) => w.text === r[c])
                                  ?.confidence != null
                                ? "OCR " +
                                  words.find((w) => w.text === r[c])!
                                    .confidence +
                                  "% · Review"
                                : "Review"
                              : "Missing"}
                          </small>
                        )}
                        {c === "collection_date" && r[c] && stale(r[c]) && (
                          <small className="confidence">Retest needed</small>
                        )}
                      </td>
                    ))}
                    <td>
                      <span
                        className={
                          "tag " +
                          (!parsed.success ? "bad" : above ? "high" : "low")
                        }
                      >
                        {!parsed.success
                          ? "Check row"
                          : above
                            ? "Above"
                            : "At or below"}
                      </span>
                    </td>
                    <td>
                      <button
                        className="plain"
                        disabled={busy}
                        aria-label={"Remove " + r.source_id}
                        onClick={() => {
                          set(rows.filter((_, j) => j !== start + i));
                          if (rows.length === start + 1 && page) go(page - 1);
                        }}
                      >
                        <Trash2 />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="foot">
          <button
            className="plain"
            disabled={busy}
            onClick={() => {
              go(Math.floor(rows.length / 10));
              set([
                ...rows,
                {
                  source_id: "",
                  latitude: "",
                  longitude: "",
                  arsenic: "",
                  unit: "µg/L",
                  collection_date: "",
                },
              ]);
            }}
          >
            <Plus />
            Add row
          </button>
          {rows.length > 10 && (
            <>
              <button disabled={!page} onClick={() => go(page - 1)}>
                Previous
              </button>
              {page + 1}
              <button
                disabled={start + 10 >= rows.length}
                onClick={() => go(page + 1)}
              >
                Next
              </button>
            </>
          )}
          <span>
            {rows.length} readings · {invalid} invalid
          </span>
        </div>
      </section>
      <div className="bottom">
        <p>
          {!name
            ? "Sample rows are fictional and cannot be submitted."
            : "Check each cell before approval. Readings remain pending verification."}{" "}
          {invalid > 0 &&
            "Avoid reserved DEMO- IDs. Check coordinates, nonnegative values, units (µg/L or mg/L) and dates (YYYY-MM-DD)."}
        </p>
        <button
          disabled={!name || !!invalid || !rows.length || busy}
          onClick={submit}
        >
          <CheckCircle2 />
          Approve & lock
        </button>
      </div>
    </div>
  );
}
