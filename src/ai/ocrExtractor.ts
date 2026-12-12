import { createWorker } from "tesseract.js";
async function pageImage(file: File) {
  const pdf = await import("pdfjs-dist");
  pdf.GlobalWorkerOptions.workerSrc = (
    await import("pdfjs-dist/build/pdf.worker.min.mjs?url")
  ).default;
  const task = pdf.getDocument({ data: await file.arrayBuffer() });
  try {
    const doc = await task.promise;
    if (doc.numPages !== 1)
      throw Error(
        "Choose a single-page PDF. Review each lab sheet separately.",
      );
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({
      scale: Math.min(3, 3000 / Math.max(base.width, base.height)),
    });
    const canvas = document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvas, viewport }).promise;
    return canvas;
  } finally {
    await task.destroy();
  }
}
export async function extractText(file: File) {
  const source =
    file.type === "application/pdf" || /\.pdf$/i.test(file.name)
      ? await pageImage(file)
      : file;
  const base = location.origin + "/ocr";
  const worker = await createWorker("eng", 1, {
    workerPath: base + "/worker.min.js",
    corePath: base + "/tesseract-core-lstm.wasm.js",
    langPath: base,
  });
  try {
    const { data } = await worker.recognize(
      source,
      {},
      { text: true, blocks: true },
    );
    const words = (data.blocks ?? []).flatMap((b) =>
      b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words)),
    );
    return {
      text: data.text,
      confidence: data.confidence,
      words: words.map((w) => ({
        text: w.text,
        confidence: Math.round(w.confidence),
      })),
    };
  } finally {
    await worker.terminate();
  }
}
