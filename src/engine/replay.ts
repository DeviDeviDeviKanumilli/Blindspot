import Papa from "papaparse";

export interface IndiaSeasonPair {
  state: string;
  station: string;
  lat: string;
  lon: string;
  before: number;
  after: number;
  fluoride_mgL?: string;
  nitrate_mgL?: string;
  iron_mgL?: string;
  uranium_ppb?: string;
}

export function matchIndia(input: string): IndiaSeasonPair[] {
  const result = Papa.parse<Record<string, string>>(input, {
    header: true,
    skipEmptyLines: "greedy",
  });
  if (result.errors.length) throw new Error("Check the CGWB CSV format.");

  const groups = new Map<string, Record<string, string>[]>();
  for (const row of result.data) {
    const fields = [
      row.State?.trim() ?? "",
      row.Station?.trim() ?? "",
      row.Latitude?.trim() ?? "",
      row.Longitude?.trim() ?? "",
    ];
    if (!fields.every(Boolean)) continue;
    const id = JSON.stringify(fields);
    const list = groups.get(id);
    if (list) list.push(row);
    else groups.set(id, [row]);
  }

  const pairs: IndiaSeasonPair[] = [];
  for (const rows of groups.values()) {
    if (rows.length !== 2) continue;
    const pre = rows.find((r) => r.Season?.trim() === "Pre-Monsoon");
    const post = rows.find((r) => r.Season?.trim() === "Post-Monsoon");
    if (!pre || !post) continue;

    const lat = Number(pre.Latitude?.trim());
    const lon = Number(pre.Longitude?.trim());
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      !(lat > 0 && lat <= 90 && lon > 0 && lon <= 180)
    ) {
      continue;
    }

    const preRaw = pre.As_ppb?.trim() ?? "";
    const postRaw = post.As_ppb?.trim() ?? "";
    if (!preRaw || !postRaw) continue;
    const before = Number(preRaw);
    const after = Number(postRaw);
    if (
      !Number.isFinite(before) ||
      !Number.isFinite(after) ||
      before < 0 ||
      after < 0
    ) {
      continue;
    }

    pairs.push({
      state: pre.State.trim(),
      station: pre.Station.trim(),
      lat: pre.Latitude.trim(),
      lon: pre.Longitude.trim(),
      before,
      after,
      fluoride_mgL: post.F_mgL,
      nitrate_mgL: post.NO3_mgL,
      iron_mgL: post.Fe_mgL,
      uranium_ppb: post.U_ppb,
    });
  }

  if (!pairs.length) {
    throw new Error("No unique pairs found. Choose the processed 2024 CSV.");
  }
  return pairs;
}
