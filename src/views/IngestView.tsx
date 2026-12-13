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
import type { Settings, Batch, WaterSource } from "../types/aquifer";
import {
  LOW_CONFIDENCE_THRESHOLD,
  extractText,
  parseOcrDraft,
} from "../ai/ocrExtractor";
import { freshnessDaysFrom, stale } from "../engine/spatial";
import {
  rowSchema,
  slugNamespace,
  unitFactorToUgL,
  validateBatch,
  type AllowedUnit,
} from "../engine/validation";
import {
  INGEST_COLUMNS,
  emptyIngestRow,
  parseIngestFileContent,
  type IngestRow,
} from "../engine/ingestParser";
import { useWorkspace } from "../data/workspace";

const MAX_DATA_FILE_BYTES = 10 * 1024 * 1024;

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
  // Start empty: never seed fictional SAMPLE records into the operational import form.
  const [rows, set] = useState<IngestRow[]>([]);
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
    if (!rows.length) return [];
    return rows
      .map((r) =>
        nsSlug ? `${nsSlug}:${r.source_id.trim()}` : r.source_id.trim(),
      )
      .filter((id) => id && existingIds.has(id));
  }, [rows, nsSlug, existingIds]);

  function replace(next: IngestRow[], label: string) {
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
              sample_event_id: "",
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

      const content = await f.text();
      const parsed = parseIngestFileContent(f.name, content);
      replace(parsed.rows, f.name);
      note(parsed.mappingSummary);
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
      replace([], "");
      say(
        "Transcription saved locally as pending verification (not lab-authenticated). See Review for the verification queue.",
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
          <h1>
            Import well data
          </h1>
          <p>
            Drop a CSV, GeoJSON, single-page PDF or English lab photo here.
            Approving commits a draft transcription for verification — it does
            not authenticate laboratory provenance. Fictional demonstration
            scenarios are isolated in <a href="#replay">Review</a>.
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
              onClick={() => replace([emptyIngestRow()], "Manual entry")}
            >
              Enter one reading
            </button>
            <a
              download="aquifer-template.csv"
              href={
                "data:text/csv;charset=utf-8," +
                encodeURIComponent(INGEST_COLUMNS.join(",") + "\n")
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
          <span className="tag">{name || "Empty operational intake"}</span>
          {rows.length > 0 && (
            <button
              className="plain"
              disabled={busy}
              onClick={() => replace([], "")}
            >
              <RotateCcw />
              Clear rows
            </button>
          )}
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
              placeholder="e.g. team-a-2026 (avoids ID collisions)"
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
              <option value="approximate">
                Approximate / village centroid
              </option>
            </select>
          </label>
        </div>
        {matchedExisting.length > 0 && (
          <p className="notice" role="status">
            Source identity check: {matchedExisting.length} ID(s) match existing
            local source(s) ({matchedExisting.slice(0, 3).join(", ")}). New
            measurements will append to history if coordinates agree within 1 m;
            use a distinct namespace if these are unrelated wells, or a distinct
            Sample event ID for same-day replicates.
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
                  "Sample event (opt.)",
                  "Threshold",
                  "",
                ].map((c) => (
                  <th key={c}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={9} style={{ textAlign: "center", padding: 20 }}>
                    No operational readings loaded yet. Choose a CSV/GeoJSON/OCR
                    file or click <strong>Enter one reading</strong> to add a
                    row.
                  </td>
                </tr>
              )}
              {rows.slice(start, start + 10).map((r, i) => {
                const parsed = rowSchema.safeParse(r);
                const above =
                  parsed.success &&
                  parsed.data.arsenic *
                    unitFactorToUgL(parsed.data.unit as AllowedUnit) >
                    settings.threshold;
                return (
                  <tr key={start + i}>
                    {INGEST_COLUMNS.map((c) => {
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
                            placeholder={
                              c === "sample_event_id"
                                ? "e.g. BOTTLE-1"
                                : undefined
                            }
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
                          {ocr && c !== "sample_event_id" && (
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
                        aria-label={
                          "Remove " + (r.source_id || `row ${start + i + 1}`)
                        }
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
              if (!name) title("Manual entry");
              go(Math.floor(rows.length / 10));
              set([...rows, emptyIngestRow()]);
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
          {!rows.length
            ? "Load a CSV, GeoJSON, OCR document, or add manual rows to begin operational intake."
            : "Approving commits your transcription as pending_review (does not authenticate lab provenance). Units: µg/L, mg/L, or ppb (dilute water 1:1 with µg/L). Optional Sample event ID distinguishes same-day replicates from duplicate imports."}{" "}
          {invalid > 0 &&
            "Avoid reserved DEMO-/BD-/PK-R/MND-/BGS-/CA-/USGS-/EAWAG- IDs. Reject censored strings (<1, BDL), future dates, and invalid coordinates."}
        </p>
        <button
          disabled={!nsSlug || !!invalid || !rows.length || busy}
          onClick={submit}
        >
          <CheckCircle2 />
          Approve transcription
        </button>
      </div>
    </div>
  );
}
