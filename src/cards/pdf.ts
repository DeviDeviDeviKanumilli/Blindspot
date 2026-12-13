import { jsPDF } from "jspdf";
import QRCode from "qrcode";
import { MAX_PDF_CARDS, type FieldCard } from "./model.ts";
import { getStructuralLabels, type CardLang } from "./labels.ts";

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

// Characters supported directly by jsPDF's built-in WinAnsi Helvetica encoding.
const NEEDS_CANVAS_RE =
  /[^\x20-\x7e\xA0-\xFF\u2013\u2014\u2018\u2019\u201C\u201D\u2026]/;

const INK = [22, 22, 21] as const;
const SOFT = [58, 64, 70] as const;
const MUTED = [92, 100, 108] as const;
const RULE = [210, 216, 222] as const;
const FRAME = [42, 46, 50] as const;
const TINT = [245, 247, 248] as const;
const WHITE = [255, 255, 255] as const;

type RGB = readonly [number, number, number];
type Align = "left" | "center" | "right";

function rgbHex([r, g, b]: RGB): string {
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

function inferLang(options: CardPdfOptions): CardLang {
  if (options.lang) return options.lang;
  const sample = `${options.labels.title} ${options.labels.well} ${options.labels.warning}`;
  if (/[\u0980-\u09FF]/.test(sample)) return "bn";
  if (/[\u0900-\u097F]/.test(sample)) return "hi";
  return "en";
}

function createTextRenderer(pdf: jsPDF) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  // 300 DPI rasterization keeps Bengali and Devanagari conjuncts and vowel marks crisp.
  const pxPerMm = 300 / 25.4;
  const ptToPx = (pt: number) => (pt * 25.4 * pxPerMm) / 72;

  function canvasFont(pt: number, weight: "normal" | "bold"): string {
    return `${weight === "bold" ? "700" : "500"} ${ptToPx(pt).toFixed(2)}px Field, Bn, Hi, Manrope, sans-serif`;
  }

  function lineStepMm(pt: number, unicode: boolean): number {
    return pt * (unicode ? 0.54 : 0.43);
  }

  function measureWidthMm(
    text: string,
    pt: number,
    weight: "normal" | "bold",
  ): number {
    if (!text) return 0;
    if (!NEEDS_CANVAS_RE.test(text)) {
      pdf.setFont("helvetica", weight).setFontSize(pt);
      return pdf.getTextWidth(text);
    }
    ctx.font = canvasFont(pt, weight);
    return ctx.measureText(text).width / pxPerMm;
  }

  function wrap(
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
      let current = "";
      for (const word of text.split(" ")) {
        const next = current ? `${current} ${word}` : word;
        if (ctx.measureText(next).width <= maxPx) {
          current = next;
        } else {
          if (current) lines.push(current);
          if (ctx.measureText(word).width <= maxPx) {
            current = word;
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
      }
      if (current) lines.push(current);
    }

    if (maxLines && lines.length > maxLines) {
      lines = lines.slice(0, maxLines);
      const tail = lines[maxLines - 1];
      lines[maxLines - 1] =
        tail.length > 3 ? `${tail.slice(0, tail.length - 1)}…` : tail;
    }
    return { lines, unicode };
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
    const step = lineStepMm(pt, unicode);
    if (!line) return step;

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
      return step;
    }

    const font = canvasFont(pt, weight);
    ctx.font = font;
    const metrics = ctx.measureText(line);
    const fontPx = ptToPx(pt);
    const ascent = Math.max(
      metrics.actualBoundingBoxAscent || fontPx * 0.88,
      fontPx * 0.88,
    );
    const descent = Math.max(
      metrics.actualBoundingBoxDescent || fontPx * 0.36,
      fontPx * 0.36,
    );
    const padTop = fontPx * 0.16;
    const padBottom = fontPx * 0.18;
    const padSide = fontPx * 0.08;
    const canvasW = Math.max(
      2,
      Math.min(
        Math.ceil(metrics.width + padSide * 2),
        Math.ceil(maxWidthMm * pxPerMm),
      ),
    );
    const canvasH = Math.max(
      2,
      Math.ceil(ascent + descent + padTop + padBottom),
    );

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
    return Math.max(step, imgH * 0.92);
  }

  function drawParagraph(
    text: string,
    x: number,
    yTop: number,
    maxWidthMm: number,
    pt: number,
    weight: "normal" | "bold",
    color: RGB,
    opts?: { maxLines?: number; align?: Align },
  ): number {
    const { lines, unicode } = wrap(
      text,
      maxWidthMm,
      pt,
      weight,
      opts?.maxLines,
    );
    if (!lines.length) return 0;
    const step = lineStepMm(pt, unicode);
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
    const { lines, unicode } = wrap(text, maxWidthMm, pt, weight, maxLines);
    return lines.length * lineStepMm(pt, unicode);
  }

  return {
    drawLine,
    drawParagraph,
    measureParagraphHeight,
    measureWidthMm,
  };
}

