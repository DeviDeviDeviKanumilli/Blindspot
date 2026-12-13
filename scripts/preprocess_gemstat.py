#!/usr/bin/env python3
"""Reproducible preprocessing adapter for UNEP GEMS/Water Global Freshwater Quality Archive v3
(strictly filtered to Groundwater monitoring stations).

Usage (from repo root):
    python3 scripts/preprocess_gemstat.py path/to/GFQA_v3.zip [--output-dir src/data]

Source:
    UNEP GEMS/Water Data Centre (2025). Global Freshwater Quality Archive (GFQA) v3.
    Zenodo. DOI: https://doi.org/10.5281/zenodo.18459694
    License: CC BY 4.0 (OPEN data policy subset).

Scientific hygiene & censoring rules:
    - Filter strictly to stations where Water Type == 'Groundwater station' (excludes
      rivers, lakes, reservoirs, wetlands). Do NOT claim the archive's 42-country
      surface-water footprint as groundwater arsenic coverage.
    - Preserve original measured values/limits in mg/l separately from normalized ug/L
      (1 mg/l = 1000 ug/L). Reject blank/unrecognized units.
    - Preserve '<' censoring flags and positive detection limits without zero substitution.
      Classify non-detects with DL > threshold or missing/zero DL as 'indeterminate'.
    - Temporal threshold crossings count transitions between consecutive determinate
      observations (excluding indeterminate non-detects).
    - Groundwater monitoring stations across 16 countries are NOT household drinking wells;
      neighborhood switching optimization is disabled.
"""

from __future__ import annotations

import argparse
import collections
import csv
import io
import json
import math
import zipfile
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class GemObs:
    date: str
    detected: bool
    value_ug_l: float | None
    dl_ug_l: float | None
    orig_value: float | None
    qualifier: str
    orig_unit: str
    param: str
    quality: str


def parse_finite(raw: str | None) -> float | None:
    if raw is None or not raw.strip():
        return None
    try:
        v = float(raw.strip())
    except ValueError:
        return None
    return v if math.isfinite(v) else None


def unit_factor(unit_raw: str) -> float | None:
    u = unit_raw.strip().lower()
    if u == "mg/l":
        return 1000.0
    if u in ("ug/l", "µg/l", "μg/l", "ppb"):
        return 1.0
    return None


def classify(obs: GemObs, threshold: float) -> str:
    if obs.detected:
        assert obs.value_ug_l is not None
        return "exceeds" if obs.value_ug_l > threshold else "at_or_below"
    if obs.dl_ug_l is not None and 0 < obs.dl_ug_l <= threshold:
        return "at_or_below"
    return "indeterminate"


def select_same_day(items: list[GemObs]) -> GemObs:
    def key(o: GemObs) -> tuple[int, float, int, str]:
        qrank = 2 if o.quality == "Fair" else (1 if o.quality == "Unknown" else 0)
        if o.detected and o.value_ug_l is not None:
            return (2, o.value_ug_l, qrank, o.param)
        bound = o.dl_ug_l if (o.dl_ug_l is not None and o.dl_ug_l > 0) else float("inf")
        return (1, bound, qrank, o.param)

    return max(items, key=key)


