import { jsPDF } from "jspdf";
import QRCode from "qrcode";
import { MAX_PDF_CARDS, type FieldCard } from "./model.ts";
import { getCardLocale, type CardLang } from "./cardLocale.ts";

// Bound memory on phones. The workspace exposes every batch in the selection.

export type CardPdfLabels = {
  title: string;
  well: string;
  level: string;
  date: string;
  warning: string;
};

export type CardPdfOptions = {
  cards: readonly FieldCard[];
  paper: "A4" | "Letter" | "A5";
  threshold: number;
  filename: string;
  labels: CardPdfLabels;
  draft: boolean;
  lang?: CardLang;
  onProgress?: (done: number, total: number) => void;
};

// Characters supported directly by jsPDF's built-in WinAnsi Helvetica font.
const NEEDS_CANVAS_RE =
  /[^\x20-\x7e\xA0-\xFF\u2013\u2014\u2018\u2019\u201C\u201D\u2026]/;

const INK = [22, 22, 21] as const;
const INK_SOFT = [62, 68, 74] as const;
const MUTED = [92, 100, 108] as const;
const RULE = [206, 212, 218] as const;
const RULE_DARK = [42, 46, 50] as const;
const TINT = [245, 246, 248] as const;
const WHITE = [255, 255, 255] as const;

type RGB = readonly [number, number, number];
type Align = "left" | "center" | "right";

