#!/usr/bin/env python3
"""Reproducible preprocessing adapter for California GAMA Groundwater Information System
(Division of Drinking Water Public-Supply Wells + GAMA Domestic/Monitoring Wells).

Usage (from repo root):
    python3 scripts/preprocess_ca_gama.py path/to/ca_gama_ddw_2010_2019_as.csv path/to/ca_gama_program_as.csv

Official source:
    California State Water Resources Control Board (SWRCB) via Data.CA.gov:
    https://data.ca.gov/dataset/ground-water-water-quality-results
    Rights: "No Restrictions on Public Use"

Scientific notes:
    - Explicitly distinguishes public-supply/domestic drinking-water supply wells
      (Municipal, Domestic, Water Supply Other) from Monitoring and Irrigation wells.
    - Per SWRCB GAMA metadata, all results represent UNTREATED ambient groundwater
      samples; public water systems may treat or blend raw well water prior to
      customer delivery, so raw well exceedances do not directly equal tap exposure.
    - Tracks multi-year repeated sampling and 10 ug/L (US EPA MCL) / 50 ug/L
      temporal threshold crossings across 100,000+ measurements.
    - Neighborhood handpump-style well-switching optimization is disabled because
      public-supply utility wells and statewide monitoring sites cannot be switched
      individually by households.
"""

from __future__ import annotations

import collections
import csv
import json
import math
import sys
from pathlib import Path


def parse_finite(raw: str | None) -> float | None:
    if raw is None or not raw.strip() or raw.strip().lower() in ("na", "nan", "null"):
        return None
    try:
        v = float(raw.strip())
    except ValueError:
        return None
    return v if math.isfinite(v) else None


def normalize_category(cat: str) -> str:
    c = cat.strip()
    return c if c else "Unknown"