def open_csv_rows(zf: zipfile.ZipFile, name: str) -> list[dict[str, str]]:
    with zf.open(name) as f:
        sample = io.TextIOWrapper(f, encoding="utf-8-sig", errors="replace").readline()
        delim = ";" if sample.count(";") > sample.count(",") else ","
    with zf.open(name) as f:
        return list(
            csv.DictReader(
                io.TextIOWrapper(f, encoding="utf-8-sig", errors="replace"),
                delimiter=delim,
            )
        )


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("zip_path", type=Path)
    parser.add_argument("--output-dir", type=Path, default=Path("src/data"))
    args = parser.parse_args()

    with zipfile.ZipFile(args.zip_path) as zf:
        station_rows = open_csv_rows(zf, "GEMStat_station_metadata.csv")
        arsenic_rows = open_csv_rows(zf, "Arsenic.csv")

    gw_stations: dict[str, dict[str, object]] = {}
    for st in station_rows:
        wt = (st.get("Water Type") or "").strip().lower()
        if "groundwater" not in wt:
            continue
        sid = (st.get("GEMS Station Number") or "").strip()
        lat = parse_finite(st.get("Latitude"))
        lon = parse_finite(st.get("Longitude"))
        if not sid or lat is None or lon is None or not (-90 <= lat <= 90 and -180 <= lon <= 180):
            continue
        gw_stations[sid] = {
            "lat": round(lat, 5),
            "lon": round(lon, 5),
            "country": (st.get("Country Name") or "").strip() or "Unknown",
            "agency": (st.get("Responsible Collection Agency") or "").strip(),
            "water_body": (st.get("Water Body Name") or "").strip(),
            "monitoring_type": (st.get("Monitoring Type") or "").strip(),
        }

    raw_arsenic_rows = len(arsenic_rows)
    excluded_non_groundwater = 0
    excluded_invalid_or_unit = 0
    retained_measurements = 0
    nd_count = 0
    indet_obs_10 = 0
    indet_obs_50 = 0
    param_counts = collections.Counter()
    quality_counts = collections.Counter()
    method_codes = collections.Counter()
    country_meas = collections.Counter()
    series_by_st: dict[str, list[GemObs]] = collections.defaultdict(list)

    for r in arsenic_rows:
        sid = (r.get("GEMS Station Number") or "").strip()
        st = gw_stations.get(sid)
        if st is None:
            excluded_non_groundwater += 1
            continue
        dt = (r.get("Sample Date") or "").strip()[:10]
        raw_val = parse_finite(r.get("Value"))
        unit_raw = (r.get("Unit") or "").strip()
        factor = unit_factor(unit_raw)
        if len(dt) != 10 or factor is None or raw_val is None or raw_val < 0:
            excluded_invalid_or_unit += 1
            continue
        flag = (r.get("Value Flags") or "").strip()
        param = (r.get("Parameter Code") or "").strip() or "As"
        qual_str = (r.get("Data Quality") or "").strip() or "Unknown"
        mcode = (r.get("Analysis Method Code") or "").strip() or "0"
        ug_l = raw_val * factor

        if flag == "<":
            nd_count += 1
            dl_ug_l = ug_l if ug_l > 0 else None
            obs = GemObs(
                date=dt,
                detected=False,
                value_ug_l=None,
                dl_ug_l=dl_ug_l,
                orig_value=raw_val if raw_val > 0 else None,
                qualifier="<",
                orig_unit=unit_raw,
                param=param,
                quality=qual_str,
            )
        else:
            obs = GemObs(
                date=dt,
                detected=True,
                value_ug_l=ug_l,
                dl_ug_l=None,
                orig_value=raw_val,
                qualifier=flag or "=",
                orig_unit=unit_raw,
                param=param,
                quality=qual_str,
            )

        retained_measurements += 1
        param_counts[param] += 1
        quality_counts[qual_str] += 1
        method_codes[mcode] += 1
        country_meas[str(st["country"])] += 1
        if classify(obs, 10.0) == "indeterminate":
            indet_obs_10 += 1
        if classify(obs, 50.0) == "indeterminate":
            indet_obs_50 += 1
        series_by_st[sid].append(obs)

    records: list[list[object]] = []
    country_stations = collections.Counter()
    latest_10 = collections.Counter()
    latest_50 = collections.Counter()
    multi_date = 0
    crossings = {
        "10": {"first_to_last_up": 0, "first_to_last_down": 0, "any_consecutive": 0},
        "50": {"first_to_last_up": 0, "first_to_last_down": 0, "any_consecutive": 0},
    }
    all_dates: list[str] = []

    for sid in sorted(series_by_st):
        st = gw_stations[sid]
        country_stations[str(st["country"])] += 1
        by_date: dict[str, list[GemObs]] = collections.defaultdict(list)
        for o in series_by_st[sid]:
            by_date[o.date].append(o)
            all_dates.append(o.date)
        dates = sorted(by_date)
        chosen = [select_same_day(by_date[d]) for d in dates]
        first_o, latest_o = chosen[0], chosen[-1]
        latest_10[classify(latest_o, 10.0)] += 1
        latest_50[classify(latest_o, 50.0)] += 1

        crossed_10 = 0
        if len(dates) >= 2:
            multi_date += 1
            for th_s, th in (("10", 10.0), ("50", 50.0)):
                det = [c for c in (classify(o, th) for o in chosen) if c != "indeterminate"]
                if len(det) >= 2:
                    if det[0] == "at_or_below" and det[-1] == "exceeds":
                        crossings[th_s]["first_to_last_up"] += 1
                    elif det[0] == "exceeds" and det[-1] == "at_or_below":
                        crossings[th_s]["first_to_last_down"] += 1
                    if any(det[i] != det[i + 1] for i in range(len(det) - 1)):
                        crossings[th_s]["any_consecutive"] += 1
                        if th == 10.0:
                            crossed_10 = 1

        norm_num = (
            round(latest_o.value_ug_l, 3)
            if latest_o.detected and latest_o.value_ug_l is not None
            else (round(latest_o.dl_ug_l, 3) if latest_o.dl_ug_l is not None else None)
        )
        orig_num = round(latest_o.orig_value, 6) if latest_o.orig_value is not None else None
        # Compact tuple:
        # [station_id, lat, lon, norm_val_or_dl_ug_l, censored(0/1), country, latest_date,
        #  dates_n, crossed_10(0/1), param, qualifier, orig_unit, orig_val_or_dl]
        records.append(
            [
                sid,
                st["lat"],
                st["lon"],
                norm_num,
                0 if latest_o.detected else 1,
                st["country"],
                latest_o.date,
                len(dates),
                crossed_10,
                latest_o.param,
                latest_o.qualifier,
                latest_o.orig_unit,
                orig_num,
            ]
        )

    det_10 = latest_10["at_or_below"] + latest_10["exceeds"]
    det_50 = latest_50["at_or_below"] + latest_50["exceeds"]
    metadata = {
        "dataset_id": "unep-gemstat-gfqa-v3-gw",
        "title": "UNEP GEMS/Water Global Freshwater Quality Archive v3 — Groundwater Arsenic (16 Countries, 1990–2023)",
        "citation": (
            "UNEP GEMS/Water Data Centre (2025). Global Freshwater Quality Archive (GFQA) v3. "
            "Zenodo. https://doi.org/10.5281/zenodo.18459694"
        ),
        "doi": "https://doi.org/10.5281/zenodo.18459694",
        "source_url": "https://zenodo.org/records/18459694",
        "license": "CC BY 4.0 (UNEP GEMS/Water OPEN data policy)",
        "method": "lab",
        "instrument": "National groundwater laboratory monitoring (As-Tot / As-Dis; GEMStat method code 0 = unspecified)",
        "censoring_policy": (
            "Original values/limits in mg/l are preserved separately from normalized ug/L (1 mg/l = 1000 ug/L). "
            "Censored '<' non-detects preserve positive detection limits without zero substitution; observations "
            "with DL > threshold or missing/zero DL are classified as 'indeterminate' and excluded from exceedance "
            "denominators. Temporal crossings count transitions between consecutive determinate observations."
        ),
        "raw_arsenic_rows_all_water_types": raw_arsenic_rows,
        "excluded_non_groundwater_rows": excluded_non_groundwater,
        "excluded_invalid_or_unit": excluded_invalid_or_unit,
        "retained_groundwater_measurements": retained_measurements,
        "retained_groundwater_stations": len(records),
        "country_count": len(country_stations),
        "stations_by_country": dict(country_stations.most_common()),
        "measurements_by_country": dict(country_meas.most_common()),
        "parameter_counts": dict(param_counts),
        "data_quality_counts": dict(quality_counts),
        "analysis_method_codes": dict(method_codes),
        "non_detect_measurements": nd_count,
        "indeterminate_observations": {"10": indet_obs_10, "50": indet_obs_50},
        "date_range": [min(all_dates), max(all_dates)] if all_dates else [],
        "multi_date_stations": multi_date,
        "temporal_crossings": crossings,
        "latest_station_thresholds_ug_l": {
            "at_or_below_10": latest_10["at_or_below"],
            "above_10": latest_10["exceeds"],
            "indeterminate_10": latest_10["indeterminate"],
            "determinate_pct_above_10": round(100.0 * latest_10["exceeds"] / det_10, 1) if det_10 else 0.0,
            "at_or_below_50": latest_50["at_or_below"],
            "above_50": latest_50["exceeds"],
            "indeterminate_50": latest_50["indeterminate"],
            "determinate_pct_above_50": round(100.0 * latest_50["exceeds"] / det_50, 1) if det_50 else 0.0,
        },
        "supports_neighborhood_optimization": False,
        "disabled_optimization_reason": (
            "National groundwater monitoring stations across 16 countries (Mexico + 15 European countries), "
            "not dense village drinking-well networks. Household switching optimization is disabled in favor "
            "of country exceedance summaries and multi-decade temporal threshold crossings."
        ),
    }

    args.output_dir.mkdir(parents=True, exist_ok=True)
    (args.output_dir / "gemstat_gw.json").write_text(
        json.dumps(records, separators=(",", ":")), encoding="utf-8"
    )
    (args.output_dir / "gemstat_gw_meta.json").write_text(
        json.dumps(metadata, indent=2) + "\n", encoding="utf-8"
    )
    print("=== GEMSTAT GW ===")
    print(json.dumps(metadata, indent=2))


if __name__ == "__main__":
    main()
