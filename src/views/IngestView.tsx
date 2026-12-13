import { useEffect, useMemo, useRef, useState } from "react";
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
  ALLOWED_UNITS,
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
  const [confirm, review] = useState(false);
  const [preview, previewFile] = useState("");
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );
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
    review(false);
    previewFile("");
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
        previewFile(URL.createObjectURL(f));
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
      say("Readings saved locally for verification.");
    } catch (e) {
      say(String(e instanceof Error ? e.message : e));
    } finally {
      lock(false);
    }
  }

  return (
    <div
      className="intake intakeWorkspace"
      data-stage={confirm ? "confirm" : rows.length ? "review" : "start"}
    >
      <div className="intakeTitle">
        <h1>Import readings</h1>
        {!rows.length && <p>Add groundwater test results to this workspace.</p>}
      </div>
      {rows.length > 0 && (
        <ol className="steps">
          {["Add readings", "Check details", "Save for review"].map(
            (label, i) => (
              <li
                key={label}
                aria-current={
                  i === (confirm ? 2 : rows.length ? 1 : 0) ? "step" : undefined
                }
              >
                <span>{i + 1}</span> {label}
              </li>
            ),
          )}
        </ol>
      )}
      <section
        className="hero intakeDrop"
        hidden={!!rows.length}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          load(e.dataTransfer.files[0]);
        }}
      >
        <div className="copy">
          <div className="intakeDropRow">
            <div>
              <h2>Import a survey or lab report</h2>
              <p className="intakeFormats">
                Drop a file or choose CSV, GeoJSON, single-page PDF, or an
                English lab photo. Processed locally on this device.
              </p>
            </div>
            <div className="actions">
              <button disabled={busy} onClick={() => file.current?.click()}>
                <Upload size={15} aria-hidden />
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
            </div>
          </div>
          <div className="intakeAlternatives">
            <button
              disabled={busy}
              className="plain"
              onClick={() => replace([emptyIngestRow()], "Manual entry")}
            >
              Enter a reading
            </button>
            <a
              download="aquifer-template.csv"
              href={
                "data:text/csv;charset=utf-8," +
                encodeURIComponent(INGEST_COLUMNS.join(",") + "\n")
              }
            >
              <Download size={14} aria-hidden />
              CSV template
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
      {ocr && !confirm && (
        <div className="ocrReview">
          {/pdf$/i.test(name) ? (
            <iframe title="Original document" src={preview} />
          ) : (
            <img src={preview} alt="Original lab document" />
          )}
          <pre>{ocr}</pre>
        </div>
      )}
      {msg && <p role="status">{msg}</p>}
      {msg.includes("saved locally") && (
        <a href="#replay/queue">Review verification checks →</a>
      )}
      {rows.length > 0 && !confirm && (
        <>
          <section className="sheet">
            <div className="head">
              <Table2 />
              <h2>Review readings</h2>
              <span className="tag">{name || "Untitled import"}</span>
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
                Dataset ID{" "}
                <input
                  aria-label="Dataset namespace"
                  placeholder="e.g. team-a-2026"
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
                Source identity check: {matchedExisting.length} ID(s) match
                existing local source(s) (
                {matchedExisting.slice(0, 3).join(", ")}). New measurements will
                append to history if coordinates agree within 1 m; use a
                distinct namespace if these are unrelated wells, or a distinct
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
                      <td
                        colSpan={9}
                        style={{ textAlign: "center", padding: 20 }}
                      >
                        No operational readings loaded yet. Choose a
                        CSV/GeoJSON/OCR file or click{" "}
                        <strong>Enter a reading</strong> to add a row.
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
                              {c === "unit" ? (
                                <select
                                  aria-label={"Unit row " + (start + i + 1)}
                                  value={r.unit}
                                  disabled={busy}
                                  onChange={(e) =>
                                    set(
                                      rows.map((row, j) =>
                                        j === start + i
                                          ? { ...row, unit: e.target.value }
                                          : row,
                                      ),
                                    )
                                  }
                                >
                                  {!ALLOWED_UNITS.some((u) => u === r.unit) && (
                                    <option value={r.unit}>
                                      {r.unit || "Choose unit"}
                                    </option>
                                  )}
                                  {ALLOWED_UNITS.map((u) => (
                                    <option key={u}>{u}</option>
                                  ))}
                                </select>
                              ) : (
                                <input
                                  type={
                                    c === "collection_date" ? "date" : "text"
                                  }
                                  inputMode={
                                    [
                                      "latitude",
                                      "longitude",
                                      "arsenic",
                                    ].includes(c)
                                      ? "decimal"
                                      : undefined
                                  }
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
                              )}
                              {parsed.error?.issues
                                .filter((x) => x.path[0] === c)
                                .slice(0, 1)
                                .map((x) => (
                                  <small key={x.message} className="cellError">
                                    {x.message}
                                  </small>
                                ))}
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
                              "Remove " +
                              (r.source_id || `row ${start + i + 1}`)
                            }
                            onClick={() => {
                              set(rows.filter((_, j) => j !== start + i));
                              if (rows.length === start + 1 && page)
                                go(page - 1);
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
              {invalid > 0
                ? "Check the highlighted fields before continuing."
                : "Readings are saved locally as pending verification."}
            </p>
            <button
              disabled={!nsSlug || !!invalid || !rows.length || busy}
              onClick={() => {
                review(true);
                window.scrollTo(0, 0);
              }}
            >
              <CheckCircle2 />
              Review summary
            </button>
          </div>
        </>
      )}
      {confirm && (
        <section className="finding">
          <h2>
            {rows.length} readings · {name}
          </h2>
          <p>
            {namespace} · {country || "Country unknown"} ·{" "}
            {matchedExisting.length} matching source IDs
          </p>
          <p>
            These readings will be saved on this device as pending verification.
            Existing household plans may be reassessed.
          </p>
          <div className="flow">
            <button disabled={busy} onClick={() => review(false)}>
              Back to editing
            </button>
            <button
              className="rv-btn primary"
              disabled={busy || !!invalid || !nsSlug}
              onClick={submit}
            >
              Save for review
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