function rgbHex([r, g, b]: RGB): string {
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

function drawAquiferMark(pdf: jsPDF, x: number, y: number, h: number) {
  const s = h / 36;
  const px = (vx: number) => x + vx * s;
  const py = (vy: number) => y + vy * s;
  const k = 14 * 0.55228475;

  pdf.setFillColor(...INK);
  pdf
    .moveTo(px(17), py(1))
    .curveTo(px(12), py(8), px(3), py(16), px(3), py(22))
    .curveTo(px(3), py(22 + k), px(17 - k), py(36), px(17), py(36))
    .curveTo(px(17 + k), py(36), px(31), py(22 + k), px(31), py(22))
    .curveTo(px(31), py(16), px(22), py(8), px(17), py(1))
    .close()
    .fill();

  // Geological strata wave lines clipped visually inside droplet silhouette
  pdf.setDrawColor(...WHITE).setLineWidth(Math.max(0.28, 2.05 * s));
  pdf
    .moveTo(px(4.2), py(23))
    .curveTo(px(14), py(23), px(15), py(14.5), px(26.2), py(13.4))
    .stroke();
  pdf
    .moveTo(px(5.2), py(28.7))
    .curveTo(px(16.8), py(27.8), px(18.2), py(19.3), px(30.1), py(19.2))
    .stroke();
  pdf
    .moveTo(px(10.6), py(33.4))
    .curveTo(px(19), py(31.8), px(22), py(25.2), px(29.8), py(25.1))
    .stroke();
}

function drawCheckbox(pdf: jsPDF, x: number, yTop: number, size = 2.4) {
  pdf
    .setDrawColor(...RULE_DARK)
    .setLineWidth(0.25)
    .rect(x, yTop, size, size, "S");
}

function createTextEngine(pdf: jsPDF) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  // 360 DPI rasterization for Indic/Unicode scripts so matras & conjuncts stay razor-sharp
  const pxPerMm = 360 / 25.4;
  const ptToPx = (pt: number) => (pt * 25.4 * pxPerMm) / 72;

  function canvasFont(pt: number, weight: "normal" | "bold") {
    const px = ptToPx(pt);
    const w = weight === "bold" ? "700" : "500";
    return `${w} ${px.toFixed(2)}px Field, Bn, Hi, Manrope, sans-serif`;
  }

  function wrapLines(
    raw: string,
    maxWidthMm: number,
    pt: number,
    weight: "normal" | "bold",
    maxLines?: number,
  ): { lines: string[]; unicode: boolean } {
    const text = raw.replace(/\s+/g, " ").trim();
    if (!text) return { lines: [], unicode: false };
    const unicode = NEEDS_CANVAS_RE.test(text);
    let lines: string[] = [];

    if (!unicode) {
      pdf.setFont("helvetica", weight).setFontSize(pt);
      lines = pdf.splitTextToSize(text, maxWidthMm) as string[];
    } else {
      ctx.font = canvasFont(pt, weight);
      const maxPx = maxWidthMm * pxPerMm;
      const words = text.split(" ");
      let current = "";
      for (const word of words) {
        const candidate = current ? `${current} ${word}` : word;
        if (ctx.measureText(candidate).width <= maxPx) {
          current = candidate;
        } else if (current) {
          lines.push(current);
          // Break single oversized token gracefully if wider than column
          if (ctx.measureText(word).width > maxPx) {
            let chunk = "";
            for (const ch of [...word]) {
              if (chunk && ctx.measureText(chunk + ch).width > maxPx) {
                lines.push(chunk);
                chunk = ch;
              } else {
                chunk += ch;
              }
            }
            current = chunk;
          } else {
            current = word;
          }
        } else {
          let chunk = "";
          for (const ch of [...word]) {
            if (chunk && ctx.measureText(chunk + ch).width > maxPx) {
              lines.push(chunk);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          current = chunk;
        }
      }
      if (current) lines.push(current);
    }

    if (maxLines && lines.length > maxLines) {
      lines = lines.slice(0, maxLines);
      const last = lines[maxLines - 1];
      lines[maxLines - 1] =
        last.length > 4 ? `${last.slice(0, Math.max(1, last.length - 1))}…` : last;
    }
    return { lines, unicode };
  }

  function lineHeightMm(pt: number, unicode: boolean): number {
    // Generous leading for Bengali/Devanagari matras & descenders
    return pt * (unicode ? 0.56 : 0.44);
  }

  function measureLineWidthMm(
    line: string,
    pt: number,
    weight: "normal" | "bold",
  ): number {
    if (!line) return 0;
    if (!NEEDS_CANVAS_RE.test(line)) {
      pdf.setFont("helvetica", weight).setFontSize(pt);
      return pdf.getTextWidth(line);
    }
    ctx.font = canvasFont(pt, weight);
    return ctx.measureText(line).width / pxPerMm;
  }

  function drawLine(
    line: string,
    x: number,
    yTop: number,
    maxWidthMm: number,
    pt: number,
    weight: "normal" | "bold",
    color: RGB,
    align: Align = "left",
  ): number {
    const unicode = NEEDS_CANVAS_RE.test(line);
    const lh = lineHeightMm(pt, unicode);
    if (!line) return lh;

    if (!unicode) {
      pdf
        .setFont("helvetica", weight)
        .setFontSize(pt)
        .setTextColor(...color);
      const baseline = yTop + pt * 0.34;
      const drawX =
        align === "right"
          ? x + maxWidthMm
          : align === "center"
            ? x + maxWidthMm / 2
            : x;
      pdf.text(line, drawX, baseline, { align });
      return lh;
    }

    const font = canvasFont(pt, weight);
    ctx.font = font;
    const metrics = ctx.measureText(line);
    const fontPx = ptToPx(pt);
    const ascent = Math.max(
      metrics.actualBoundingBoxAscent || fontPx * 0.85,
      fontPx * 0.85,
    );
    const descent = Math.max(
      metrics.actualBoundingBoxDescent || fontPx * 0.35,
      fontPx * 0.35,
    );
    const padTop = fontPx * 0.16;
    const padBottom = fontPx * 0.18;
    const padSide = fontPx * 0.08;
    const textW = Math.min(Math.ceil(metrics.width + padSide * 2), Math.ceil(maxWidthMm * pxPerMm));
    const canvasW = Math.max(2, textW);
    const canvasH = Math.max(2, Math.ceil(ascent + descent + padTop + padBottom));

    canvas.width = canvasW;
    canvas.height = canvasH;
    ctx.clearRect(0, 0, canvasW, canvasH);
    ctx.font = font;
    ctx.fillStyle = rgbHex(color);
    ctx.textBaseline = "alphabetic";
    ctx.fillText(line, padSide, padTop + ascent);

    const imgW = canvasW / pxPerMm;
    const imgH = canvasH / pxPerMm;
    const drawX =
      align === "right"
        ? x + Math.max(0, maxWidthMm - imgW)
        : align === "center"
          ? x + Math.max(0, (maxWidthMm - imgW) / 2)
          : x;
    pdf.addImage(canvas, "PNG", drawX, yTop - padTop / pxPerMm, imgW, imgH);
    return Math.max(lh, imgH * 0.92);
  }

  function drawParagraph(
    text: string,
    x: number,
    yTop: number,
    maxWidthMm: number,
    pt: number,
    weight: "normal" | "bold",
    color: RGB,
    opts?: { maxLines?: number; align?: Align; gapMm?: number },
  ): number {
    const { lines, unicode } = wrapLines(text, maxWidthMm, pt, weight, opts?.maxLines);
    if (!lines.length) return 0;
    const step = lineHeightMm(pt, unicode) + (opts?.gapMm ?? 0);
    let y = yTop;
    for (const line of lines) {
      drawLine(line, x, y, maxWidthMm, pt, weight, color, opts?.align ?? "left");
      y += step;
    }
    return y - yTop;
  }

  function measureParagraphHeight(
    text: string,
    maxWidthMm: number,
    pt: number,
    weight: "normal" | "bold",
    maxLines?: number,
  ): number {
    const { lines, unicode } = wrapLines(text, maxWidthMm, pt, weight, maxLines);
    if (!lines.length) return 0;
    return lines.length * lineHeightMm(pt, unicode);
  }

  return {
    drawLine,
    drawParagraph,
    measureParagraphHeight,
    measureLineWidthMm,
  };
}

function inferLang(options: CardPdfOptions): CardLang {
  if (options.lang) return options.lang;
  const combined = `${options.labels.title} ${options.labels.well} ${options.labels.warning}`;
  if (/[\u0980-\u09FF]/.test(combined)) return "bn";
  if (/[\u0900-\u097F]/.test(combined)) return "hi";
  return "en";
}

export async function buildCardPdf(options: CardPdfOptions): Promise<jsPDF> {
  const { cards, paper, threshold, labels, draft } = options;
  if (!cards.length || cards.length > MAX_PDF_CARDS) {
    throw Error("Choose one PDF batch.");
  }
  if (new Set(cards.map((c) => c.dataScope)).size !== 1) {
    throw Error("Export one evidence group at a time.");
  }

  // Ensure all bundled Latin and Indic fonts are loaded before measuring or drawing
  if (typeof document !== "undefined" && document.fonts) {
    await Promise.allSettled([
      document.fonts.load("500 16px Field"),
      document.fonts.load("700 16px Field"),
      document.fonts.load("500 16px Bn"),
      document.fonts.load("700 16px Bn"),
      document.fonts.load("500 16px Hi"),
      document.fonts.load("700 16px Hi"),
      document.fonts.load("600 16px Manrope"),
      document.fonts.load("700 16px Manrope"),
    ]);
  }

  const lang = inferLang(options);
  const L = getCardLocale(lang);
  const compact = paper === "A5";
  const cardsPerPage = compact ? 1 : 2;
  const totalPages = Math.ceil(cards.length / cardsPerPage);

  const pdf = new jsPDF({
    unit: "mm",
    format: paper.toLowerCase(),
    compress: true,
  });
  const text = createTextEngine(pdf);

  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const marginX = compact ? 8.5 : 10.5;
  const marginTop = compact ? 8.5 : 9.5;
  const footerReserve = 7;
  const cutGap = compact ? 0 : 7;
  const cardW = pageW - marginX * 2;
  const usableH = pageH - marginTop - marginTop - footerReserve;
  const slotH = compact ? usableH : (usableH - cutGap) / 2;

  function drawSheetFooter(pageNum: number) {
    const fy = pageH - 5.2;
    pdf
      .setDrawColor(...RULE)
      .setLineWidth(0.15)
      .line(marginX, fy - 2.4, pageW - marginX, fy - 2.4);
    text.drawLine(
      L.sheetFooter(threshold),
      marginX,
      fy - 1.4,
      cardW * 0.72,
      6.8,
      "normal",
      MUTED,
      "left",
    );
    text.drawLine(
      L.pageOf(pageNum, totalPages),
      marginX + cardW * 0.72,
      fy - 1.4,
      cardW * 0.28,
      6.8,
      "normal",
      MUTED,
      "right",
    );
  }

  function drawCutGuide(cutY: number) {
    pdf.setDrawColor(150, 156, 162).setLineWidth(0.2);
    pdf.setLineDashPattern([1.6, 1.4], 0);
    pdf.line(marginX, cutY, pageW - marginX, cutY);
    pdf.setLineDashPattern([], 0);
    const labelW = Math.min(44, text.measureLineWidthMm(L.cutLine, 6.2, "normal") + 6);
    const cx = pageW / 2 - labelW / 2;
    pdf.setFillColor(...WHITE).rect(cx, cutY - 1.7, labelW, 3.4, "F");
    text.drawLine(L.cutLine, cx, cutY - 1.1, labelW, 6.2, "normal", MUTED, "center");
  }

  for (let i = 0; i < cards.length; i++) {
    const c = cards[i];
    const slot = i % cardsPerPage;
    const pageNum = Math.floor(i / cardsPerPage) + 1;
    if (i > 0 && slot === 0) {
      pdf.addPage();
    }
    if (slot === 0) {
      drawSheetFooter(pageNum);
    } else if (slot === 1 && !compact) {
      drawCutGuide(marginTop + slotH + cutGap / 2);
    }

    const cardX = marginX;
    const cardY = marginTop + slot * (slotH + cutGap);
    const padX = compact ? 5 : 5.5;
    const innerX = cardX + padX;
    const innerW = cardW - padX * 2;

    // Outer card frame — crisp monochrome border
    pdf
      .setFillColor(...WHITE)
      .setDrawColor(...RULE_DARK)
      .setLineWidth(0.32)
      .roundedRect(cardX, cardY, cardW, slotH, 1.2, 1.2, "FD");

    // ─── 1. HEADER BAND: Brand mark + Record ID + Scope Pill ───
    let y = cardY + 3.6;
    drawAquiferMark(pdf, innerX, y - 0.3, 5.2);
    text.drawLine("AQUIFER", innerX + 6.4, y + 0.3, 24, 8, "bold", INK, "left");
    // Vertical hairline separator
    const sepX = innerX + 22.8;
    pdf
      .setDrawColor(...RULE)
      .setLineWidth(0.25)
      .line(sepX, y + 0.1, sepX, y + 4.7);

    const isSuspended = Boolean(c.planStatus?.startsWith("suspended"));
    const isDemo = c.dataScope === "demo";
    const badgeText = isSuspended
      ? L.scopeBadge.operational
      : L.scopeBadge[c.dataScope];
    const badgePt = lang === "en" ? 6.6 : 7.0;
    const badgeW = Math.min(
      compact ? 42 : 48,
      Math.max(26, text.measureLineWidthMm(badgeText, badgePt, "bold") + 5.2),
    );
    const badgeX = innerX + innerW - badgeW;

    const titleAvailW = badgeX - (sepX + 3) - 2;
    const headerTitle = `${labels.title} · ${c.id}`;
    text.drawLine(
      headerTitle,
      sepX + 2.8,
      y - 0.1,
      titleAvailW,
      compact ? 9.5 : 10.5,
      "bold",
      INK,
      "left",
    );

    // Scope pill
    const pillFilled = isDemo || isSuspended;
    if (pillFilled) {
      pdf.setFillColor(...INK).roundedRect(badgeX, y - 0.2, badgeW, 5.0, 0.8, 0.8, "F");
    } else {
      pdf
        .setFillColor(...TINT)
        .setDrawColor(...RULE_DARK)
        .setLineWidth(0.22)
        .roundedRect(badgeX, y - 0.2, badgeW, 5.0, 0.8, 0.8, "FD");
    }
    text.drawLine(
      badgeText,
      badgeX,
      y + (lang === "en" ? 0.9 : 0.4),
      badgeW,
      badgePt,
      "bold",
      pillFilled ? WHITE : INK,
      "center",
    );

    y += 6.2;
    pdf
      .setDrawColor(...RULE_DARK)
      .setLineWidth(0.35)
      .line(innerX, y, innerX + innerW, y);
    y += 2.2;

    // ─── 2. CRITICAL STATUS BANNER (Demo / Suspended / Unreviewed Machine Draft) ───
    const bannerText = isDemo
      ? L.sampleBanner
      : isSuspended
        ? L.suspendedBanner
        : draft
          ? L.unreviewedBanner
          : "";
    if (bannerText) {
      const bH = 5.4;
      if (isDemo || isSuspended) {
        pdf.setFillColor(...INK).rect(innerX, y, innerW, bH, "F");
        text.drawLine(
          bannerText,
          innerX + 2,
          y + (lang === "en" ? 1.2 : 0.6),
          innerW - 4,
          7.2,
          "bold",
          WHITE,
          "center",
        );
      } else {
        pdf
          .setFillColor(...TINT)
          .setDrawColor(...RULE_DARK)
          .setLineWidth(0.25)
          .rect(innerX, y, innerW, bH, "FD");
        text.drawLine(
          bannerText,
          innerX + 2,
          y + (lang === "en" ? 1.2 : 0.6),
          innerW - 4,
          7.0,
          "bold",
          INK,
          "center",
        );
      }
      y += bH + 2.2;
    }

    // ─── 3. ARSENIC MEASUREMENT HERO BLOCK ───
    const heroH = compact ? 18.5 : 17.5;
    pdf
      .setFillColor(...TINT)
      .setDrawColor(...RULE)
      .setLineWidth(0.25)
      .roundedRect(innerX, y, innerW, heroH, 1.0, 1.0, "FD");

    const heroPad = 3.2;
    const leftHeroW = innerW * 0.52;
    const rightHeroX = innerX + leftHeroW + 2;
    const rightHeroW = innerW - leftHeroW - heroPad - 2;

    // Left: Label + Big Arsenic Reading + Method
    const methodText = L.methodName[c.method] ?? L.methodName.unknown;
    text.drawLine(
      `${labels.level} · ${methodText}`,
      innerX + heroPad,
      y + 1.8,
      leftHeroW - heroPad,
      7.2,
      "bold",
      MUTED,
      "left",
    );
    const readingPt = c.reading.length > 18 ? 11.5 : compact ? 15 : 16.5;
    text.drawLine(
      c.reading,
      innerX + heroPad,
      y + 6.4,
      leftHeroW - heroPad,
      readingPt,
      "bold",
      INK,
      "left",
    );

    // Right: Monochrome-distinct Threshold Classification Pill + Test Date
    const clsText = `${L.classification[c.classification]} (${threshold} µg/L)`;
    const clsPt = lang === "en" ? 7.4 : 7.6;
    const clsPillH = 5.6;
    const clsPillY = y + 2.2;
    if (c.classification === "exceeds") {
      pdf
        .setFillColor(...INK)
        .roundedRect(rightHeroX, clsPillY, rightHeroW, clsPillH, 0.9, 0.9, "F");
      text.drawLine(
        clsText,
        rightHeroX + 1.5,
        clsPillY + (lang === "en" ? 1.2 : 0.6),
        rightHeroW - 3,
        clsPt,
        "bold",
        WHITE,
        "center",
      );
    } else if (c.classification === "at_or_below") {
      pdf
        .setFillColor(...WHITE)
        .setDrawColor(...INK)
        .setLineWidth(0.35)
        .roundedRect(rightHeroX, clsPillY, rightHeroW, clsPillH, 0.9, 0.9, "FD");
      text.drawLine(
        clsText,
        rightHeroX + 1.5,
        clsPillY + (lang === "en" ? 1.2 : 0.6),
        rightHeroW - 3,
        clsPt,
        "bold",
        INK,
        "center",
      );
    } else {
      pdf
        .setFillColor(...WHITE)
        .setDrawColor(...RULE_DARK)
        .setLineWidth(0.3);
      pdf.setLineDashPattern([1.2, 1.0], 0);
      pdf.roundedRect(rightHeroX, clsPillY, rightHeroW, clsPillH, 0.9, 0.9, "FD");
      pdf.setLineDashPattern([], 0);
      text.drawLine(
        clsText,
        rightHeroX + 1.5,
        clsPillY + (lang === "en" ? 1.2 : 0.6),
        rightHeroW - 3,
        clsPt,
        "bold",
        INK,
        "center",
      );
    }

    const dateVal = c.date || L.unavailable;
    text.drawLine(
      `${labels.date}: ${dateVal}`,
      rightHeroX,
      y + 10.4,
      rightHeroW,
      7.8,
      "normal",
      INK_SOFT,
      "right",
    );

    y += heroH + 3.0;

    // ─── 4. TWO-COLUMN STRUCTURED METADATA GRID ───
    const colGap = 5;
    const colW = (innerW - colGap) / 2;
    const col2X = innerX + colW + colGap;

    const locationText = [c.datasetName, c.place].filter(Boolean).join(" · ");
    const coordBase =
      c.latitude == null || c.longitude == null
        ? L.unavailable
        : `${c.latitude.toFixed(5)}, ${c.longitude.toFixed(5)}`;
    const coordText = c.coordinateNote
      ? `${coordBase} · ${c.coordinateNote}`
      : coordBase;
    const verificationVal = L.verificationText(c);

    // Row 1: Well ID | Location
    const r1LabelH = 3.2;
    text.drawLine(labels.well, innerX, y, colW, 6.8, "bold", MUTED);
    text.drawLine(L.location, col2X, y, colW, 6.8, "bold", MUTED);
    const wellH = text.drawParagraph(
      c.externalId,
      innerX,
      y + r1LabelH,
      colW,
      8.5,
      "bold",
      INK,
      { maxLines: 2 },
    );
    const locH = text.drawParagraph(
      locationText,
      col2X,
      y + r1LabelH,
      colW,
      8.2,
      "normal",
      INK,
      { maxLines: 2 },
    );
    y += r1LabelH + Math.max(wellH, locH) + 1.6;

    pdf
      .setDrawColor(...RULE)
      .setLineWidth(0.15)
      .line(innerX, y, innerX + innerW, y);
    y += 1.6;

    // Row 2: Coordinates | Verification
    text.drawLine(L.coordinates, innerX, y, colW, 6.8, "bold", MUTED);
    text.drawLine(L.verification, col2X, y, colW, 6.8, "bold", MUTED);
    const coordH = text.drawParagraph(
      coordText,
      innerX,
      y + r1LabelH,
      colW,
      7.6,
      "normal",
      INK_SOFT,
      { maxLines: 2 },
    );
    const verH = text.drawParagraph(
      verificationVal,
      col2X,
      y + r1LabelH,
      colW,
      7.8,
      "bold",
      INK,
      { maxLines: 2 },
    );
    y += r1LabelH + Math.max(coordH, verH) + 1.4;

    if (c.detail && !compact) {
      const detailText = `${L.details}: ${c.detail}`;
      const detH = text.drawParagraph(
        detailText,
        innerX,
        y,
        innerW,
        7.3,
        "normal",
        MUTED,
        { maxLines: 1 },
      );
      y += detH + 1.2;
    }

    // ─── 5. PROVENANCE FOOTER + GUIDANCE + EXPANSIVE FIELD OBSERVATIONS ───
    const citeText = [c.provenance, c.license].filter(Boolean).join(" · ");
    const citeH = Math.max(
      3.5,
      text.measureParagraphHeight(citeText, innerW, 6.4, "normal", 2),
    );
    const citeY = cardY + slotH - 2.4 - citeH;

    // ─── 6. SCIENTIFIC GUIDANCE & QUALIFICATION BAR ───
    const hasQr = Boolean(c.url);
    const qrSize = compact ? 20 : 21.5;
    const qrZoneW = hasQr ? qrSize + 7 : 0;
    const minObsH = hasQr ? qrSize + 9.5 : 29;
    const availGuidH = citeY - minObsH - 4.5 - y;
    if (availGuidH >= 9) {
      const guideText = L.retestGuidance(c);
      const warnText = lang === "en" && !draft ? c.warning : labels.warning;
      const gPadL = 3.0;
      const gW = innerW - gPadL - 1.5;
      const g1H = text.measureParagraphHeight(guideText, gW, 7.6, "bold", 2);
      const g2H = text.measureParagraphHeight(warnText, gW, 7.2, "normal", 2);
      const boxH = Math.min(availGuidH, g1H + g2H + 2.8);

      pdf.setFillColor(...RULE_DARK).rect(innerX, y, 0.9, boxH, "F");
      const drawn1 = text.drawParagraph(
        guideText,
        innerX + gPadL,
        y + 0.4,
        gW,
        7.6,
        "bold",
        INK,
        { maxLines: 2 },
      );
      let drawn2 = 0;
      if (y + drawn1 + 3.5 < citeY - minObsH - 2.5) {
        drawn2 = text.drawParagraph(
          warnText,
          innerX + gPadL,
          y + drawn1 + 1.0,
          gW,
          7.2,
          "normal",
          INK_SOFT,
          { maxLines: 2 },
        );
      }
      y += Math.max(boxH, drawn1 + drawn2 + 1.5) + 3.2;
    }

    // Anchor field observations directly below guidance (never leaving a giant empty void)
    const obsTopY = Math.min(y, citeY - minObsH - 2.2);

    // ─── 7. STRUCTURED FIELD OBSERVATIONS + QR CODE ───
    pdf
      .setDrawColor(...RULE)
      .setLineWidth(0.25)
      .line(innerX, obsTopY, innerX + innerW, obsTopY);

    const obsX = innerX;
    const obsW = hasQr ? innerW - qrZoneW - 3.5 : innerW;
    let oy = obsTopY + 2.6;

    text.drawLine(L.observations.toUpperCase(), obsX, oy, obsW, 7.2, "bold", INK);
    oy += 4.8;

    // Structured fill-in fields row: Date | Inspector | Retest (µg/L)
    const f1W = obsW * 0.28;
    const f2W = obsW * 0.39;
    const f3W = obsW - f1W - f2W - 5;
    const fields: [string, number, number][] = [
      [L.retestDate, obsX, f1W],
      [L.inspector, obsX + f1W + 2.5, f2W],
      [L.newResult, obsX + f1W + f2W + 5, f3W],
    ];
    for (const [lbl, fx, fw] of fields) {
      const lw = Math.min(fw * 0.65, text.measureLineWidthMm(`${lbl}:`, 7.0, "normal") + 1.4);
      text.drawLine(`${lbl}:`, fx, oy, lw + 1, 7.0, "normal", MUTED);
      pdf
        .setDrawColor(...RULE_DARK)
        .setLineWidth(0.2)
        .line(fx + lw, oy + 2.9, fx + fw, oy + 2.9);
    }
    oy += 5.8;

    // Checkbox row: Access options + Method options
    let cx = obsX;
    const accessLblW = text.measureLineWidthMm(`${L.access}:`, 7.0, "bold") + 2.0;
    text.drawLine(`${L.access}:`, cx, oy, accessLblW + 1, 7.0, "bold", MUTED);
    cx += accessLblW;
    const checkItems = [
      L.accessShared,
      L.accessRestricted,
      L.accessClosed,
      L.methodKit,
      L.methodLab,
    ];
    for (let ci = 0; ci < checkItems.length; ci++) {
      const item = checkItems[ci];
      const itemW = text.measureLineWidthMm(item, 6.9, "normal") + 5.2;
      if (cx + itemW > obsX + obsW) break;
      if (ci === 3 && cx + 2 < obsX + obsW) {
        pdf
          .setDrawColor(...RULE)
          .setLineWidth(0.2)
          .line(cx - 0.8, oy + 0.1, cx - 0.8, oy + 2.8);
        cx += 1.6;
      }
      drawCheckbox(pdf, cx, oy + 0.35, 2.3);
      text.drawLine(item, cx + 3.4, oy, itemW, 6.9, "normal", INK_SOFT);
      cx += itemW + 1.4;
    }
    oy += 6.2;

    // Generous pen-writable ruled note lines filling remaining card space
    const notesLblW = text.measureLineWidthMm(`${L.notes}:`, 7.0, "normal") + 1.6;
    text.drawLine(`${L.notes}:`, obsX, oy, notesLblW + 1, 7.0, "normal", MUTED);
    pdf
      .setDrawColor(...RULE_DARK)
      .setLineWidth(0.2)
      .line(obsX + notesLblW, oy + 2.9, obsX + obsW, oy + 2.9);

    const lineStep = 6.8;
    const remainingObsH = citeY - 3.0 - (oy + 2.9);
    const extraLines = Math.min(compact ? 10 : 4, Math.max(1, Math.floor(remainingObsH / lineStep)));
    for (let li = 1; li <= extraLines; li++) {
      const ly = oy + 2.9 + li * lineStep;
      if (ly < citeY - 2.6) {
        pdf
          .setDrawColor(...RULE_DARK)
          .setLineWidth(0.2)
          .line(obsX, ly, obsX + obsW, ly);
      }
    }

    // QR Code block (clean framed module + caption)
    if (c.url) {
      const qrBoxX = innerX + innerW - qrZoneW;
      const qrImgX = qrBoxX + (qrZoneW - qrSize) / 2;
      const qrImgY = obsTopY + 2.2;
      const qr = await QRCode.toDataURL(c.url, {
        width: 320,
        margin: 2,
        errorCorrectionLevel: "M",
        color: { dark: "#161615", light: "#ffffff" },
      });
      pdf
        .setDrawColor(...RULE)
        .setLineWidth(0.2)
        .roundedRect(qrImgX - 0.8, qrImgY - 0.8, qrSize + 1.6, qrSize + 1.6, 0.8, 0.8, "S");
      pdf.addImage(qr, "PNG", qrImgX, qrImgY, qrSize, qrSize);
      text.drawLine(
        L.scanRecord,
        qrBoxX,
        qrImgY + qrSize + 1.6,
        qrZoneW,
        6.1,
        "bold",
        INK_SOFT,
        "center",
      );
      const shortPath = c.url.replace(/^https?:\/\/[^/]+/, "");
      text.drawLine(
        shortPath.length > 28 ? `${shortPath.slice(0, 27)}…` : shortPath,
        qrBoxX,
        qrImgY + qrSize + 4.3,
        qrZoneW,
        5.5,
        "normal",
        MUTED,
        "center",
      );
    }

    // ─── 8. PROVENANCE & LICENSE FOOTER ───
    pdf
      .setDrawColor(...RULE)
      .setLineWidth(0.15)
      .line(innerX, citeY - 1.4, innerX + innerW, citeY - 1.4);
    text.drawParagraph(citeText, innerX, citeY, innerW, 6.4, "normal", MUTED, {
      maxLines: 2,
    });

    if (i % 4 === 0 || i === cards.length - 1) {
      options.onProgress?.(i + 1, cards.length);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  return pdf;
}

export async function downloadCardPdf(options: CardPdfOptions) {
  const pdf = await buildCardPdf(options);
  pdf.save(options.filename);
}
