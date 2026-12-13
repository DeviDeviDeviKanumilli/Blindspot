import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { getManifest } from "workbox-build";
import { checkRelease } from "../scripts/check-release.mjs";
import { REQUIRED_LAZY_DATASET_PREFIXES } from "../src/engine/offlineCache.ts";

const WORKBOX_MAX_FILE_SIZE = 8_000_000;
const HASHED_ASSET_PATH = /^assets\//;

async function createReleaseFixture() {
  const dist = await mkdtemp(path.join(os.tmpdir(), "aquifer-release-"));
  const files = new Map([
    [
      "index.html",
      '<!doctype html><script type="module" src="/assets/index-a1b2c3d4.js"></script><link rel="stylesheet" href="/assets/index-e5f6a7b8.css">',
    ],
    ["assets/index-a1b2c3d4.js", "export {};"],
    ["assets/index-e5f6a7b8.css", "body { color: black; }"],
    ["assets/pdf-a1b2c3d4.js", "export {};"],
    ["assets/pdf.worker.min-a1b2c3d4.js", "export {};"],
    ["assets/pdf.worker.min-e5f6a7b8.mjs", "export {};"],
    ["ocr/worker.min.js", "worker();"],
    ["ocr/tesseract-core-lstm.wasm.js", "core();"],
    ["ocr/eng.traineddata.gz", "model"],
    ["fonts/bengali.woff2", "bengali font"],
    ["fonts/devanagari.woff2", "devanagari font"],
  ]);
  for (const [index, prefix] of REQUIRED_LAZY_DATASET_PREFIXES.entries()) {
    const extension = index === 0 ? "json" : "js";
    files.set(`assets/${prefix}-fixture${index}.${extension}`, "chunk");
  }

  for (const [relative, contents] of files) {
    const target = path.join(dist, relative);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, contents);
  }

  const { manifestEntries } = await getManifest({
    globDirectory: dist,
    globPatterns: ["**/*"],
    maximumFileSizeToCacheInBytes: WORKBOX_MAX_FILE_SIZE,
    dontCacheBustURLsMatching: HASHED_ASSET_PATH,
  });
  await writeFile(
    path.join(dist, "sw.js"),
    `self.workbox.precaching.precacheAndRoute(${JSON.stringify(manifestEntries)});`,
  );
  return dist;
}

test("release smoke check accepts a current Workbox manifest fixture", async (t) => {
  const dist = await createReleaseFixture();
  t.after(() => rm(dist, { recursive: true, force: true }));

  const result = await checkRelease(dist);

  assert.deepEqual(result.errors, []);
  assert.equal(result.requiredDatasetCount, REQUIRED_LAZY_DATASET_PREFIXES.length);
});

test("release smoke check rejects a stale revision for a same-name static asset", async (t) => {
  const dist = await createReleaseFixture();
  t.after(() => rm(dist, { recursive: true, force: true }));
  await writeFile(path.join(dist, "fonts/bengali.woff2"), "changed font bytes");

  const result = await checkRelease(dist);

  assert.ok(
    result.errors.includes(
      "Workbox precache entry has a stale revision: fonts/bengali.woff2",
    ),
    result.errors.join("\n"),
  );
});
