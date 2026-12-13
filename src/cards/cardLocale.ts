import type { ThresholdClassification } from "../engine/spatial.ts";
import type { CardScope, FieldCard } from "./model.ts";

export type CardLang = "en" | "bn" | "hi";

export interface CardLocaleStrings {
  lang: CardLang;
  brandTag: string;
  wellId: string;
  location: string;
  arsenic: string;
  threshold: string;
  testDate: string;
  unavailable: string;
  coordinates: string;
  verification: string;
  details: string;
  observations: string;
  retestDate: string;
  inspector: string;
  newResult: string;
  access: string;
  accessShared: string;
  accessRestricted: string;
  accessClosed: string;
  methodKit: string;
  methodLab: string;
  notes: string;
  scanRecord: string;
  cutLine: string;
  pageOf: (page: number, total: number) => string;
  sheetFooter: (threshold: number) => string;
  unreviewedBanner: string;
  sampleBanner: string;
  suspendedBanner: string;
  scopeBadge: Record<CardScope, string>;
  classification: Record<ThresholdClassification, string>;
  methodName: Record<string, string>;
  verificationText: (card: FieldCard) => string;
  retestGuidance: (card: FieldCard) => string;
}

const EN: CardLocaleStrings = {
  lang: "en",
  brandTag: "FIELD RECORD",
  wellId: "Well ID",
  location: "Location",
  arsenic: "Arsenic",
  threshold: "Threshold",
  testDate: "Test date",
  unavailable: "Unavailable",
  coordinates: "Coordinates",
  verification: "Verification",
  details: "Details",
  observations: "Field observations",
  retestDate: "Date",
  inspector: "Inspector",
  newResult: "Retest (µg/L)",
  access: "Access",
  accessShared: "Shared",
  accessRestricted: "Restricted",
  accessClosed: "Closed / broken",
  methodKit: "Kit",
  methodLab: "Lab",
  notes: "Notes",
  scanRecord: "Open record in Aquifer",
  cutLine: "Cut along dashed line",
  pageOf: (p, n) => `Page ${p} of ${n}`,
  sheetFooter: (t) => `Aquifer · Offline Field Record · Threshold ${t} µg/L`,
  unreviewedBanner: "UNREVIEWED DRAFT TRANSLATION · NATIVE-SPEAKER REVIEW REQUIRED",
  sampleBanner: "FICTIONAL SAMPLE · NOT FOR OPERATIONAL FIELD USE",
  suspendedBanner: "PLAN SUSPENDED · DO NOT USE · FIELD CHECK REQUIRED",
  scopeBadge: {
    historical: "HISTORICAL SURVEY",
    operational: "LOCAL RECORD",
    demo: "FICTIONAL SAMPLE",
  },
  classification: {
    exceeds: "Above threshold",
    at_or_below: "At or below threshold",
    indeterminate: "Indeterminate",
  },
  methodName: {
    lab: "Laboratory assay",
    field_kit: "Field-kit screening",
    institutional: "Institutional record",
    monitoring: "Monitoring station",
    unknown: "Unspecified method",
  },
  verificationText: (card) => card.verification,
  retestGuidance: (card) => card.retest,
};

const BN: CardLocaleStrings = {
  lang: "bn",
  brandTag: "মাঠ নথি",
  wellId: "নলকূপের নম্বর",
  location: "অবস্থান",
  arsenic: "আর্সেনিক",
  threshold: "সীমা",
  testDate: "পরীক্ষার তারিখ",
  unavailable: "তারিখ জানা নেই",
  coordinates: "স্থানাঙ্ক",
  verification: "যাচাই অবস্থা",
  details: "অতিরিক্ত তথ্য",
  observations: "মাঠের পর্যবেক্ষণ",
  retestDate: "তারিখ",
  inspector: "পরিদর্শক",
  newResult: "পুনঃপরীক্ষা (µg/L)",
  access: "ব্যবহার",
  accessShared: "সবার জন্য",
  accessRestricted: "সীমিত",
  accessClosed: "বন্ধ / নষ্ট",
  methodKit: "কিট",
  methodLab: "ল্যাব",
  notes: "মন্তব্য",
  scanRecord: "অ্যাকুইফারে নথি দেখুন",
  cutLine: "দাগ বরাবর কাটুন",
  pageOf: (p, n) => `পৃষ্ঠা ${p} / ${n}`,
  sheetFooter: (t) => `Aquifer · মাঠ নথি · সীমা ${t} µg/L`,
  unreviewedBanner: "খসড়া অনুবাদ · বিতরণের আগে মাতৃভাষীর পর্যালোচনা প্রয়োজন",
  sampleBanner: "কাল্পনিক নমুনা · বাস্তব মাঠ ব্যবহারের জন্য নয়",
  suspendedBanner: "পরিকল্পনা স্থগিত · ব্যবহার করবেন না · পুনরায় যাচাই প্রয়োজন",
  scopeBadge: {
    historical: "ঐতিহাসিক জরিপ",
    operational: "স্থানীয় নথি",
    demo: "কাল্পনিক নমুনা",
  },
  classification: {
    exceeds: "সীমার উপরে",
    at_or_below: "সীমায় বা নিচে",
    indeterminate: "অনির্ধারিত",
  },
  methodName: {
    lab: "ল্যাবরেটরি পরীক্ষা",
    field_kit: "ফিল্ড-কিট পরীক্ষা",
    institutional: "প্রাতিষ্ঠানিক নথি",
    monitoring: "পর্যবেক্ষণ কেন্দ্র",
    unknown: "পদ্ধতি অজানা",
  },
  verificationText: (card) => {
    if (card.dataScope === "demo") return "কাল্পনিক নমুনা";
    if (card.dataScope === "historical")
      return "ঐতিহাসিক তথ্য · বর্তমান ব্যবহারের জন্য যাচাইকৃত নয়";
    if (/conflicting/i.test(card.verification))
      return "পরস্পরবিরোধী তথ্য · যাচাই প্রয়োজন";
    if (card.planStatus?.startsWith("suspended"))
      return "পরিকল্পনা স্থগিত · পুনরায় যাচাই প্রয়োজন";
    if (/verified measurement/i.test(card.verification))
      return "যাচাইকৃত পরিমাপ";
    return "যাচাই অপেক্ষমাণ";
  },
  retestGuidance: (card) => {
    if (card.dataScope === "demo")
      return "কাল্পনিক নমুনা। বাস্তব মাঠের কাজে এটি ব্যবহার করবেন না।";
    if (card.planStatus?.startsWith("suspended"))
      return "এই পরিকল্পনা স্থগিত করা হয়েছে। অবিলম্বে নতুন মাঠ যাচাই ও পানির পরীক্ষা করুন।";
    if (card.method === "field_kit")
      return "ফিল্ড-কিট পরীক্ষা ল্যাবরেটরি নিশ্চিতকরণ নয়। ব্যবহারের আগে পুনরায় পরীক্ষা ও ব্যবহারের অনুমতি যাচাই করুন।";
    return "ঐতিহাসিক বা স্থানীয় নথি। ব্যবহারের আগে বর্তমান পানির পরীক্ষা ও ব্যবহারের অনুমতি যাচাই করুন। কোনো উৎস পরিবর্তনের সুপারিশ এখান থেকে দেওয়া হচ্ছে না।";
  },
};

