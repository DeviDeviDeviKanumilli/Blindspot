import { useState } from "react";
import { Printer, ChevronLeft, ChevronRight } from "lucide-react";
import type { Settings } from "../types/aquifer";
import { useWorkspace } from "../data/workspace";
import { latest } from "../engine/spatial";
import { draftLanguage } from "../ai/languageDrafter";
import packs from "../data/lang_packs/cards.json";
import { csv } from "../components/export";
export default function Cards({ settings }: { settings: Settings }) {
  const local = useWorkspace();
  const [lang, set] = useState("English"),
    [index, go] = useState(0),
    [filter, choose] = useState("Sample"),
    [size, layout] = useState("A4"),
    [target, to] = useState("es"),
    [message, say] = useState("");
  const [draft, save] = useState<Record<string, string>>();
  const t = lang === "Draft" ? draft! : packs[lang as keyof typeof packs];
  const levels = latest(local.measurements);
  const items =
    filter === "Sample"
      ? [4, 18, 7.5, 52, 9].map((value, i) => ({
          id: "DEMO-0" + (i + 1),
          well: "DEMO-0" + (i + 1),
          value,
          date: "2026-10-0" + (i + 1),
          status: "Sample",
        }))
      : filter === "Imports"
        ? [...levels.values()]
            .filter((m) => m.dataset_id !== "demo")
            .map((m) => ({
              id: m.source_id,
              well: m.source_id,
              value: m.normalized_ug_l,
              date: m.collection_date,
              status: "Pending verification",
            }))
        : local.plans
            .filter((p) => filter === "All plans" || p.status === filter)
            .map((p) => ({
              id: p.demand_location_id,
              well: p.candidate_source_id,
              value: levels.get(p.candidate_source_id)?.normalized_ug_l,
              date: levels.get(p.candidate_source_id)?.collection_date,
              status: p.status,
            }));
  const pos = Math.min(index, items.length - 1);
  function card(item: (typeof items)[number]) {
    return (
      <article
        className="sheet"
        lang={lang === "বাংলা" ? "bn" : lang === "हिन्दी" ? "hi" : "en"}
      >
        <strong>
          Aquifer · {item.id.startsWith("DEMO-") ? "DEMO · " : ""}
          {item.status.toUpperCase()}
        </strong>
        {lang !== "English" && <p>Draft · Needs native speaker review</p>}
        <h2>
          {t.title} · {item.id}
        </h2>
        {[
          [t.well, item.well],
          [t.level, (item.value ?? "—") + " µg/L"],
          [t.date, item.date ?? "—"],
        ].map(([key, v]) => (
          <div className="foot" key={key}>
            {key}
            <b>{v}</b>
          </div>
        ))}
        <meter
          aria-label="Arsenic"
          min={0}
          max={Math.max(50, item.value || 0)}
          value={item.value || 0}
        />
        <div>
          {item.value == null
            ? "—"
            : item.value > settings.threshold
              ? "↑ Above"
              : "≤ At or below"}{" "}
          {settings.threshold} µg/L
        </div>
        <p>{t.warning}</p>
      </article>
    );
  }
  return (
    <div className="intake studio">
      <div className="copy">
        <small>FIELD CARDS</small>
        <h1>Print preview</h1>
        <label>
          Audience
          <select
            value={filter}
            onChange={(e) => {
              choose(e.target.value);
              go(0);
            }}
          >
            {[
              "Sample",
              "Imports",
              "All plans",
              "active",
              "pending",
              "suspended",
            ].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <label>
          Card language
          <select value={lang} onChange={(e) => set(e.target.value)}>
            {Object.keys(packs).map((l) => (
              <option key={l}>{l}</option>
            ))}
            {draft && <option>Draft</option>}
          </select>
        </label>
        <details>
          <summary>Draft another language</summary>
          <input
            aria-label="Language code"
            value={target}
            onChange={(e) => to(e.target.value)}
          />
          <button
            onClick={async () => {
              try {
                save(await draftLanguage(target, packs.English));
                set("Draft");
                say("Needs native speaker review");
              } catch (e) {
                say(String(e));
              }
            }}
          >
            Translate on device
          </button>
          {message}
        </details>
        <label>
          Paper
          <select value={size} onChange={(e) => layout(e.target.value)}>
            <option value="A4">A4 · two per sheet</option>
            <option value="A5">A5 · one per sheet</option>
          </select>
        </label>
        <div className="actions">
          <button disabled={!items.length} onClick={() => window.print()}>
            <Printer />
            Print / Save PDF ({items.length})
          </button>
          <button
            className="plain"
            disabled={!items.length}
            onClick={() => csv("records", items)}
          >
            CSV
          </button>
        </div>
      </div>
      <div className="preview">
        {items.length ? (
          <>
            {card(items[pos])}
            <div className="foot">
              <button
                aria-label="Previous household"
                disabled={!pos}
                onClick={() => go(pos - 1)}
              >
                <ChevronLeft />
              </button>{" "}
              {pos + 1} / {items.length}
              <button
                aria-label="Next household"
                disabled={pos === items.length - 1}
                onClick={() => go(pos + 1)}
              >
                <ChevronRight />
              </button>
            </div>
          </>
        ) : (
          <p className="notice">
            No records in this group. Import a file or load the demo in Replay.
          </p>
        )}
      </div>
      <style>{"@page{size:" + size + ";margin:7mm}"}</style>
      <div className={"paper " + size}>
        {items.map((item, i) => (
          <div key={i}>{card(item)}</div>
        ))}
      </div>
    </div>
  );
}
