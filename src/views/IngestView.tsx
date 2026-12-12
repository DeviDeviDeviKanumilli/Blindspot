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
import Landscape from "../components/Landscape";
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
  source_id: "DEMO-0" + (i + 1),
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
  const file = useRef<HTMLInputElement>(null);
  const [rows, set] = useState<Row[]>(sample);
  const [name, title] = useState("");
  const [msg, say] = useState("");
  const [busy, lock] = useState(false);
  const [page, go] = useState(0);
  const start = page * 10;
  const invalid = rows.filter((r) => !rowSchema.safeParse(r).success).length;
  function replace(next: Row[], label: string) {
    set(next);
    title(label);
    go(0);
    say("");
  }
  async function load(f?: File) {
    if (!f || busy) return;
    lock(true);
    try {
      const result = Papa.parse<Row>(await f.text(), {
        header: true,
        skipEmptyLines: "greedy",
        transformHeader: (h) => h.trim().toLowerCase().replaceAll(" ", "_"),
        transform: (s) => s.trim(),
      });
      if (
        result.errors.length ||
        !result.data.length ||
        columns.some((c) => !result.meta.fields?.includes(c))
      )
        throw Error(
          "Check the CSV headers and rows against the template. The previous table is unchanged.",
        );
      replace(result.data, f.name);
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
      say("Batch submitted for review. Showing sample rows.");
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
        <Landscape />
        <div className="copy">
          <small>GROUNDWATER MONITORING</small>
          <h1>Import well data</h1>
          <p>Drop a CSV here or choose a file to review arsenic readings.</p>
          <div className="actions">
            <button disabled={busy} onClick={() => file.current?.click()}>
              <Upload />
              Choose CSV
            </button>
            <input
              type="file"
              hidden
              accept=".csv,text/csv"
              ref={file}
              onChange={(e) => {
                load(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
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
            "Check coordinates, nonnegative values, units (µg/L or mg/L) and dates (YYYY-MM-DD)."}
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