const HI: CardLocaleStrings = {
  lang: "hi",
  brandTag: "क्षेत्रीय अभिलेख",
  wellId: "कुएँ की पहचान",
  location: "स्थान",
  arsenic: "आर्सेनिक",
  threshold: "मानक सीमा",
  testDate: "जाँच की तारीख",
  unavailable: "उपलब्ध नहीं",
  coordinates: "निर्देशांक",
  verification: "सत्यापन स्थिति",
  details: "विवरण",
  observations: "क्षेत्रीय अवलोकन",
  retestDate: "तारीख",
  inspector: "निरीक्षक",
  newResult: "पुनः जाँच (µg/L)",
  access: "पहुँच",
  accessShared: "साझा",
  accessRestricted: "सीमित",
  accessClosed: "बंद / खराब",
  methodKit: "किट",
  methodLab: "लैब",
  notes: "टिप्पणी",
  scanRecord: "Aquifer में अभिलेख खोलें",
  cutLine: "कटी हुई रेखा से काटें",
  pageOf: (p, n) => `पृष्ठ ${p} / ${n}`,
  sheetFooter: (t) => `Aquifer · क्षेत्रीय अभिलेख · सीमा ${t} µg/L`,
  unreviewedBanner: "असमीक्षित अनुवाद · वितरण से पहले भाषा समीक्षा आवश्यक",
  sampleBanner: "काल्पनिक नमूना · वास्तविक क्षेत्रीय उपयोग के लिए नहीं",
  suspendedBanner: "योजना स्थगित · उपयोग न करें · तत्काल जाँच आवश्यक",
  scopeBadge: {
    historical: "ऐतिहासिक सर्वेक्षण",
    operational: "स्थानीय अभिलेख",
    demo: "काल्पनिक नमूना",
  },
  classification: {
    exceeds: "सीमा से अधिक",
    at_or_below: "सीमा पर या नीचे",
    indeterminate: "अनिश्चित",
  },
  methodName: {
    lab: "प्रयोगशाला परीक्षण",
    field_kit: "फ़ील्ड-किट जाँच",
    institutional: "संस्थागत अभिलेख",
    monitoring: "निगरानी केंद्र",
    unknown: "विधि उपलब्ध नहीं",
  },
  verificationText: (card) => {
    if (card.dataScope === "demo") return "काल्पनिक नमूना";
    if (card.dataScope === "historical")
      return "ऐतिहासिक डेटा · वर्तमान उपयोग हेतु सत्यापित नहीं";
    if (/conflicting/i.test(card.verification))
      return "परस्पर विरोधी परिणाम · सत्यापन आवश्यक";
    if (card.planStatus?.startsWith("suspended"))
      return "योजना स्थगित · पुनः सत्यापन आवश्यक";
    if (/verified measurement/i.test(card.verification))
      return "सत्यापित माप";
    return "सत्यापन लंबित";
  },
  retestGuidance: (card) => {
    if (card.dataScope === "demo")
      return "काल्पनिक नमूना। वास्तविक क्षेत्रीय निर्णय के लिए इसका उपयोग न करें।";
    if (card.planStatus?.startsWith("suspended"))
      return "यह योजना स्थगित है। तत्काल नया क्षेत्रीय सत्यापन और जल परीक्षण कराएँ।";
    if (card.method === "field_kit")
      return "फ़ील्ड-किट जाँच प्रयोगशाला पुष्टि नहीं है। उपयोग से पहले पुनः परीक्षण और पहुँच की अनुमति की पुष्टि करें।";
    return "उपयोग से पहले वर्तमान जल परीक्षण और पहुँच की अनुमति की पुष्टि करें। इस अभिलेख से जल स्रोत बदलने की सिफ़ारिश नहीं की जाती।";
  },
};

export function getCardLocale(lang: string): CardLocaleStrings {
  if (lang === "bn" || lang === "বাংলা") return BN;
  if (lang === "hi" || lang === "हिन्दी") return HI;
  return EN;
}