def main() -> None:
    if len(sys.argv) < 3:
        raise SystemExit(
            "Usage: python3 scripts/preprocess_ca_gama.py path/to/ddw.csv path/to/gama.csv"
        )

    ddw_path = Path(sys.argv[1])
    gama_path = Path(sys.argv[2])

    raw_rows = 0
    excluded_invalid = 0
    dedup_skipped = 0
    retained_measurements = 0
    non_detect_measurements = 0
    seen_obs: set[tuple[str, str, float, bool]] = set()

    wells: dict[str, dict[str, object]] = {}
    series_by_well: dict[str, list[tuple[str, float, bool, str]]] = collections.defaultdict(list)
    by_source = collections.Counter()

    for label, path in (("DDW_2010_2019", ddw_path), ("GAMA_2002_2024", gama_path)):
        with path.open(encoding="utf-8-sig", newline="") as f:
            for r in csv.DictReader(f):
                raw_rows += 1
                wid = (r.get("gm_well_id") or "").strip()
                dt = (r.get("gm_samp_collection_date") or "").strip()[:10]
                lat = parse_finite(r.get("gm_latitude"))
                lon = parse_finite(r.get("gm_longitude"))
                val = parse_finite(r.get("gm_result"))
                unit = (r.get("gm_chemical_units") or "").strip().upper()
                mod = (r.get("gm_result_modifier") or "").strip()

                if (
                    not wid
                    or len(dt) != 10
                    or lat is None
                    or lon is None
                    or val is None
                    or val < 0
                    or not (31.0 <= lat <= 43.0 and -126.0 <= lon <= -113.0)
                ):
                    excluded_invalid += 1
                    continue

                if unit == "MG/L":
                    ug_l = val * 1000.0
                elif unit in ("UG/L", "PPB", ""):
                    ug_l = val
                else:
                    excluded_invalid += 1
                    continue

                is_cens = mod == "<"
                effective_val = 0.0 if is_cens else ug_l

                obs_key = (wid, dt, round(effective_val, 4), is_cens)
                if obs_key in seen_obs:
                    dedup_skipped += 1
                    continue
                seen_obs.add(obs_key)

                retained_measurements += 1
                if is_cens:
                    non_detect_measurements += 1
                by_source[label] += 1

                cat = normalize_category(r.get("gm_well_category") or "")
                county = (r.get("gm_county_name") or "").strip().title() or "Unknown"
                depth = parse_finite(r.get("gm_well_depth_ft"))

                if wid not in wells:
                    wells[wid] = {
                        "id": wid,
                        "lat": round(lat, 5),
                        "lon": round(lon, 5),
                        "county": county,
                        "category": cat,
                        "depth_ft": round(depth, 1) if depth is not None else None,
                    }
                elif wells[wid]["category"] == "Unknown" and cat != "Unknown":
                    wells[wid]["category"] = cat

                series_by_well[wid].append((dt, effective_val, is_cens, cat))

    # Build per-well summaries & temporal trend statistics
    records: list[list[object]] = []
    well_cats = collections.Counter()
    multi_date_wells = 0
    multi_date_municipal = 0
    crossings_all = {
        "10": {"first_to_last_up": 0, "first_to_last_down": 0, "any_consecutive": 0},
        "50": {"first_to_last_up": 0, "first_to_last_down": 0, "any_consecutive": 0},
    }
    crossings_muni = {
        "10": {"first_to_last_up": 0, "first_to_last_down": 0, "any_consecutive": 0},
        "50": {"first_to_last_up": 0, "first_to_last_down": 0, "any_consecutive": 0},
    }
    annual_muni_wells: dict[str, dict[str, float]] = collections.defaultdict(dict)
    latest_vals: list[float] = []
    all_dates: list[str] = []

    for wid in sorted(wells):
        info = wells[wid]
        cat = str(info["category"])
        well_cats[cat] += 1
        is_muni = cat == "Municipal"

        by_date: dict[str, list[tuple[float, bool]]] = collections.defaultdict(list)
        for dt, val, cens, _ in series_by_well[wid]:
            by_date[dt].append((val, cens))
            all_dates.append(dt)
            if is_muni and "2010" <= dt[:4] <= "2019":
                yr = dt[:4]
                prev = annual_muni_wells[yr].get(wid, -1.0)
                if val > prev:
                    annual_muni_wells[yr][wid] = val

        dates = sorted(by_date)
        date_vals = [max(v for v, _ in by_date[d]) for d in dates]
        first_val = date_vals[0]
        latest_val = date_vals[-1]
        latest_cens = 1 if all(c for _, c in by_date[dates[-1]]) else 0
        crossed_10 = 0

        if len(dates) >= 2:
            multi_date_wells += 1
            if is_muni:
                multi_date_municipal += 1
            for th_str, th in (("10", 10.0), ("50", 50.0)):
                up = first_val <= th < latest_val
                down = latest_val <= th < first_val
                any_c = any((date_vals[i] > th) != (date_vals[i + 1] > th) for i in range(len(date_vals) - 1))
                if up:
                    crossings_all[th_str]["first_to_last_up"] += 1
                    if is_muni:
                        crossings_muni[th_str]["first_to_last_up"] += 1
                if down:
                    crossings_all[th_str]["first_to_last_down"] += 1
                    if is_muni:
                        crossings_muni[th_str]["first_to_last_down"] += 1
                if any_c:
                    crossings_all[th_str]["any_consecutive"] += 1
                    if is_muni:
                        crossings_muni[th_str]["any_consecutive"] += 1
                    if th == 10.0:
                        crossed_10 = 1

        latest_vals.append(latest_val)
        # Compact well record:
        # [well_id, lat, lon, latest_ug_l, latest_censored(0/1), county, category, latest_date, sample_dates_count, first_ug_l, crossed_10(0/1)]
        records.append(
            [
                wid,
                info["lat"],
                info["lon"],
                round(latest_val, 2),
                latest_cens,
                info["county"],
                cat,
                dates[-1],
                len(dates),
                round(first_val, 2),
                crossed_10,
            ]
        )

    annual_trends = []
    for yr in sorted(annual_muni_wells):
        wmap = annual_muni_wells[yr]
        tested = len(wmap)
        gt10 = sum(v > 10.0 for v in wmap.values())
        gt50 = sum(v > 50.0 for v in wmap.values())
        annual_trends.append(
            {
                "year": int(yr),
                "municipal_wells_tested": tested,
                "above_10": gt10,
                "above_50": gt50,
                "pct_above_10": round(100.0 * gt10 / tested, 1) if tested else 0.0,
            }
        )

    metadata = {
        "dataset_id": "ca-gama-ddw-groundwater-as",
        "title": "California GAMA & DDW Public-Supply Groundwater Arsenic (2002–2024)",
        "citation": (
            "California State Water Resources Control Board (SWRCB), Groundwater Ambient "
            "Monitoring and Assessment (GAMA) Information System — DDW Public-Supply Wells "
            "(2010–2019) & GAMA Program Wells (2002–2024), via Data.CA.gov."
        ),
        "source_url": "https://data.ca.gov/dataset/ground-water-water-quality-results",
        "license": "No Restrictions on Public Use (California Open Data / SWRCB)",
        "method": "lab",
        "instrument": "Certified laboratory arsenic assays compiled by SWRCB GAMA / DDW (untreated raw groundwater)",
        "raw_rows": raw_rows,
        "retained_measurements": retained_measurements,
        "deduplicated_rows": dedup_skipped,
        "excluded_invalid": excluded_invalid,
        "non_detect_measurements": non_detect_measurements,
        "measurements_by_resource": dict(by_source),
        "retained_wells": len(records),
        "wells_by_category": dict(well_cats.most_common()),
        "date_range": [min(all_dates), max(all_dates)] if all_dates else [],
        "multi_date_wells": multi_date_wells,
        "multi_date_municipal_wells": multi_date_municipal,
        "temporal_crossings_all_wells": crossings_all,
        "temporal_crossings_municipal": crossings_muni,
        "annual_municipal_trends_2010_2019": annual_trends,
        "latest_well_thresholds_ug_l": {
            "at_or_below_10": sum(v <= 10.0 for v in latest_vals),
            "above_10": sum(v > 10.0 for v in latest_vals),
            "above_50": sum(v > 50.0 for v in latest_vals),
        },
        "untreated_water_note": (
            "Per SWRCB GAMA documentation, results reflect UNTREATED ambient groundwater "
            "samples; municipal utilities may treat or blend water before distribution, so "
            "raw well exceedances do not directly equal customer tap concentrations."
        ),
        "supports_neighborhood_optimization": False,
        "disabled_optimization_reason": (
            "Public-supply utility wells and statewide GAMA monitoring sites reflect "
            "untreated raw groundwater across California; household-level handpump switching "
            "optimization is inapplicable and disabled in favor of public-supply trend and "
            "county exceedance analysis."
        ),
    }

    Path("src/data/ca_gama.json").write_text(
        json.dumps(records, separators=(",", ":")), encoding="utf-8"
    )
    Path("src/data/ca_gama_meta.json").write_text(
        json.dumps(metadata, indent=2) + "\n", encoding="utf-8"
    )
    print(json.dumps(metadata, indent=2))


if __name__ == "__main__":
    main()
