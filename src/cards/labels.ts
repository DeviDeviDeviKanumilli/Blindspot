import type { ThresholdClassification } from "../engine/spatial.ts";

export type CardLang = "en" | "bn" | "hi";

export interface StructuralCardLabels {
  lang: CardLang;
  threshold: string;
  coordinates: string;
  verification: string;
  unavailable: string;
  observations: string;
  retestDate: string;
  retestReading: string;
  inspector: string;
  openRecord: string;
  draftNotice: string;
  cutLine: string;
  pageOf: (page: number, total: number) => string;
  classification: Record<ThresholdClassification, string>;
}

const EN: StructuralCardLabels = {
  lang: "en",
  threshold: "Threshold",
  coordinates: "Coordinates",
  verification: "Verification",
  unavailable: "Unavailable",
  observations: "Field observations",
  retestDate: "Date",
  retestReading: "Retest (µg/L)",
  inspector: "Inspector",
  openRecord: "Open record in Aquifer",
  draftNotice:
    "Unreviewed draft translation · Native-speaker review required before distribution.",
  cutLine: "Cut line",
  pageOf: (page, total) => `Page ${page} of ${total}`,
  classification: {
    exceeds: "Above threshold",
    at_or_below: "At or below threshold",
    indeterminate: "Indeterminate",
  },
};

const BN: StructuralCardLabels = {
  lang: "bn",
  threshold: "সীমা",
  coordinates: "স্থানাঙ্ক",
  verification: "যাচাই",
  unavailable: "উপলব্ধ নয়",
  observations: "মাঠের পর্যবেক্ষণ",
  retestDate: "তারিখ",
  retestReading: "পুনঃপরীক্ষা (µg/L)",
  inspector: "পরিদর্শক",
  openRecord: "অ্যাকুইফারে নথি দেখুন",
  draftNotice:
    "খসড়া অনুবাদ · বিতরণের আগে মাতৃভাষীর পর্যালোচনা প্রয়োজন। (Unreviewed draft)",
  cutLine: "কাটার দাগ",
  pageOf: (page, total) => `পৃষ্ঠা ${page} / ${total}`,
  classification: {
    exceeds: "সীমার উপরে",
    at_or_below: "সীমায় বা নিচে",
    indeterminate: "অনির্ধারিত",
  },
};

const HI: StructuralCardLabels = {
  lang: "hi",
  threshold: "सीमा",
  coordinates: "निर्देशांक",
  verification: "सत्यापन",
  unavailable: "उपलब्ध नहीं",
  observations: "क्षेत्रीय अवलोकन",
  retestDate: "तारीख",
  retestReading: "पुनः जाँच (µg/L)",
  inspector: "निरीक्षक",
  openRecord: "Aquifer में रिकॉर्ड खोलें",
  draftNotice:
    "असमीक्षित अनुवाद · वितरण से पहले भाषा समीक्षा आवश्यक। (Unreviewed draft)",
  cutLine: "कटाई रेखा",
  pageOf: (page, total) => `पृष्ठ ${page} / ${total}`,
  classification: {
    exceeds: "सीमा से अधिक",
    at_or_below: "सीमा पर या नीचे",
    indeterminate: "अनिश्चित",
  },
};

export function getStructuralLabels(lang: string): StructuralCardLabels {
  if (lang === "bn" || lang === "বাংলা") return BN;
  if (lang === "hi" || lang === "हिन्दी") return HI;
  return EN;
}
