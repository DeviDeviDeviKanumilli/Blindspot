import { useMemo, useRef, useState } from "react";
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
import type { Settings, Batch, WaterSource } from "../types/aquifer";
import {
  LOW_CONFIDENCE_THRESHOLD,
  extractText,
  parseOcrDraft,
} from "../ai/ocrExtractor";
import {
  freshnessDaysFrom,
  stale,
} from "../engine/spatial";
import {
  rowSchema,
  slugNamespace,
  unitFactorToUgL,
  validateBatch,
  type AllowedUnit,
} from "../engine/validation";
import { useWorkspace } from "../data/workspace";

const MAX_DATA_FILE_BYTES = 10 * 1024 * 1024;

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
  const workspace = useWorkspace();
  const [words, confidence] = useState<{ text: string; confidence: number }[]>(
    [],
  );
  const [ocr, show] = useState("");
  const [ocrWarnings, setOcrWarnings] = useState<string[]>([]);
  const [notes, note] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [rows, set] = useState<Row[]>(sample);
  const [name, title] = useState("");
  const [msg, say] = useState("");
  const [busy, lock] = useState(false);
  const [page, go] = useState(0);

  // Source identity & provenance metadata to prevent cross-survey ID collisions.
  const [namespace, setNamespace] = useState("local-field");
  const [country, setCountry] = useState("");
  const [sourceType, setSourceType] =
    useState<WaterSource["source_type"]>("drinking_well");
  const [precision, setPrecision] = useState("unknown");

  const start = page * 10;
  const freshnessDays = freshnessDaysFrom(settings);
  const invalid = rows.filter((r) => !rowSchema.safeParse(r).success).length;

  const existingIds = useMemo(
    () => new Set(workspace.sources.map((s) => s.source_id)),
    [workspace.sources],
  );
  const nsSlug = slugNamespace(namespace);
  const matchedExisting = useMemo(() => {
    if (!name) return [];
    return rows
      .map((r) => (nsSlug ? `${nsSlug}:${r.source_id.trim()}` : r.source_id.trim()))
      .filter((id) => id && existingIds.has(id));
  }, [rows, nsSlug, existingIds, name]);

  function replace(next: Row[], label: string) {
    show("");
    setOcrWarnings([]);
    confidence([]);
    note("");
    set(next);
    title(label);
    go(0);
    say("");
  }

  function cancelOcr() {
    abortRef.current?.abort();
    abortRef.current = null;
  }

  async function load(f?: File) {
    if (!f || busy) return;
    if (f.size === 0) {
      say("The selected file is empty. Previous rows unchanged.");
      return;
    }
    lock(true);
    try {
      if (f.type.startsWith("image/") || /\.pdf$/i.test(f.name)) {
        const controller = new AbortController();
        abortRef.current = controller;
        say("Reading document locally on this device…");
        const scan = await extractText(f, controller.signal);
        const draft = parseOcrDraft(scan.text);
        replace(
          [
            {
              source_id: draft.source_id,
              latitude: draft.latitude,
              longitude: draft.longitude,
              arsenic: draft.arsenic,
              unit: draft.unit,
              collection_date: draft.collection_date,
            },
          ],
          `OCR draft: ${f.name}`,
        );
        confidence(scan.words);
        setOcrWarnings(draft.warnings);
        show(scan.text || "No text detected. Fill in the row manually.");
        note(
          `OCR draft (overall ${scan.confidence}% confidence) · Verify every digit, decimal point, and unit against the original document before approving.`,
        );
        return;
      }

      if (f.size > MAX_DATA_FILE_BYTES) {
        throw new Error(
          "File exceeds the 10 MB browser upload limit. Split large surveys before importing.",
        );
      }

      let content = await f.text();
      if (!content.trim()) {
        throw new Error("The selected file contains no records.");
      }

      if (/\.(geojson|json)$/i.test(f.name)) {
        let geo: { type?: string; features?: unknown[] };
        try {
          geo = JSON.parse(content);
        } catch {
          throw new Error("Malformed JSON/GeoJSON file. Previous rows unchanged.");
        }
        if (
          geo.type !== "FeatureCollection" ||
          !Array.isArray(geo.features) ||
          !geo.features.length
        ) {
          throw new Error("Use a GeoJSON FeatureCollection of well points.");
        }
        content = Papa.unparse(
          geo.features.map(
            (item: unknown) => {
              const feat = item as {
                geometry?: { type?: string; coordinates?: number[] };
                properties?: Record<string, unknown>;
              };
              if (
                feat.geometry?.type !== "Point" ||
                !Array.isArray(feat.geometry.coordinates) ||
                feat.geometry.coordinates.length < 2 ||
                !feat.geometry.coordinates.slice(0, 2).every(Number.isFinite)
              ) {
                throw new Error(
                  "Use Point geometry with finite numeric longitude and latitude.",
                );
              }
              return {
                longitude: feat.geometry.coordinates[0],
                latitude: feat.geometry.coordinates[1],
                ...Object.fromEntries(
                  Object.entries(feat.properties ?? {}).filter(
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
      ) {
        throw new Error(
          "Check headers against the CSV template. Previous rows unchanged.",
        );
      }
      if (
        new Set(Object.values(mapping).filter(Boolean)).size !==
        Object.values(mapping).filter(Boolean).length
      ) {
        throw new Error("Ambiguous column mapping. Check your headers.");
      }
      const inferred = /mg.?l/i.test(mapping.arsenic)
        ? "mg/L"
        : /ppb/i.test(mapping.arsenic)
          ? "ppb"
          : /[µμu]g.?l/i.test(mapping.arsenic)
            ? "µg/L"
            : "";
      if (
        inferred &&
        mapping.unit &&
        result.data.some(
          (r) =>
            r[mapping.unit] &&
            r[mapping.unit].replace(/[μµ]/, "u").toLowerCase() !==
              inferred.replace("µ", "u").toLowerCase(),
        )
      ) {
        throw new Error("The arsenic header and unit column disagree.");
      }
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
      say(String(e instanceof Error ? e.message : e));
    } finally {
      abortRef.current = null;
      lock(false);
    }
  }

  async function submit() {
    lock(true);
    try {
      const batch = validateBatch(rows, {
        namespace: namespace.trim(),
        requireNamespace: true,
        country: country.trim() || "unknown",
        source_type: sourceType,
        location_precision: precision,
        provenance: ocr
          ? `OCR transcription reviewed by user (${name})`
          : `Local import (${name || "manual"})`,
      });
      await onApprove(batch);
      replace(sample, "");
      say(
        "Transcription saved locally as pending verification (not lab-authenticated). See Replay for the verification queue.",
      );
    } catch (e) {
      say(String(e instanceof Error ? e.message : e));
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
            Drop a CSV, GeoJSON, single-page PDF or English lab photo here.
            Approving commits a draft transcription for verification — it does
            not authenticate laboratory provenance.
          </p>
          <div className="actions">
            <button disabled={busy} onClick={() => file.current?.click()}>
              <Upload />
              Choose file
            </button>
            {busy && abortRef.current && (
              <button className="plain" onClick={cancelOcr}>
                Cancel OCR
              </button>
            )}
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
      {ocrWarnings.length > 0 && (
        <div className="notice" role="alert">
          <strong>OCR review flags:</strong> {ocrWarnings.join(" · ")}
        </div>
      )}
      {ocr && <pre style={{ whiteSpace: "pre-wrap" }}>{ocr}</pre>}
      {msg && <p role="status">{msg}</p>}
      <section className="sheet">
        <div className="head">
          <Table2 />
          <h2>Review readings</h2>
          <span className="tag">
            {name || "Fictional sample"}
          </span>
          <button
            className="plain"
            disabled={busy}
            onClick={() => replace(sample, "")}
          >
            <RotateCcw />
            Reset sample
          </button>
        </div>
        <div
          className="foot"
          style={{
            flexWrap: "wrap",
            gap: 12,
            borderBottom: "1px solid var(--line, #e2e8f0)",
          }}
        >
          <label>
            Dataset / org namespace (required){" "}
            <input
              aria-label="Dataset namespace"
              placeholder="e.g. team-a-2026 (required)"
              value={namespace}
              onChange={(e) => setNamespace(e.target.value)}
              disabled={busy}
              required
            />
          </label>
          <label>
            Country / region{" "}
            <input
              aria-label="Country or region"
              placeholder="e.g. Bangladesh"
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              disabled={busy}
            />
          </label>
          <label>
            Source type{" "}
            <select
              aria-label="Source type"
              value={sourceType}
              onChange={(e) =>
                setSourceType(e.target.value as WaterSource["source_type"])
              }
              disabled={busy}
            >
              <option value="drinking_well">Drinking well</option>
              <option value="monitoring_well">Monitoring station</option>
            </select>
          </label>
          <label>
            Location precision{" "}
            <select
              aria-label="Location precision"
              value={precision}
              onChange={(e) => setPrecision(e.target.value)}
              disabled={busy}
            >
              <option value="unknown">Unknown</option>
              <option value="gps_field">Field GPS (verified)</option>
              <option value="reported">Reported coordinates</option>
              <option value="approximate">Approximate / village centroid</option>
            </select>
          </label>
        </div>
        {matchedExisting.length > 0 && (
          <p className="notice" role="status">
            Source identity check: {matchedExisting.length} ID(s) match existing
            local source(s) ({matchedExisting.slice(0, 3).join(", ")}). New
            measurements will append to history if coordinates agree within 1 m;
            use a distinct namespace if these are unrelated wells.
          </p>
        )}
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
                  parsed.data.arsenic *
                    unitFactorToUgL(parsed.data.unit as AllowedUnit) >
                    settings.threshold;
                return (
                  <tr key={i}>
                    {columns.map((c) => {
                      const matchedWord = ocr
                        ? words.find((w) => w.text === r[c])
                        : undefined;
                      const lowConf =
                        matchedWord != null &&
                        matchedWord.confidence < LOW_CONFIDENCE_THRESHOLD;
                      return (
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
                                ? matchedWord != null
                                  ? `OCR ${matchedWord.confidence}%${lowConf ? " (low — check!)" : " · Review"}`
                                  : "Verify manually"
                                : "Missing"}
                            </small>
                          )}
                          {c === "collection_date" &&
                            r[c] &&
                            stale(r[c], Date.now(), freshnessDays) && (
                              <small className="confidence">
                                Outside {freshnessDays}d policy
                              </small>
                            )}
                        </td>
                      );
                    })}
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
            : "Approving commits your transcription as pending_review (does not authenticate lab provenance). Units: µg/L, mg/L, or ppb (dilute water 1:1 with µg/L)."}{" "}
          {invalid > 0 &&
            "Avoid reserved DEMO-/BD- IDs. Reject censored strings (<1, BDL), future dates, and invalid coordinates."}
        </p>
        <button
          disabled={!name || !nsSlug || !!invalid || !rows.length || busy}
          onClick={submit}
        >
          <CheckCircle2 />
          Approve transcription
        </button>
      </div>
    </div>
  );
}
