import Papa from "papaparse";
export function matchIndia(input: string) {
  const result = Papa.parse<Record<string, string>>(input, {
    header: true,
    skipEmptyLines: "greedy",
  });
  if (result.errors.length) throw Error("Check the CGWB CSV format.");
  const groups = new Map<string, typeof result.data>();
  for (const row of result.data) {
    const fields = [row.State, row.Station, row.Latitude, row.Longitude];
    if (!fields.every(Boolean)) continue;
    const id = JSON.stringify(fields);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id)!.push(row);
  }
  const pairs = [];
  for (const rows of groups.values()) {
    const pre = rows.find((r) => r.Season === "Pre-Monsoon"),
      post = rows.find((r) => r.Season === "Post-Monsoon");
    if (
      rows.length !== 2 ||
      !pre ||
      !post ||
      ![pre, post].every(
        (r) => r.As_ppb?.trim() && Number.isFinite(+r.As_ppb) && +r.As_ppb >= 0,
      )
    )
      continue;
    pairs.push({
      state: pre.State,
      station: pre.Station,
      lat: pre.Latitude,
      lon: pre.Longitude,
      before: +pre.As_ppb,
      after: +post.As_ppb,
      fluoride_mgL: post.F_mgL,
      nitrate_mgL: post.NO3_mgL,
      iron_mgL: post.Fe_mgL,
      uranium_ppb: post.U_ppb,
    });
  }
  if (!pairs.length)
    throw Error("No unique pairs found. Choose the processed 2024 CSV.");
  return pairs;
}
