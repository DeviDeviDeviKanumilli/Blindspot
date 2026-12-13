export type RiskWell = {
  id: string;
  lat: number;
  lng: number;
  value: number;
  place: string;
};

export type RiskBand = "below" | "above" | "severe";

export const RISK_LIGHT: Record<RiskBand, string> = {
  below: "#3975a0",
  above: "#af772b",
  severe: "#a74942",
};

export function riskBand(value: number, threshold: number): RiskBand {
  if (value > 50) return "severe";
  if (value > threshold) return "above";
  return "below";
}

export type RegionRisk = {
  place: string;
  n: number;
  above: number;
  severe: number;
  share: number;
};

export function regionBreakdown(
  wells: readonly RiskWell[],
  threshold: number,
): RegionRisk[] {
  const by = new Map<string, RegionRisk>();
  for (const w of wells) {
    let r = by.get(w.place);
    if (!r) {
      r = { place: w.place, n: 0, above: 0, severe: 0, share: 0 };
      by.set(w.place, r);
    }
    r.n++;
    if (w.value > threshold) r.above++;
    if (w.value > 50) r.severe++;
  }
  return [...by.values()]
    .map((r) => ({ ...r, share: r.n ? r.above / r.n : 0 }))
    .sort((a, b) => b.above - a.above || b.share - a.share);
}
