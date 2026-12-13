import { recall } from "../data/session";
import { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Settings } from "../types/aquifer";
import { useWorkspace } from "../data/workspace";
import { loadMapDataset, type LoadedDataset } from "../data/registry";
import { freshnessDaysFrom } from "../engine/spatial";
import { draftLanguage } from "../ai/languageDrafter";
import packs from "../data/lang_packs/cards.json";
import { formatSafeCsv } from "../components/export";
import {
  buildDemoCards,
  buildLocalCards,
  buildPlanCards,
  buildRegistryCards,
  EMPTY_FILTERS,
  filterCards,
  rowsForExport,
  type CardDatasetId,
  type CardFilters,
  type FieldCard,
} from "../cards/model.ts";
import { getStructuralLabels, type CardLang } from "../cards/labels.ts";
import { CARD_DATASETS, parseCardDataset } from "../cards/catalog.ts";
import { MAX_PDF_CARDS } from "../cards/model.ts";
import {
  addToCards,
  clearCards,
  getCardSelection,
  selectDataset,
  toggleCardId,
  useCardSelection,
} from "../cards/selection.ts";
import "../cards/cards.css";

const PAGE = 40;

function pageUrl() {
  return `${location.origin}${location.pathname}`;
}

function Qr({ url }: { url: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(url, {
      margin: 4,
      width: 144,
      errorCorrectionLevel: "M",
      color: { dark: "#161615", light: "#ffffff" },
    }).then((next) => {
      if (live) setSrc(next);
    });
    return () => {
      live = false;
    };
  }, [url]);
  if (!src) return null;
  return <img src={src} width={72} height={72} alt="" />;
}

function CardFace({
  card,
  threshold,
  labels,
  draft,
  lang,
}: {
  card: FieldCard;
  threshold: number;
  labels: {
    title: string;
    well: string;
    level: string;
    date: string;
    warning: string;
  };
  draft: boolean;
  lang: CardLang;
}) {
  const L = getStructuralLabels(lang);
  return (
    <article className="cardFace" lang={lang}>
      {draft && <p className="draft">{L.draftNotice}</p>}
      <div className="faceTitle">
        <div className="faceHeading">
          <p className="kicker">
            {card.evidenceLabel} · {card.datasetName}
          </p>
          <h2>
            {labels.title} · {card.id}
          </h2>
          {(card.place || card.detail) && (
            <p className="place">
              {[card.place, card.detail].filter(Boolean).join(" · ")}
            </p>
          )}
        </div>
        <span className="cardBadge" data-kind={card.classification}>
          {L.classification[card.classification]} ({threshold} µg/L)
        </span>
      </div>
      <dl className="cardFacts">
        <dt>{labels.level}</dt>
        <dd className="readingVal">{card.reading}</dd>
        <dt>{labels.well}</dt>
        <dd>{card.externalId}</dd>
        <dt>{labels.date}</dt>
        <dd>{card.date ?? L.unavailable}</dd>
        <dt>{L.coordinates}</dt>
        <dd>
          {card.latitude != null && card.longitude != null
            ? `${card.latitude.toFixed(5)}, ${card.longitude.toFixed(5)}`
            : L.unavailable}
          {card.coordinateNote ? ` · ${card.coordinateNote}` : ""}
        </dd>
        <dt>{L.verification}</dt>
        <dd>
          <b>{card.verification}</b>
        </dd>
      </dl>
      <div className="cardGuidance">
        <p className="warn">{draft ? labels.warning : card.warning}</p>
        <p className="retest">{card.retest}</p>
      </div>
      <div className="cardBottom" data-qr={Boolean(card.url)}>
        <div className="cardLines" aria-hidden>
          <b>{L.observations}</b>
          <div className="cardEntryRow">
            <span>
              {L.retestDate}: <i />
            </span>
            <span>
              {L.retestReading}: <i />
            </span>
            <span>
              {L.inspector}: <i />
            </span>
          </div>
          <span className="noteRule" />
          <span className="noteRule" />
          <span className="noteRule" />
        </div>
        {card.url && (
          <div className="cardQr">
            <Qr url={card.url} />
            <strong>{L.openRecord}</strong>
            <span>{card.url.replace(/^https?:\/\/[^/]+/, "")}</span>
          </div>
        )}
      </div>
      <p className="cardCite">
        {card.provenance}
        {card.license ? ` · ${card.license}` : ""}
      </p>
    </article>
  );
}

