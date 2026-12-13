#!/usr/bin/env node

import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";
import { getManifest } from "workbox-build";
import {
  evaluateOfflineCacheEntries,
  REQUIRED_LAZY_DATASET_PREFIXES,
} from "../src/engine/offlineCache.ts";

const scriptPath = fileURLToPath(import.meta.url);
const repoRoot = path.resolve(path.dirname(scriptPath), "..");
const PRECACHE_ASSET_EXTENSIONS = new Set([".js", ".mjs", ".css", ".json"]);
const OFFLINE_DATASET_EXTENSIONS = new Set([".csv", ".md", ".txt"]);
const WORKBOX_MAX_FILE_SIZE = 8_000_000;
const HASHED_ASSET_PATH = /^assets\//;

function readPrecacheEntries(serviceWorkerText) {
  const source = ts.createSourceFile(
    "sw.js",
    serviceWorkerText,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS,
  );
  if (source.parseDiagnostics.length > 0) {
    const firstDiagnostic = source.parseDiagnostics[0];
    throw new Error(
      `Could not parse dist/sw.js: ${ts.flattenDiagnosticMessageText(firstDiagnostic.messageText, " ")}`,
    );
  }

  let entries;
  let invalidManifest = false;
  function visit(node) {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "precacheAndRoute"
    ) {
      if (entries) {
        invalidManifest = true;
      } else {
        const manifest = node.arguments[0];
        if (!manifest || !ts.isArrayLiteralExpression(manifest)) {
          invalidManifest = true;
        } else {
          entries = manifest.elements.map((entry) => {
            if (!ts.isObjectLiteralExpression(entry)) return undefined;
            const propertyFor = (name) => entry.properties.find(
              (property) =>
                ts.isPropertyAssignment(property) &&
                (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) &&
                property.name.text === name,
            );
            const urlProperty = propertyFor("url");
            const revisionProperty = propertyFor("revision");
            if (
              !urlProperty ||
              !ts.isPropertyAssignment(urlProperty) ||
              (!ts.isStringLiteral(urlProperty.initializer) &&
                !ts.isNoSubstitutionTemplateLiteral(urlProperty.initializer)) ||
              !revisionProperty ||
              !ts.isPropertyAssignment(revisionProperty)
            ) {
              return undefined;
            }
            const revision = revisionProperty.initializer;
            if (
              !ts.isStringLiteral(revision) &&
              !ts.isNoSubstitutionTemplateLiteral(revision) &&
              revision.kind !== ts.SyntaxKind.NullKeyword
            ) {
              return undefined;
            }
            return {
              url: urlProperty.initializer.text,
              revision: revision.kind === ts.SyntaxKind.NullKeyword ? null : revision.text,
            };
          });
          if (entries.some((entry) => !entry)) invalidManifest = true;
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);

  if (!entries || entries.length === 0 || invalidManifest) {
    throw new Error("Workbox precache manifest in dist/sw.js contains no valid entries");
  }
  return entries;
}

async function walkFiles(root, relative = "") {
  const directory = path.join(root, relative);
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const childRelative = path.join(relative, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walkFiles(root, childRelative)));
    } else if (entry.isFile()) {
      files.push(childRelative.split(path.sep).join("/"));
    }
  }
  return files;
}

function urlToRelativePath(rawUrl) {
  let url;
  try {
    url = new URL(rawUrl, "https://release-check.local/");
  } catch {
    return { error: `invalid URL ${JSON.stringify(rawUrl)}` };
  }
  if (url.origin !== "https://release-check.local") {
    return { error: `external URL is not a local build asset: ${rawUrl}` };
  }

  let decodedPath;
  try {
    decodedPath = decodeURIComponent(url.pathname);
  } catch {
    return { error: `invalid URL encoding in ${JSON.stringify(rawUrl)}` };
  }
  const relative = decodedPath.replace(/^\/+/, "");
  if (!relative || relative.split("/").includes("..")) {
    return { error: `unsafe or empty build path ${JSON.stringify(rawUrl)}` };
  }
  return { relative };
}