export async function buildCardPdf(options: CardPdfOptions): Promise<jsPDF> {
  const { cards, paper, threshold, labels, draft } = options;
  if (!cards.length || cards.length > MAX_PDF_CARDS) {
    throw Error("Choose one PDF batch.");
  }
  if (new Set(cards.map((c) => c.dataScope)).size !== 1) {
    throw Error("Export one evidence group at a time.");
  }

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
  const L = getStructuralLabels(lang);
  const compact = paper === "A5";
  const perPage = compact ? 1 : 2;
  const totalPages = Math.ceil(cards.length / perPage);

  const pdf = new jsPDF({
    unit: "mm",
    format: paper.toLowerCase(),
    compress: true,
  });
  const text = createTextRenderer(pdf);

  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const marginX = compact ? 8.5 : 10;
  const marginTop = compact ? 8.5 : 9;
  const footerH = 6.5;
  const cutGap = compact ? 0 : 6.5;
  const cardW = pageW - marginX * 2;
  const usableH = pageH - marginTop * 2 - footerH;
  const slotH = compact ? usableH : (usableH - cutGap) / 2;

  function drawPageFooter(pageNum: number) {
    const fy = pageH - 4.8;
    pdf
      .setDrawColor(...RULE)
      .setLineWidth(0.15)
      .line(marginX, fy - 2.3, pageW - marginX, fy - 2.3);
    text.drawLine(
      `Aquifer · ${L.threshold} ${threshold} µg/L`,
      marginX,
      fy - 1.3,
      cardW * 0.68,
      6.8,
      "normal",
      MUTED,
      "left",
    );
    text.drawLine(
      L.pageOf(pageNum, totalPages),
      marginX + cardW * 0.68,
      fy - 1.3,
      cardW * 0.32,
      6.8,
      "normal",
      MUTED,
      "right",
    );
  }

  function drawCutLine(cutY: number) {
    pdf.setDrawColor(162, 168, 174).setLineWidth(0.2);
    pdf.setLineDashPattern([1.6, 1.4], 0);
    pdf.line(marginX, cutY, pageW - marginX, cutY);
    pdf.setLineDashPattern([], 0);
    const labelW = Math.min(36, text.measureWidthMm(L.cutLine, 6.2, "normal") + 5);
    const cx = pageW / 2 - labelW / 2;
    pdf.setFillColor(...WHITE).rect(cx, cutY - 1.6, labelW, 3.2, "F");
    text.drawLine(
      L.cutLine,
      cx,
      cutY - 1.05,
      labelW,
      6.2,
      "normal",
      MUTED,
      "center",
    );
  }

  for (let i = 0; i < cards.length; i++) {
    const c = cards[i];
    const slot = i % perPage;
    const pageNum = Math.floor(i / perPage) + 1;
    if (i > 0 && slot === 0) pdf.addPage();
    if (slot === 0) drawPageFooter(pageNum);
    else if (!compact) drawCutLine(marginTop + slotH + cutGap / 2);

    const cardX = marginX;
    const cardY = marginTop + slot * (slotH + cutGap);
    const padX = compact ? 4.8 : 5.5;
    const innerX = cardX + padX;
    const innerW = cardW - padX * 2;

    pdf
      .setFillColor(...WHITE)
      .setDrawColor(...FRAME)
      .setLineWidth(0.3)
      .roundedRect(cardX, cardY, cardW, slotH, 1.0, 1.0, "FD");

    let y = cardY + 4.0;

    // 1. Draft translation notice (only when non-English or machine draft)
    if (draft) {
      const bH = 5.2;
      pdf
        .setFillColor(...TINT)
        .setDrawColor(...FRAME)
        .setLineWidth(0.22)
        .rect(innerX, y, innerW, bH, "FD");
      text.drawLine(
        L.draftNotice,
        innerX + 2,
        y + (lang === "en" ? 1.1 : 0.65),
        innerW - 4,
        6.9,
        "bold",
        INK,
        "center",
      );
      y += bH + 2.4;
    }

    // 2. Header row: Evidence kicker + Title/ID on left, classification pill on right
    const clsText = `${L.classification[c.classification]} (${threshold} µg/L)`;
    const clsPt = lang === "en" ? 7.2 : 7.4;
    const clsW = Math.min(
      compact ? 48 : 58,
      Math.max(36, text.measureWidthMm(clsText, clsPt, "bold") + 6.0),
    );
    const clsX = innerX + innerW - clsW;
    const headerLeftW = clsX - innerX - 3.5;

    const kicker = `${c.evidenceLabel} · ${c.datasetName}`;
    const kh = text.drawParagraph(kicker, innerX, y, headerLeftW, 7.0, "bold", MUTED, {
      maxLines: 1,
    });
    const th = text.drawParagraph(
      `${labels.title} · ${c.id}`,
      innerX,
      y + kh + 0.6,
      headerLeftW,
      compact ? 11.5 : 12.5,
      "bold",
      INK,
      { maxLines: 1 },
    );
    const placeLine = [c.place, c.detail].filter(Boolean).join(" · ");
    const ph = placeLine
      ? text.drawParagraph(
          placeLine,
          innerX,
          y + kh + th + 0.8,
          headerLeftW,
          7.6,
          "normal",
          SOFT,
          { maxLines: 1 },
        )
      : 0;

    // Classification badge (distinguishable in monochrome print)
    const pillH = 5.8;
    const pillY = y + 0.4;
    if (c.classification === "exceeds") {
      pdf.setFillColor(...INK).roundedRect(clsX, pillY, clsW, pillH, 0.8, 0.8, "F");
      text.drawLine(
        clsText,
        clsX + 1.5,
        pillY + (lang === "en" ? 1.3 : 0.8),
        clsW - 3,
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
        .roundedRect(clsX, pillY, clsW, pillH, 0.8, 0.8, "FD");
      text.drawLine(
        clsText,
        clsX + 1.5,
        pillY + (lang === "en" ? 1.3 : 0.8),
        clsW - 3,
        clsPt,
        "bold",
        INK,
        "center",
      );
    } else {
      pdf
        .setFillColor(...WHITE)
        .setDrawColor(...FRAME)
        .setLineWidth(0.3);
      pdf.setLineDashPattern([1.2, 1.0], 0);
      pdf.roundedRect(clsX, pillY, clsW, pillH, 0.8, 0.8, "FD");
      pdf.setLineDashPattern([], 0);
      text.drawLine(
        clsText,
        clsX + 1.5,
        pillY + (lang === "en" ? 1.3 : 0.8),
        clsW - 3,
        clsPt,
        "bold",
        INK,
        "center",
      );
    }

    y += Math.max(kh + th + ph + 1.2, pillH + 1.4) + 1.6;
    pdf.setDrawColor(...FRAME).setLineWidth(0.3).line(innerX, y, innerX + innerW, y);
    y += 2.6;

    // 3. Structured two-column evidence table
    const colGap = 5.5;
    const colW = (innerW - colGap) / 2;
    const col2X = innerX + colW + colGap;

    // Row 1: Arsenic reading (prominent) | Well ID & Test date
    const lblH = 3.2;
    text.drawLine(labels.level, innerX, y, colW, 6.8, "bold", MUTED);
    text.drawLine(labels.well, col2X, y, colW, 6.8, "bold", MUTED);
    const readingPt = c.reading.length > 20 ? 10.5 : compact ? 13.5 : 14.5;
    const rH = text.drawParagraph(
      c.reading,
      innerX,
      y + lblH,
      colW,
      readingPt,
      "bold",
      INK,
      { maxLines: 1 },
    );
    const wH = text.drawParagraph(
      c.externalId,
      col2X,
      y + lblH + 0.6,
      colW,
      9.0,
      "bold",
      INK,
      { maxLines: 2 },
    );
    y += lblH + Math.max(rH, wH + 0.6) + 1.6;

    pdf.setDrawColor(...RULE).setLineWidth(0.15).line(innerX, y, innerX + innerW, y);
    y += 1.6;

    // Row 2: Test date | Coordinates
    const coordBase =
      c.latitude == null || c.longitude == null
        ? L.unavailable
        : `${c.latitude.toFixed(5)}, ${c.longitude.toFixed(5)}`;
    const coordVal = c.coordinateNote ? `${coordBase} · ${c.coordinateNote}` : coordBase;
    text.drawLine(labels.date, innerX, y, colW, 6.8, "bold", MUTED);
    text.drawLine(L.coordinates, col2X, y, colW, 6.8, "bold", MUTED);
    const dH = text.drawParagraph(
      c.date || L.unavailable,
      innerX,
      y + lblH,
      colW,
      8.2,
      "bold",
      INK,
      { maxLines: 1 },
    );
    const cH = text.drawParagraph(
      coordVal,
      col2X,
      y + lblH,
      colW,
      7.7,
      "normal",
      SOFT,
      { maxLines: 2 },
    );
    y += lblH + Math.max(dH, cH) + 1.5;

    pdf.setDrawColor(...RULE).setLineWidth(0.15).line(innerX, y, innerX + innerW, y);
    y += 1.6;

    // Row 3: Verification status (full width, authoritative English preserved)
    text.drawLine(L.verification, innerX, y, innerW, 6.8, "bold", MUTED);
    const vH = text.drawParagraph(
      c.verification,
      innerX,
      y + lblH,
      innerW,
      8.3,
      "bold",
      INK,
      { maxLines: 2 },
    );
    y += lblH + vH + 2.2;

    // 4. Bottom anchors: Provenance footer + Field observations + QR code
    const citeText = [c.provenance, c.license].filter(Boolean).join(" · ");
    const citeMaxLines = compact ? 3 : 2;
    const citeH = Math.max(
      3.5,
      text.measureParagraphHeight(citeText, innerW, 6.4, "normal", citeMaxLines),
    );
    const citeY = cardY + slotH - 2.4 - citeH;

    const hasQr = Boolean(c.url);
    const qrSize = compact ? 19.5 : 21;
    const qrZoneW = hasQr ? qrSize + 6.5 : 0;
    const obsH = hasQr ? qrSize + 9.5 : compact ? 36 : 31;
    const obsTopY = citeY - obsH - 2.4;

    // 5. Guidance & qualification note (fits cleanly between facts and observations)
    const availGuidH = obsTopY - y - 2.0;
    if (availGuidH >= 8) {
      const padL = 2.8;
      const gW = innerW - padL - 1;
      const retestH = text.measureParagraphHeight(c.retest, gW, 7.6, "normal", 3);
      const warnText = draft ? labels.warning : c.warning;
      const warnH = text.measureParagraphHeight(warnText, gW, 7.4, "bold", 2);
      const barH = Math.min(availGuidH, retestH + warnH + 2.4);

      pdf.setFillColor(...FRAME).rect(innerX, y, 0.8, barH, "F");
      const drawnWarn = text.drawParagraph(
        warnText,
        innerX + padL,
        y + 0.3,
        gW,
        7.4,
        "bold",
        INK,
        { maxLines: 2 },
      );
      if (y + drawnWarn + 3.2 < obsTopY) {
        text.drawParagraph(
          c.retest,
          innerX + padL,
          y + drawnWarn + 1.0,
          gW,
          7.5,
          "normal",
          SOFT,
          { maxLines: 3 },
        );
      }
    }

    // 6. Field observations & QR block
    pdf
      .setDrawColor(...RULE)
      .setLineWidth(0.22)
      .line(innerX, obsTopY, innerX + innerW, obsTopY);

    const obsW = hasQr ? innerW - qrZoneW - 3.5 : innerW;
    let oy = obsTopY + 2.2;
    text.drawLine(L.observations, innerX, oy, obsW, 7.6, "bold", INK);
    oy += 4.6;

    // Compact structured field-entry row: Date | Retest (µg/L) | Inspector
    const f1W = obsW * 0.28;
    const f2W = obsW * 0.34;
    const f3W = obsW - f1W - f2W - 5;
    const entryFields: [string, number, number][] = [
      [L.retestDate, innerX, f1W],
      [L.retestReading, innerX + f1W + 2.5, f2W],
      [L.inspector, innerX + f1W + f2W + 5, f3W],
    ];
    for (const [lbl, fx, fw] of entryFields) {
      const lw = Math.min(fw * 0.65, text.measureWidthMm(`${lbl}:`, 6.9, "normal") + 1.4);
      text.drawLine(`${lbl}:`, fx, oy, lw + 1, 6.9, "normal", MUTED);
      pdf
        .setDrawColor(...FRAME)
        .setLineWidth(0.2)
        .line(fx + lw, oy + 2.8, fx + fw, oy + 2.8);
    }
    oy += 5.4;

    // Ruled handwritten observation lines
    const remainingH = citeY - 2.4 - oy;
    const lineCount = Math.min(compact ? 4 : 3, Math.max(2, Math.floor(remainingH / 5.4)));
    for (let li = 0; li < lineCount; li++) {
      const ly = oy + 2.8 + li * 5.6;
      if (ly < citeY - 2.0) {
        pdf
          .setDrawColor(...FRAME)
          .setLineWidth(0.2)
          .line(innerX, ly, innerX + obsW, ly);
      }
    }

    if (c.url) {
      const qrBoxX = innerX + innerW - qrZoneW;
      const qrImgX = qrBoxX + (qrZoneW - qrSize) / 2;
      const qrImgY = obsTopY + 2.2;
      const qr = await QRCode.toDataURL(c.url, {
        width: 288,
        margin: 2,
        errorCorrectionLevel: "M",
        color: { dark: "#161615", light: "#ffffff" },
      });
      pdf
        .setDrawColor(...RULE)
        .setLineWidth(0.2)
        .roundedRect(qrImgX - 0.7, qrImgY - 0.7, qrSize + 1.4, qrSize + 1.4, 0.6, 0.6, "S");
      pdf.addImage(qr, "PNG", qrImgX, qrImgY, qrSize, qrSize);
      text.drawLine(
        L.openRecord,
        qrBoxX,
        qrImgY + qrSize + 1.4,
        qrZoneW,
        6.0,
        "bold",
        SOFT,
        "center",
      );
      const shortPath = c.url.replace(/^https?:\/\/[^/]+/, "");
      text.drawLine(
        shortPath.length > 26 ? `${shortPath.slice(0, 25)}…` : shortPath,
        qrBoxX,
        qrImgY + qrSize + 4.1,
        qrZoneW,
        5.5,
        "normal",
        MUTED,
        "center",
      );
    }

    // 7. Provenance & license footer
    pdf
      .setDrawColor(...RULE)
      .setLineWidth(0.15)
      .line(innerX, citeY - 1.3, innerX + innerW, citeY - 1.3);
    text.drawParagraph(citeText, innerX, citeY, innerW, 6.4, "normal", MUTED, {
      maxLines: citeMaxLines,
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
