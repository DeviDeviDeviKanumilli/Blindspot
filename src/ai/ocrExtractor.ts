import { createWorker } from "tesseract.js";
export async function extractText(file: File) {
  const base = location.origin + "/ocr";
  const worker = await createWorker("eng", 1, {
    workerPath: base + "/worker.min.js",
    corePath: base + "/tesseract-core-lstm.wasm.js",
    langPath: base,
  });
  try {
    const { data } = await worker.recognize(file);
    return { text: data.text, confidence: data.confidence };
  } finally {
    await worker.terminate();
  }
}
