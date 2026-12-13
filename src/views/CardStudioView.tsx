import { useState } from "react";
import { Printer, ChevronLeft, ChevronRight } from "lucide-react";
import type { Settings } from "../types/aquifer";
import { useWorkspace } from "../data/workspace";
import {
  freshnessDaysFrom,
  isDemoSource,
  latest,
  stale,
} from "../engine/spatial";
import { draftLanguage } from "../ai/languageDrafter";
import packs from "../data/lang_packs/cards.json";
import { csv } from "../components/export";

interface CardItem {
  id: string;
  well: string;
  value?: number;
  date?: string;
  status: string;
  provenance: string;
  data_scope: string;
  verification: string;
}

export default function Cards({ settings }: { settings: Settings }) {
  const local = useWorkspace();
  const [lang, set] = useState("English"),
    [index, go] = useState(0),
    [filter, choose] = useState("Sample"),
    [size, layout] = useState("A4"),
    [target, to] = useState("es"),
    [message, say] = useState("");
  const [reviewer, sign] = useState(""),
    [locale, packLocale] = useState("");
  const [draft, save] = useState<Record<string, string>>();

  const t = lang === "Draft" ? draft! : packs[lang as keyof typeof packs];
  const levels = latest(local.measurements, settings.threshold);
  const freshnessDays = freshnessDaysFrom(settings);
  const sourceById = new Map(local.sources.map((s) => [s.source_id, s]));

  const items: CardItem[] =
    filter === "Sample"
      ? [4, 18, 7.5, 52, 9].map((value, i) => ({
          id: "DEMO-0" + (i + 1),
          well: "DEMO-0" + (i + 1),
          value,
          date: "2026-10-0" + (i + 1),
          status: "Fictional Sample",
          provenance: "Fictional sample card — not real household data",
          data_scope: "demo",
          verification: "sample_fictional",
        }))
      : filter === "Imports"
        ? [...levels.values()]
            .filter((m) => {
              const src = sourceById.get(m.source_id);
              return (
                m.data_scope !== "demo" &&
                m.dataset_id !== "demo" &&
                (!src || !isDemoSource(src))
              );
            })
            .map((m) => ({
              id: m.source_id,
              well: m.source_id,
              value: m.normalized_ug_l,
              date: m.collection_date,
              status:
                m.verification_status === "verified"
                  ? "Verified measurement"
                  : "Pending verification",
              provenance: m.provenance ?? "Local browser import",
              data_scope: "operational",
              verification: m.verification_status,
            }))
        : local.plans
            .filter((p) => filter === "All plans" || p.status === filter)
            .map((p) => {
              const m = levels.get(p.candidate_source_id);
              const isDemo =
                p.data_scope === "demo" ||
                p.demand_location_id.startsWith("DEMO-");
              return {
                id: p.demand_location_id,
                well: p.candidate_source_id,
                value: m?.normalized_ug_l,
                date: m?.collection_date,
                status: p.status,
                provenance: isDemo
                  ? "Fictional demonstration scenario"
                  : (m?.provenance ?? "Local workspace plan"),
                data_scope: isDemo ? "demo" : "operational",
                verification: p.access_verified
                  ? "access_verified"
                  : "pending_verification",
              };
            });

  const pos = Math.max(0, Math.min(index, items.length - 1));

  function card(item: CardItem) {
    const isDemo = item.data_scope === "demo" || item.id.startsWith("DEMO-");
    const isStale = stale(item.date || "", Date.now(), freshnessDays);
    return (
      <article
        className="sheet"
        lang={lang === "বাংলা" ? "bn" : lang === "हिन्दी" ? "hi" : "en"}
        style={{ overflowWrap: "anywhere", breakInside: "avoid" }}
      >
        <strong>
          Aquifer ·{" "}
          {isDemo && !item.status.toUpperCase().includes("FICTIONAL")
            ? "FICTIONAL DEMO · "
            : ""}
          {item.status.toUpperCase()}
        </strong>
        {lang !== "English" && (
          <p>
            <strong>Draft · Unreviewed translation</strong> (requires native
            speaker review before distribution)
          </p>
        )}
        <h2>
          {t.title} · {item.id}
        </h2>
        {[
          [t.well, item.well],
          [t.level, (item.value ?? "—") + " µg/L"],
          [t.date, item.date || "Unavailable"],
          ["Threshold", `${settings.threshold} µg/L`],
          ["Provenance", item.provenance],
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
        {item.status === "suspended" && (
          <b>Plan suspended · Request a new field check immediately.</b>
        )}
        {item.status === "pending" && (
          <b>Pending verification · Do not treat as an approved plan yet.</b>
        )}
        {isStale && (
          <b> Retest needed (outside {freshnessDays}-day policy or undated).</b>
        )}
        <p>{t.warning}</p>
        <div className="locked">
          IMPORTANT: This card covers arsenic readings only. Lower arsenic does
          NOT guarantee this water is safe from bacteria, pathogens, fluoride,
          or other untested contaminants. Retest periodically and verify access.
        </div>
      </article>
    );
  }

  return (
    <div className="intake studio">
      <div className="copy">
        <h1>
          Print preview
        </h1>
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
          <summary>Draft another language (optional browser model)</summary>
          <p style={{ fontSize: 13 }}>
            Requires a browser with a locally installed Translator model. Fixed
            English, Bengali, and Hindi packs remain available offline without
            it.
          </p>
          <input
            aria-label="Language code"
            value={target}
            onChange={(e) => to(e.target.value)}
          />
          <button
            onClick={async () => {
              try {
                save(await draftLanguage(target, packs.English));
                packLocale(target);
                sign("");
                set("Draft");
                say(
                  "Draft generated — unreviewed; requires native speaker review.",
                );
              } catch (e) {
                say(String(e instanceof Error ? e.message : e));
              }
            }}
          >
            Translate on device
          </button>
          {draft && (
            <div className="pack">
              <p>Draft (unreviewed) · {locale}</p>
              {Object.entries(draft).map(([k, v]) => (
                <label key={k}>
                  {k}
                  <textarea
                    value={v}
                    onChange={(e) => {
                      save({ ...draft, [k]: e.target.value });
                      sign("");
                    }}
                  />
                </label>
              ))}
              <label>
                Native reviewer’s name after verification
                <input
                  value={reviewer}
                  onChange={(e) => sign(e.target.value)}
                />
              </label>
              <button
                disabled={
                  !reviewer.trim() ||
                  Object.values(draft).some((v) => !v.trim())
                }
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
            </div>
          )}
          {message && <p role="status">{message}</p>}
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
            onClick={() =>
              csv(
                "field-cards",
                items.map((item) => ({
                  ...item,
                  threshold_ug_l: settings.threshold,
                  freshness_policy_days: freshnessDays,
                  language: lang,
                  translation_status:
                    lang === "English" ? "source_english" : "draft_unreviewed",
                })),
              )
            }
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
            No records in this group. Import a file or load the fictional demo
            in Replay.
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