export default function Cards({ settings }: { settings: Settings }) {
  const local = useWorkspace();
  const selection = useCardSelection();
  const dataset = selection.dataset;
  const [batchDataset, context] = recall("aqBatch")?.split("|") ?? [];
  const [filters, setFilters] = useState<CardFilters>(EMPTY_FILTERS);
  const [loaded, setLoaded] = useState<LoadedDataset | null>(null);
  const [loading, setLoading] = useState(
    dataset !== "demo" && dataset !== "local" && dataset !== "plans",
  );
  const [error, setError] = useState("");
  const [page, setPage] = useState(0);
  const [focusId, setFocusId] = useState("");
  const [pane, setPane] = useState<"records" | "preview">("preview");
  const [paper, setPaper] = useState<"A4" | "Letter" | "A5">("A4");
  const [lang, setLang] = useState("English");
  const [target, setTarget] = useState("es");
  const [draft, setDraft] = useState<Record<string, string>>();
  const [locale, setLocale] = useState("");
  const [reviewer, setReviewer] = useState("");
  const [message, setMessage] = useState("");
  const [part, setPart] = useState(0);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");

  useEffect(() => {
    const apply = () => {
      const id = location.hash.startsWith("#cards/")
        ? parseCardDataset(location.hash.slice("#cards/".length))
        : null;
      if (id) selectDataset(id);
    };
    apply();
    window.addEventListener("hashchange", apply);
    return () => window.removeEventListener("hashchange", apply);
  }, []);

  useEffect(() => {
    if (dataset === "demo" || dataset === "local" || dataset === "plans") {
      setLoaded(null);
      setLoading(false);
      setError("");
      return;
    }
    let live = true;
    setLoading(true);
    setError("");
    loadMapDataset(dataset)
      .then((next) => {
        if (!live) return;
        setLoaded(next);
        setLoading(false);
      })
      .catch((err) => {
        if (!live) return;
        setError(err instanceof Error ? err.message : String(err));
        setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [dataset]);

  const cards = useMemo(() => {
    const url = pageUrl();
    if (dataset === "demo") return buildDemoCards(settings);
    if (dataset === "local")
      return buildLocalCards(local.sources, local.measurements, settings, url);
    if (dataset === "plans")
      return buildPlanCards(
        local.plans,
        local.sources,
        local.measurements,
        settings,
        url,
      );
    if (!loaded || loaded.descriptor.id !== dataset) return [];
    return buildRegistryCards(loaded, settings, url);
  }, [
    dataset,
    loaded,
    local.sources,
    local.measurements,
    local.plans,
    settings,
  ]);

  const areas = useMemo(() => {
    const unique = new Set(cards.map((card) => card.area).filter(Boolean));
    return unique.size > 1 && unique.size <= 1000
      ? [...unique].sort((a, b) => a.localeCompare(b))
      : [];
  }, [cards]);
  const selectedIds = selection.selected[dataset] ?? [];
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedCards = useMemo(() => {
    if (!selectedIds.length) return [];
    const lookup = new Map(cards.map((c) => [c.key, c]));
    return selectedIds.flatMap((key) => lookup.get(key) ?? []);
  }, [cards, selectedIds]);
  const [listMode, list] = useState<"selected" | "all">(() =>
    selection.selected[dataset]?.length ? "selected" : "all",
  );
  const [format, chooseFormat] = useState("pdf");
  const selectedOnly = listMode === "selected";
  const filtered = useMemo(
    () => filterCards(selectedOnly ? selectedCards : cards, filters),
    [selectedOnly, selectedCards, cards, filters],
  );
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE));
  const current = Math.min(page, pageCount - 1);
  const visible = filtered.slice(current * PAGE, current * PAGE + PAGE);
  const focus =
    filtered.find((card) => card.key === focusId) ??
    (filters === EMPTY_FILTERS ? selectedCards[0] : undefined) ??
    visible[0] ??
    selectedCards[0] ??
    null;
  const labels =
    lang === "Draft" && draft
      ? (draft as (typeof packs)["English"])
      : packs[lang as keyof typeof packs];
  const draftLang = lang !== "English";
  const cardLang: CardLang =
    lang === "বাংলা" ? "bn" : lang === "हिन्दी" ? "hi" : "en";
  const partCount = Math.ceil(selectedCards.length / MAX_PDF_CARDS);
  const batchIndex = Math.max(0, Math.min(partCount - 1, part));
  const start = batchIndex * MAX_PDF_CARDS;
  const printCards = selectedCards.slice(start, start + MAX_PDF_CARDS);
  useEffect(() => {
    setPart(0);
    setProgress("");
  }, [dataset, selection, lang, paper]);
  useEffect(() => {
    list(getCardSelection().selected[dataset]?.length ? "selected" : "all");
    setFilters(EMPTY_FILTERS);
    setPage(0);
    setFocusId("");
  }, [dataset]);
  useEffect(() => {
    document.querySelector(".cardList")?.scrollTo(0, 0);
  }, [page, filters]);

  function patch(next: Partial<CardFilters>) {
    setFilters((prev) => ({ ...prev, ...next }));
    setPage(0);
  }

  function chooseDataset(next: CardDatasetId) {
    list(selection.selected[next]?.length ? "selected" : "all");
    selectDataset(next);
    setFilters(EMPTY_FILTERS);
    setPage(0);
    setFocusId("");
    const hash = `#cards/${next}`;
    if (location.hash !== hash) history.replaceState(null, "", hash);
  }

  async function savePdf(rows: FieldCard[], name: string) {
    if (!rows.length || busy) return;
    setBusy(true);
    setProgress(`Preparing 0 of ${Math.min(rows.length, MAX_PDF_CARDS)}`);
    try {
      const { downloadCardPdf } = await import("../cards/pdf.ts");
      await downloadCardPdf({
        labels,
        draft: draftLang,
        lang: cardLang,
        cards: rows,
        paper,
        threshold: settings.threshold,
        filename: name,
        onProgress: (done, total) =>
          setProgress(`Writing card ${done} of ${total}`),
      });
      setProgress(
        "Prepared " +
          rows.length +
          " card" +
          (rows.length === 1 ? "" : "s") +
          ".",
      );
    } catch (err) {
      setProgress(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function exportCsv() {
    if (busy) return;
    setBusy(true);
    try {
      const chunks: string[] = [];
      for (let i = 0; i < selectedCards.length; i += 500) {
        const slice = selectedCards.slice(i, i + 500);
        const block = formatSafeCsv(
          rowsForExport(slice, settings.threshold, freshnessDaysFrom(settings)),
        );
        chunks.push(i === 0 ? block : block.slice(block.indexOf("\r\n")));
        setProgress(
          `Preparing CSV · ${i + slice.length} of ${selectedCards.length}`,
        );
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      const file = document.createElement("a");
      file.href = URL.createObjectURL(
        new Blob(chunks, { type: "text/csv;charset=utf-8" }),
      );
      file.download = `field-cards-${dataset}.csv`;
      file.click();
      setTimeout(() => URL.revokeObjectURL(file.href), 10000);
      setProgress(`Prepared ${selectedCards.length} CSV records.`);
    } catch (err) {
      setProgress(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="cardStudio">
      <style>{`@page{size:${paper.toLowerCase()};margin:8mm}`}</style>
      <div className="cardChrome">
        <div className="cardHead">
          <div>
            <h1>Field cards</h1>
            <p>
              {dataset === "demo"
                ? "Demonstration samples are fictional and stay out of real exports."
                : "Prepare, preview and export cards for field visits."}
            </p>
          </div>
        </div>
        <div
          className="cardPaneSwitch"
          role="group"
          aria-label="Field card panes"
        >
          <button
            type="button"
            aria-pressed={pane === "records"}
            onClick={() => setPane("records")}
          >
            Records
          </button>
          <button
            type="button"
            aria-pressed={pane === "preview"}
            onClick={() => setPane("preview")}
          >
            Preview{" "}
            {selectedCards.length > 0 &&
              " · " + selectedCards.length.toLocaleString()}
          </button>
        </div>
        <div className="cardSplit" data-pane={pane}>
          <section className="cardTools" aria-label="Record selection">
            <div className="cardFilters">
              <label className="wide">
                Dataset
                <select
                  value={dataset}
                  onChange={(e) =>
                    chooseDataset(e.target.value as CardDatasetId)
                  }
                >
                  <optgroup label="Surveys">
                    {CARD_DATASETS.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.shortName}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="This browser">
                    <option value="local">Local imports</option>
                    <option value="plans">Saved inspection plans</option>
                  </optgroup>
                  <optgroup label="Demonstration">
                    <option value="demo">Fictional samples</option>
                  </optgroup>
                </select>
              </label>
              <label className="wide">
                Well ID or location
                <input
                  value={filters.query}
                  onChange={(e) => patch({ query: e.target.value })}
                  placeholder="BD-8127 or a village"
                />
              </label>
            </div>
            <details className="filterDrawer">
              <summary>Filters · {settings.threshold} µg/L threshold</summary>
              <div className="cardFilters">
                {dataset === "plans" && (
                  <label>
                    Plan status
                    <select
                      value={filters.plan || ""}
                      onChange={(e) => patch({ plan: e.target.value })}
                    >
                      <option value="">All plans</option>
                      {["active", "pending", "suspended", "recalculated"].map(
                        (x) => (
                          <option key={x}>{x}</option>
                        ),
                      )}
                    </select>
                  </label>
                )}
                {areas.length > 0 && (
                  <label className="wide">
                    Area
                    <select
                      value={filters.area}
                      onChange={(e) => patch({ area: e.target.value })}
                    >
                      <option value="">All areas</option>
                      {areas.map((area) => (
                        <option key={area}>{area}</option>
                      ))}
                    </select>
                  </label>
                )}
                <label>
                  Classification
                  <select
                    value={filters.classification}
                    onChange={(e) =>
                      patch({
                        classification: e.target
                          .value as CardFilters["classification"],
                      })
                    }
                  >
                    <option value="any">Any</option>
                    <option value="exceeds">Above threshold</option>
                    <option value="at_or_below">At or below</option>
                    <option value="indeterminate">Indeterminate</option>
                  </select>
                </label>
                <label>
                  Verification
                  <select
                    value={filters.verification}
                    onChange={(e) =>
                      patch({
                        verification: e.target
                          .value as CardFilters["verification"],
                      })
                    }
                  >
                    <option value="any">Any</option>
                    <option value="historical">Historical</option>
                    <option value="pending">Pending</option>
                    <option value="verified">Verified</option>
                  </select>
                </label>
                <label>
                  Date
                  <select
                    value={filters.dated}
                    onChange={(e) =>
                      patch({ dated: e.target.value as CardFilters["dated"] })
                    }
                  >
                    <option value="any">Any</option>
                    <option value="dated">Dated</option>
                    <option value="undated">Undated</option>
                  </select>
                </label>
                <label>
                  Arsenic µg/L
                  <span style={{ display: "flex", gap: 6 }}>
                    <input
                      aria-label="Minimum arsenic"
                      type="number"
                      min="0"
                      step="any"
                      inputMode="decimal"
                      placeholder="Min"
                      value={filters.min ?? ""}
                      onChange={(e) =>
                        patch({
                          min:
                            e.target.value === ""
                              ? null
                              : Number(e.target.value),
                        })
                      }
                    />
                    <input
                      aria-label="Maximum arsenic"
                      type="number"
                      min="0"
                      step="any"
                      inputMode="decimal"
                      placeholder="Max"
                      value={filters.max ?? ""}
                      onChange={(e) =>
                        patch({
                          max:
                            e.target.value === ""
                              ? null
                              : Number(e.target.value),
                        })
                      }
                    />
                  </span>
                </label>
                <label>
                  From
                  <input
                    type="date"
                    value={filters.from || ""}
                    onChange={(e) => patch({ from: e.target.value })}
                  />
                </label>
                <label>
                  Through
                  <input
                    type="date"
                    value={filters.through || ""}
                    onChange={(e) => patch({ through: e.target.value })}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setFilters(EMPTY_FILTERS);
                    setPage(0);
                  }}
                >
                  Reset filters
                </button>
              </div>{" "}
              <p className="cardNote">
                Eawag pixels are excluded. Threshold is {settings.threshold}{" "}
                µg/L from workspace settings. A result at or below that line is
                not a drinking-water approval.
              </p>
            </details>
            {batchDataset === dataset && context && (
              <p className="evidenceNote">Inspection plan · {context}</p>
            )}
            <div className="stage">
              {(["selected", "all"] as const).map((m) => (
                <button
                  key={m}
                  aria-pressed={(m === "selected") === selectedOnly}
                  onClick={() => {
                    list(m);
                    setPage(0);
                    setFocusId("");
                    setFilters(EMPTY_FILTERS);
                  }}
                >
                  {m === "selected"
                    ? `Selected (${selectedCards.length.toLocaleString()})`
                    : `All (${cards.length.toLocaleString()})`}
                </button>
              ))}
            </div>
            <div className="cardBar">
              <strong>
                {selectedCards.length.toLocaleString()} selected
                {filtered.length !== cards.length
                  ? ` · ${filtered.length.toLocaleString()} match`
                  : ` · ${cards.length.toLocaleString()} records`}
              </strong>
              <button
                type="button"
                disabled={!filtered.length}
                onClick={() =>
                  addToCards(
                    dataset,
                    filtered.map((card) => card.key),
                  )
                }
              >
                Select all filtered
              </button>
              <button
                type="button"
                disabled={!selectedIds.length}
                onClick={() => {
                  clearCards(dataset);
                  list("all");
                }}
              >
                Clear
              </button>
            </div>
            {loading && <p className="cardNote">Loading records…</p>}
            {error && <p role="alert">{error}</p>}
            {!loading && !filtered.length && (
              <p className="cardNote">No records match these filters.</p>
            )}
            <ul className="cardList">
              {visible.map((card) => (
                <li key={card.key}>
                  <label>
                    <input
                      type="checkbox"
                      checked={selectedSet.has(card.key)}
                      aria-label={`Select ${card.id}`}
                      onChange={() => {
                        setFocusId(card.key);
                        toggleCardId(dataset, card.key);
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    aria-pressed={focus?.key === card.key}
                    onClick={() => {
                      setFocusId(card.key);
                      setPane("preview");
                    }}
                  >
                    <span>{card.id}</span>
                    <small>
                      {card.planStatus || card.place || card.evidenceLabel}
                    </small>
                    <b>{card.reading}</b>
                  </button>
                </li>
              ))}
            </ul>
            {filtered.length > PAGE && (
              <div className="cardPages">
                <button
                  type="button"
                  disabled={current === 0}
                  onClick={() => setPage(current - 1)}
                >
                  <ChevronLeft size={16} /> Previous
                </button>
                <span>
                  {current * PAGE + 1}–
                  {Math.min(filtered.length, (current + 1) * PAGE)} of{" "}
                  {filtered.length.toLocaleString()}
                </span>
                <button
                  type="button"
                  disabled={current >= pageCount - 1}
                  onClick={() => setPage(current + 1)}
                >
                  Next <ChevronRight size={16} />
                </button>
              </div>
            )}
          </section>
          <section className="cardPreview" aria-label="Document preview">
            <div className="cardPreviewHead">
              <label>
                Language
                <select
                  aria-label="Language"
                  value={lang}
                  onChange={(e) => setLang(e.target.value)}
                >
                  {Object.keys(packs).map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                  {draft && <option>Draft</option>}
                </select>
              </label>
              <label>
                Paper
                <select
                  aria-label="Paper"
                  value={paper}
                  onChange={(e) =>
                    setPaper(e.target.value as "A4" | "Letter" | "A5")
                  }
                >
                  <option value="A4">A4 · two per sheet</option>
                  <option value="A5">A5 · one per sheet</option>
                  <option value="Letter">US Letter · two per sheet</option>
                </select>
              </label>
              <div className="cardActions">
                <select
                  aria-label="Export format"
                  value={format}
                  onChange={(e) => chooseFormat(e.target.value)}
                >
                  <option value="pdf">PDF batch</option>
                  <option value="one">PDF preview card</option>
                  <option value="print">Print batch</option>
                  <option value="csv">CSV selection</option>
                </select>
                <button
                  className="solid"
                  disabled={
                    busy || (format === "one" ? !focus : !printCards.length)
                  }
                  onClick={() =>
                    format === "csv"
                      ? exportCsv()
                      : format === "print"
                        ? window.print()
                        : format === "one" && focus
                          ? savePdf(
                              [focus],
                              "field-card-" +
                                focus.id +
                                (cardLang === "en" ? "" : "-" + cardLang) +
                                ".pdf",
                            )
                          : savePdf(
                              printCards,
                              "field-cards-" +
                                dataset +
                                (cardLang === "en" ? "" : "-" + cardLang) +
                                "-" +
                                (batchIndex + 1) +
                                ".pdf",
                            )
                  }
                >
                  Export
                </button>
              </div>
            </div>
            <div className="cardStage">
              {focus ? (
                <CardFace
                  card={focus}
                  threshold={settings.threshold}
                  labels={labels}
                  draft={draftLang}
                  lang={cardLang}
                />
              ) : (
                <p className="cardNote">Select a record to preview its card.</p>
              )}
            </div>
            <div className="cardFooterBar">
              {partCount > 1 && (
                <label className="batchPicker">
                  Print / PDF batch
                  <select
                    value={batchIndex}
                    onChange={(e) => setPart(+e.target.value)}
                  >
                    {Array.from({ length: partCount }, (_, i) => (
                      <option key={i} value={i}>
                        {i * MAX_PDF_CARDS + 1}–
                        {Math.min(
                          (i + 1) * MAX_PDF_CARDS,
                          selectedCards.length,
                        )}{" "}
                        of {selectedCards.length}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="cardFoot">
                <p>
                  {selectedCards.length} selected ·{" "}
                  {Math.ceil(selectedCards.length / (paper === "A5" ? 1 : 2))}{" "}
                  pages ({paper})
                  {draftLang && " · Unreviewed draft translation"}
                  {progress && ` · ${progress}`}
                </p>
                <a href="#ingest">
                  Import retest readings <span aria-hidden>↗</span>
                </a>
              </div>
              {progress && (
                <span className="srOnly" role="status">
                  {progress}
                </span>
              )}
              <details>
                <summary>Draft another language</summary>
                <p className="cardNote">
                  English, Bengali, and Hindi packs work offline. A browser
                  translation model is optional and stays marked unreviewed.
                </p>
                <label>
                  Language code
                  <input
                    value={target}
                    onChange={(e) => setTarget(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      setDraft(await draftLanguage(target, packs.English));
                      setLocale(target);
                      setReviewer("");
                      setLang("Draft");
                      setMessage(
                        "Draft generated. Native-speaker review is required.",
                      );
                    } catch (err) {
                      setMessage(
                        err instanceof Error ? err.message : String(err),
                      );
                    }
                  }}
                >
                  Translate on device
                </button>
                {draft &&
                  Object.entries(draft).map(([key, value]) => (
                    <label key={key}>
                      {key}
                      <textarea
                        value={value}
                        onChange={(e) => {
                          setReviewer("");
                          setDraft({ ...draft, [key]: e.target.value });
                        }}
                      />
                    </label>
                  ))}
                {draft && (
                  <label>
                    Reviewer name
                    <input
                      value={reviewer}
                      onChange={(e) => setReviewer(e.target.value)}
                    />
                  </label>
                )}
                {message && <p role="status">{message}</p>}
                {draft &&
                  reviewer.trim() &&
                  Object.values(draft).every((value) => value.trim()) && (
                    <button
                      type="button"
                      onClick={() => {
                        const a = document.createElement("a");
                        a.download = "aquifer-language-draft.json";
                        a.href = URL.createObjectURL(
                          new Blob(
                            [
                              JSON.stringify(
                                {
                                  locale,
                                  status: "draft_reviewed_locally",
                                  reviewer: reviewer.trim(),
                                  reviewed_at: new Date().toISOString(),
                                  labels: draft,
                                },
                                null,
                                2,
                              ),
                            ],
                            { type: "application/json" },
                          ),
                        );
                        a.click();
                        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
                      }}
                    >
                      Export reviewed draft JSON
                    </button>
                  )}
              </details>
            </div>
          </section>
        </div>
      </div>
      <div className="cardPaper" data-size={paper} aria-hidden="true">
        {printCards.map((card) => (
          <CardFace
            key={card.key}
            card={card}
            threshold={settings.threshold}
            labels={labels}
            draft={draftLang}
            lang={cardLang}
          />
        ))}
      </div>
    </div>
  );
}
