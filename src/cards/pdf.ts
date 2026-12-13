import { jsPDF } from "jspdf";
import QRCode from "qrcode";
import { MAX_PDF_CARDS, classificationLabel, type FieldCard } from "./model.ts";

// Bound memory on phones. The workspace exposes every batch in the selection.

type Labels = {
  title: string;
  well: string;
  level: string;
  date: string;
  warning: string;
};
type Options = {
  cards: readonly FieldCard[];
  paper: "A4" | "Letter" | "A5";
  threshold: number;
  filename: string;
  labels: Labels;
  draft: boolean;
  onProgress?: (done: number, total: number) => void;
};

function content(c: FieldCard, { labels: t, draft, threshold }: Options) {
  return [
    [t.title + "  /  " + c.id, 13],
    [c.evidenceLabel + "  ·  " + c.datasetName, 9],
    [[c.place, c.detail].filter(Boolean).join(" · "), 8],
    [
      t.well +
        ": " +
        c.externalId +
        "    /    " +
        t.date +
        ": " +
        (c.date || "Unavailable"),
      9,
    ],
    [
      t.level +
        ": " +
        c.reading +
        "    /    " +
        classificationLabel(c.classification) +
        " (" +
        threshold +
        " µg/L)",
      10,
    ],
    [
      "Coordinates: " +
        (c.latitude == null || c.longitude == null
          ? "Unavailable"
          : c.latitude.toFixed(5) + ", " + c.longitude.toFixed(5)) +
        (c.coordinateNote ? " · " + c.coordinateNote : ""),
      8,
    ],
    ["Verification: " + c.verification, 11],
    [c.retest, 10],
    [c.warning, 8],
    ...(draft
      ? [
          ["Unreviewed translation · Native-speaker review required.", 9],
          [t.warning, 8],
        ]
      : []),
    [[c.provenance, c.license].filter(Boolean).join(" · "), 7],
  ] as [string, number][];
}

// Helvetica keeps ordinary text searchable. Browser shaping preserves Indic scripts.
function layout(pdf: jsPDF, card: FieldCard, options: Options, width: number) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  const commands: ((x: number, y: number) => void)[] = [];
  let offset = 0;
  for (const [text, pt] of content(card, options)) {
    if (!text) continue;
    const weight = pt >= 9 ? "bold" : "normal";
    const unicode = /[^\x20-\xff–—’]/.test(text);
    const font = weight + " " + pt * 4 + "px Field, Bn, Hi, sans-serif";
    ctx.font = font;
    pdf.setFont("helvetica", weight).setFontSize(pt);
    const mm = 25.4 / 288;
    const lines: string[] = [];
    if (unicode) {
      let line = "";
      for (const word of text.split(/\s+/)) {
        const next = line ? line + " " + word : word;
        if (line && ctx.measureText(next).width * mm > width) {
          lines.push(line);
          line = word;
        } else line = next;
      }
      lines.push(line);
    } else lines.push(...pdf.splitTextToSize(text, width));
    const step = pt * (unicode ? 0.57 : 0.44);
    const top = offset;
    commands.push((x, y) => {
      pdf.setFont("helvetica", weight).setFontSize(pt);
      lines.forEach((line, i) => {
        const base = y + top + i * step;
        if (!unicode) {
          pdf.text(line, x, base + step * 0.8);
          return;
        }
        canvas.width = Math.ceil(width / mm);
        canvas.height = Math.ceil(step / mm);
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.font = font;
        ctx.fillStyle = "#111";
        ctx.fillText(line, 0, canvas.height * 0.72, canvas.width);
        pdf.addImage(canvas, "PNG", x, base, width, step);
      });
    });
    offset += lines.length * step + 1.4;
  }
  return {
    height: offset,
    draw: (x: number, y: number) => commands.forEach((fn) => fn(x, y)),
  };
}

export async function downloadCardPdf(options: Options) {
  const { cards, paper } = options;
  if (!cards.length || cards.length > MAX_PDF_CARDS)
    throw Error("Choose one PDF batch.");
  if (new Set(cards.map((c) => c.dataScope)).size !== 1)
    throw Error("Export one evidence group at a time.");
  await Promise.all(
    ["Field", "Bn", "Hi"].map((font) => document.fonts.load("16px " + font)),
  );
  const pdf = new jsPDF({
    unit: "mm",
    format: paper.toLowerCase(),
    compress: true,
  });
  const w = pdf.internal.pageSize.getWidth() - 16,
    h = pdf.internal.pageSize.getHeight() - 16;
  const half = paper === "A5" ? h : (h - 4) / 2;
  let used = 0;
  for (const [i, c] of cards.entries()) {
    const block = layout(pdf, c, options, w - 12);
    const height = block.height + 36 > half ? h : half;
    if (block.height + 36 > h)
      throw Error(
        "Record " +
          c.id +
          " exceeds a full sheet. Use CSV for the complete text.",
      );
    if (used + height > h + 0.01) {
      pdf.addPage();
      used = 0;
    }
    const y = 8 + used;
    pdf.setDrawColor(125).setLineWidth(0.2).rect(8, y, w, height);
    block.draw(14, y + 5);
    const right = 8 + w - 6;
    if (c.url) {
      const qr = await QRCode.toDataURL(c.url, {
        width: 256,
        margin: 4,
        errorCorrectionLevel: "M",
      });
      pdf.addImage(qr, "PNG", right - 24, y + height - 28, 24, 24);
    }
    pdf
      .setFont("helvetica", "bold")
      .setFontSize(8)
      .text("Field observations", 14, y + height - 23);
    for (const dy of [17, 11, 5])
      pdf.line(14, y + height - dy, right - (c.url ? 28 : 0), y + height - dy);
    used += height + 4;
    if (i % 4 === 0 || i === cards.length - 1) {
      options.onProgress?.(i + 1, cards.length);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
  pdf.save(options.filename);
}
