import { useState } from "react";
import { Printer, ChevronLeft, ChevronRight } from "lucide-react";
import type { Settings } from "../types/aquifer";
const labels = {
  English: [
    "Household record",
    "Well ID",
    "Arsenic",
    "Test date",
    "Sample only. Do not use this card to decide whether to drink the water.",
  ],
  বাংলা: [
    "পরিবারের তথ্য",
    "নলকূপের নম্বর",
    "আর্সেনিক",
    "পরীক্ষার তারিখ",
    "শুধু নমুনা। এই কার্ড দেখে পানি পান করার সিদ্ধান্ত নেবেন না।",
  ],
  हिन्दी: [
    "परिवार का विवरण",
    "कुएँ की पहचान",
    "आर्सेनिक",
    "जाँच की तारीख",
    "केवल नमूना। इस कार्ड के आधार पर पानी पीने का निर्णय न लें।",
  ],
};
export default function Cards({ settings }: { settings: Settings }) {
  const [lang, set] = useState<keyof typeof labels>("English");
  const [index, go] = useState(0);
  const t = labels[lang];
  return (
    <div className="intake studio">
      <div className="copy">
        <small>FIELD CARDS</small>
        <h1>Print preview</h1>
        <p>
          Fictional households only. Bengali and Hindi drafts need native
          speaker review.
        </p>
        <label>
          Card language{" "}
          <select
            value={lang}
            onChange={(e) => set(e.target.value as keyof typeof labels)}
          >
            {Object.keys(labels).map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </label>
        <button onClick={() => window.print()}>
          <Printer />
          Print sample
        </button>
      </div>
      <div>
        <article
          className="sheet"
          lang={lang === "বাংলা" ? "bn" : lang === "हिन्दी" ? "hi" : "en"}
        >
          <strong>Aquifer · DEMO / DRAFT</strong>
          <h2>
            {t[0]} #{index + 1}
          </h2>
          {[
            "DEMO-0" + (index + 1),
            [4, 18, 7.5, 52, 9][index] + " µg/L",
            "2026-10-0" + (index + 1),
          ].map((v, i) => (
            <div className="foot" key={i}>
              {t[i + 1]}
              <b>{v}</b>
            </div>
          ))}
          <p>{t[4]}</p>
        </article>
        <div className="foot">
          <button
            aria-label="Previous household"
            disabled={!index}
            onClick={() => go(index - 1)}
          >
            <ChevronLeft />
          </button>{" "}
          {index + 1} / 5 · Threshold {settings.threshold} µg/L
          <button
            aria-label="Next household"
            disabled={index === 4}
            onClick={() => go(index + 1)}
          >
            <ChevronRight />
          </button>
        </div>
      </div>
    </div>
  );
}