function htmlReferences(html) {
  const references = [];
  for (const tagMatch of html.matchAll(/<(script|link)\b([^>]*)>/gi)) {
    const tagName = tagMatch[1].toLowerCase();
    const attributes = tagMatch[2];
    const targetAttribute = tagName === "script" ? "src" : "href";
    const valueMatch = attributes.match(
      new RegExp(`\\b${targetAttribute}\\s*=\\s*(["'])(.*?)\\1`, "i"),
    );
    if (!valueMatch) continue;
    const value = valueMatch[2];
    if (/^(?:[a-z]+:|\/\/|#)/i.test(value)) continue;

    const isAsset =
      tagName === "script" ||
      /\brel\s*=\s*(["'])stylesheet\1/i.test(attributes);
    references.push({ value, isAsset, tagName });
  }
  return references;
}

/** Verify that the generated HTML, Workbox inventory, and offline engine agree. */
export async function checkRelease(distDirectory) {
  const distRoot = path.resolve(distDirectory);
  const errors = [];

  let allFiles;
  try {
    allFiles = await walkFiles(distRoot);
  } catch (error) {
    throw new Error(`Build output not found or unreadable at ${distRoot}: ${error.message}`);
  }
  const fileSet = new Set(allFiles);
  const precacheFile = path.join(distRoot, "sw.js");
  const htmlFile = path.join(distRoot, "index.html");
  if (!fileSet.has("sw.js")) errors.push("dist/sw.js is missing; build with the PWA plugin enabled");
  if (!fileSet.has("index.html")) errors.push("dist/index.html is missing");
  if (errors.length > 0) return { errors, precacheCount: 0, requiredDatasetCount: 0 };

  const serviceWorkerText = await readFile(precacheFile, "utf8");
  let precacheEntries;
  try {
    precacheEntries = readPrecacheEntries(serviceWorkerText);
  } catch (error) {
    errors.push(error.message);
    return { errors, precacheCount: 0, requiredDatasetCount: 0 };
  }

  // Use Workbox's own manifest generator so revision checks follow the same
  // hashing and no-revision rules as the PWA build plugin.
  const { manifestEntries: currentManifestEntries } = await getManifest({
    globDirectory: distRoot,
    globPatterns: ["**/*"],
    maximumFileSizeToCacheInBytes: WORKBOX_MAX_FILE_SIZE,
    dontCacheBustURLsMatching: HASHED_ASSET_PATH,
  });
  const currentManifestByUrl = new Map(
    currentManifestEntries.map(({ url, revision }) => [url, revision]),
  );

  const precacheSet = new Set();
  for (const { url, revision } of precacheEntries) {
    const converted = urlToRelativePath(url);
    if (converted.error) {
      errors.push(`Invalid Workbox entry: ${converted.error}`);
      continue;
    }
    if (!fileSet.has(converted.relative)) {
      errors.push(`Workbox precache entry has no matching build file: ${url}`);
    } else if (!currentManifestByUrl.has(converted.relative)) {
      errors.push(`Could not calculate the current Workbox revision for: ${url}`);
    } else if (currentManifestByUrl.get(converted.relative) !== revision) {
      errors.push(`Workbox precache entry has a stale revision: ${url}`);
    }
    precacheSet.add(converted.relative);
  }

  const html = await readFile(htmlFile, "utf8");
  const references = htmlReferences(html);
  if (!references.some(({ tagName }) => tagName === "script")) {
    errors.push("dist/index.html has no local JavaScript shell reference");
  }
  for (const { value, isAsset, tagName } of references) {
    const converted = urlToRelativePath(value);
    if (converted.error) {
      errors.push(`Invalid dist/index.html ${tagName} reference: ${converted.error}`);
      continue;
    }
    if (!fileSet.has(converted.relative)) {
      errors.push(`dist/index.html references a missing file: ${value}`);
    } else if (isAsset && !precacheSet.has(converted.relative)) {
      errors.push(`dist/index.html asset is missing from the Workbox precache: ${value}`);
    }
  }

  // The Workbox runtime is imported by sw.js rather than precached. Check that
  // this hash-bearing import points to the file emitted beside the service worker.
  for (const match of serviceWorkerText.matchAll(/(?:define\(\[|importScripts\()\s*["']\.\/([^"']+)["']/g)) {
    const referencedName = match[1].endsWith(".js") ? match[1] : `${match[1]}.js`;
    if (!fileSet.has(referencedName)) {
      errors.push(`dist/sw.js references a missing runtime file: ${referencedName}`);
    }
  }

  const shellAssets = references
    .filter(({ isAsset }) => isAsset)
    .map(({ value }) => urlToRelativePath(value))
    .filter(({ relative }) => relative)
    .map(({ relative }) => `https://release-check.local/${relative}`);
  const offlineAudit = evaluateOfflineCacheEntries(
    [...precacheSet].map((relative) => `https://release-check.local/${relative}`),
    shellAssets,
  );
  if (offlineAudit.missingShell.length > 0) {
    errors.push(`Offline app shell is incomplete: ${offlineAudit.missingShell.join(", ")}`);
  }
  if (offlineAudit.missingLocal.length > 0) {
    errors.push(`Required offline local assets are incomplete: ${offlineAudit.missingLocal.join(", ")}`);
  }
  if (offlineAudit.missingDatasets.length > 0) {
    errors.push(`Required lazy dataset chunks are incomplete: ${offlineAudit.missingDatasets.join(", ")}`);
  }

  for (const file of allFiles) {
    const extension = path.extname(file).toLowerCase();
    if (file.startsWith("assets/") && PRECACHE_ASSET_EXTENSIONS.has(extension) && !precacheSet.has(file)) {
      errors.push(`Emitted JavaScript, CSS, or JSON asset is missing from the Workbox precache: ${file}`);
    }
    if (file.startsWith("datasets/") && OFFLINE_DATASET_EXTENSIONS.has(extension) && !precacheSet.has(file)) {
      errors.push(`Offline dataset file is missing from the Workbox precache: ${file}`);
    }
  }

  return {
    errors: [...new Set(errors)],
    precacheCount: precacheEntries.length,
    requiredDatasetCount: REQUIRED_LAZY_DATASET_PREFIXES.length,
  };
}

async function main() {
  const requestedPath = process.argv[2];
  const distDirectory = requestedPath
    ? path.resolve(process.cwd(), requestedPath)
    : path.join(repoRoot, "dist");

  try {
    const result = await checkRelease(distDirectory);
    if (result.errors.length > 0) {
      console.error(`Release smoke check failed (${result.errors.length} issue(s)):`);
      for (const error of result.errors) console.error(`- ${error}`);
      process.exitCode = 1;
      return;
    }
    console.log(
      `Release smoke check passed: ${result.precacheCount} Workbox entries, ` +
        `${result.requiredDatasetCount} required dataset chunks, HTML and worker references resolve.`,
    );
  } catch (error) {
    console.error(`Release smoke check failed: ${error.message}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  await main();
}
