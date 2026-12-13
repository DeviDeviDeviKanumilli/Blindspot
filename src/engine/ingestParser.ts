import Papa from "papaparse";

export const INGEST_COLUMNS = [
  "source_id",
  "latitude",
  "longitude",
  "arsenic",
  "unit",
  "collection_date",
  "sample_event_id",
] as const;

export type IngestColumn = (typeof INGEST_COLUMNS)[number];
export type IngestRow = Record<IngestColumn, string>;

function normalizeHeader(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9µμ]/g, "");
}

export function emptyIngestRow(): IngestRow {
  return {
    source_id: "",
    latitude: "",
    longitude: "",
    arsenic: "",
    unit: "µg/L",
    collection_date: "",
    sample_event_id: "",
  };
}

/**
 * Pure CSV / GeoJSON Point FeatureCollection parser preserving optional
 * `sample_event_id` so independent same-day replicate samples stay distinct
 * from duplicate imports across parsing, UI review, and persistence.
 */
export function parseIngestFileContent(
  filename: string,
  rawContent: string,
): { rows: IngestRow[]; mappingSummary: string } {
  let content = rawContent;
  if (!content.trim()) {
    throw new Error("The selected file contains no records.");
  }

  if (/\.(geojson|json)$/i.test(filename)) {
    let geo: { type?: string; features?: unknown[] } | null;
    try {
      geo = JSON.parse(content);
    } catch {
      throw new Error("Malformed JSON/GeoJSON file. Previous rows unchanged.");
    }
    if (
      geo?.type !== "FeatureCollection" ||
      !Array.isArray(geo.features) ||
      !geo.features.length
    ) {
      throw new Error("Use a GeoJSON FeatureCollection of well points.");
    }
    const records = geo.features.map((item) => {
      const feat = item as {
        geometry?: { type?: string; coordinates?: number[] };
        properties?: Record<string, unknown>;
      } | null;
      if (
        feat?.geometry?.type !== "Point" ||
        !Array.isArray(feat.geometry.coordinates) ||
        feat.geometry.coordinates.length < 2 ||
        !feat.geometry.coordinates.slice(0, 2).every(Number.isFinite)
      ) {
        throw new Error(
          "Use Point geometry with finite numeric longitude and latitude.",
        );
      }
      return {
        longitude: feat.geometry.coordinates[0],
        latitude: feat.geometry.coordinates[1],
        ...Object.fromEntries(
          Object.entries(feat.properties ?? {}).filter(
            ([key]) =>
              !/^(lat|latitude|lng|lon|longitude|gps_n|gps_e)$/i.test(key),
          ),
        ),
      };
    });
    const columns = [...new Set(records.flatMap((record) => Object.keys(record)))];
    content = Papa.unparse(records, { columns });
  }

  const result = Papa.parse<Record<string, string>>(content, {
    header: true,
    skipEmptyLines: "greedy",
    transform: (s) => s.trim(),
  });
  const keys = result.meta.fields || [];
  const match = (re: RegExp) => {
    const matches = keys.filter((key) => {
      const header = result.meta.renamedHeaders?.[key] ?? key;
      return re.test(normalizeHeader(header));
    });
    if (matches.length > 1) {
      throw new Error("Ambiguous column mapping. Check your headers.");
    }
    return matches[0] ?? "";
  };
  const mapping: Record<IngestColumn, string> = {
    source_id: match(
      /^(sourceid|wellid|well|tubewell|tubewellid|id|station)$/,
    ),
    latitude: match(/^(lat|latitude|gpsn)$/),
    longitude: match(/^(lon|lng|longitude|gpse)$/),
    arsenic: match(/^(arsenic|as)([muµμ]gl|ppb)?$/),
    unit: match(/^(unit|units|originalunit)$/),
    collection_date: match(/^(collectiondate|date|testdate|sampledate)$/),
    sample_event_id: match(
      /^(sampleeventid|sampleevent|eventid|sampleid|bottleid|replicateid|replicate)$/,
    ),
  };

  if (
    result.errors.length ||
    !result.data.length ||
    !mapping.source_id ||
    !mapping.arsenic
  ) {
    throw new Error(
      "Check headers against the CSV template. Previous rows unchanged.",
    );
  }
  const usedCols = Object.values(mapping).filter(Boolean);
  if (new Set(usedCols).size !== usedCols.length) {
    throw new Error("Ambiguous column mapping. Check your headers.");
  }

  const normalizedArsenicHeader = normalizeHeader(mapping.arsenic);
  const inferred = /mgl$/.test(normalizedArsenicHeader)
    ? "mg/L"
    : /ppb$/.test(normalizedArsenicHeader)
      ? "ppb"
      : /[µμu]gl$/.test(normalizedArsenicHeader)
        ? "µg/L"
        : "";
  if (
    inferred &&
    mapping.unit &&
    result.data.some(
      (r) =>
        r[mapping.unit] &&
        r[mapping.unit].replace(/[μµ]/, "u").toLowerCase() !==
          inferred.replace("µ", "u").toLowerCase(),
    )
  ) {
    throw new Error("The arsenic header and unit column disagree.");
  }

  const rows: IngestRow[] = result.data.map(
    (r) =>
      Object.fromEntries(
        INGEST_COLUMNS.map((c) => [
          c,
          (mapping[c] ? r[mapping[c]] : "") || (c === "unit" ? inferred : ""),
        ]),
      ) as IngestRow,
  );

  const mappingSummary = INGEST_COLUMNS.map(
    (c) =>
      (mapping[c] ||
        (c === "unit" && inferred) ||
        (c === "sample_event_id" ? "Optional" : "Missing")) +
      " → " +
      c,
  ).join(" · ");

  return { rows, mappingSummary };
}
