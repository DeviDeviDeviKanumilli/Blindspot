#!/usr/bin/env python3
"""Reproducible preprocessing adapter for California GAMA Groundwater Information System
(Division of Drinking Water Public-Supply Wells + GAMA Domestic/Monitoring Wells).

Usage (from repo root):
    python3 scripts/preprocess_ca_gama.py path/to/ddw.csv path/to/gama.csv [--output-dir src/data]

Censoring & data hygiene rules:
    - Require explicit, recognized concentration units ('UG/L', 'MG/L', 'PPB'). Reject
      blank units rather than assuming ug/L.
    - Preserve original qualifiers ('=', '<', 'ND', 'S', etc.), units, and reporting /
      detection limits. NEVER substitute zero for non-detects.
    - For censored rows (gm_result_modifier in {'<', 'ND'}):
        * Effective upper bound (detection limit) is the largest positive finite value
          among gm_result and gm_reporting_limit (after unit conversion to ug/L).
        * If no positive detection limit is available (e.g., ND with NaN RL, or '< 0'
          with RL = 0), detection_limit is None and the observation is 'indeterminate'
          at every threshold.
        * If DL > threshold (e.g., '< 12 ug/L' at the 10 ug/L MCL), the observation is
          'indeterminate' at that threshold.
        * Only when 0 < DL <= threshold is a non-detect classified as 'at_or_below'.
    - Temporal threshold crossings count transitions between consecutive determinate
      observations (excluding indeterminate non-detects, which are counted separately
      from determinate exceedances and annual percentages).
"""

from __future__ import annotations

import argparse
import collections
import csv
import json
import math
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class GamaObs:
    date: str
    detected: bool
    value_ug_l: float | None
    detection_limit_ug_l: float | None
    original_value: float | None
    qualifier: str
    original_unit: str
    category: str


def parse_finite(raw: str | None) -> float | None:
    if raw is None or not raw.strip() or raw.strip().lower() in ("na", "nan", "null"):
        return None
    try:
        v = float(raw.strip())
    except ValueError:
        return None
    return v if math.isfinite(v) else None


def unit_factor(unit_raw: str) -> float | None:
    u = unit_raw.strip().upper()
    if u == "MG/L":
        return 1000.0
    if u in ("UG/L", "µG/L", "ΜG/L", "PPB"):
        return 1.0
    return None


def normalize_category(cat: str) -> str:
    c = cat.strip()
    return c if c else "Unknown"


def classify_obs(obs: GamaObs, threshold: float) -> str:
    if obs.detected:
        assert obs.value_ug_l is not None
        return "exceeds" if obs.value_ug_l > threshold else "at_or_below"
    if obs.detection_limit_ug_l is not None and 0 < obs.detection_limit_ug_l <= threshold:
        return "at_or_below"
    return "indeterminate"


def select_same_day(items: list[GamaObs]) -> GamaObs:
    """Conservatively pick one winning observation on a date and keep its exact metadata."""
    def sort_key(o: GamaObs) -> tuple[int, float, str]:
        if o.detected and o.value_ug_l is not None:
            return (2, o.value_ug_l, o.qualifier)
        bound = (
            o.detection_limit_ug_l
            if o.detection_limit_ug_l is not None and o.detection_limit_ug_l > 0
            else float("inf")
        )
        return (1, bound, o.qualifier)

    return max(items, key=sort_key)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("ddw_path", type=Path)
    parser.add_argument("gama_path", type=Path)
    parser.add_argument("--output-dir", type=Path, default=Path("src/data"))
    args = parser.parse_args()

    raw_rows = 0
    excluded_invalid = 0
    excluded_blank_or_unknown_unit = 0
    dedup_skipped = 0
    retained_measurements = 0
    non_detect_measurements = 0
    indeterminate_obs_10 = 0
    indeterminate_obs_50 = 0
    qualifier_counts = collections.Counter()
    seen_obs: set[tuple[str, str, bool, float | None, float | None, str]] = set()

    wells: dict[str, dict[str, object]] = {}
    series_by_well: dict[str, list[GamaObs]] = collections.defaultdict(list)
    by_source = collections.Counter()

    for label, path in (("DDW_2010_2019", args.ddw_path), ("GAMA_2002_2024", args.gama_path)):
        with path.open(encoding="utf-8-sig", newline="") as f:
            for r in csv.DictReader(f):
                raw_rows += 1
                wid = (r.get("gm_well_id") or "").strip()
                dt = (r.get("gm_samp_collection_date") or "").strip()[:10]
                lat = parse_finite(r.get("gm_latitude"))
                lon = parse_finite(r.get("gm_longitude"))
                val = parse_finite(r.get("gm_result"))
                rl = parse_finite(r.get("gm_reporting_limit"))
                unit_raw = (r.get("gm_chemical_units") or "").strip()
                mod_raw = (r.get("gm_result_modifier") or "").strip()

                if (
                    not wid
                    or len(dt) != 10
                    or lat is None
                    or lon is None
                    or not (31.0 <= lat <= 43.0 and -126.0 <= lon <= -113.0)
                ):
                    excluded_invalid += 1
                    continue

                factor = unit_factor(unit_raw)
                if factor is None:
                    excluded_blank_or_unknown_unit += 1
                    continue

                mod_upper = mod_raw.upper()
                is_censored = mod_upper in ("<", "ND", "NOT DETECTED")
                cat = normalize_category(r.get("gm_well_category") or "")

                if is_censored:
                    # Preserve actual positive upper bound in original unit and normalized ug/L;
                    # never fabricate zero when limit is missing or zero.
                    raw_candidates = [x for x in (val, rl) if x is not None and x > 0]
                    orig_bound = max(raw_candidates) if raw_candidates else None
                    dl_ug_l = orig_bound * factor if orig_bound is not None else None
                    qual = "<" if mod_upper == "<" else "ND"
                    obs = GamaObs(
                        date=dt,
                        detected=False,
                        value_ug_l=None,
                        detection_limit_ug_l=dl_ug_l,
                        original_value=orig_bound,
                        qualifier=qual,
                        original_unit=unit_raw,
                        category=cat,
                    )
                else:
                    if val is None or val < 0:
                        excluded_invalid += 1
                        continue
                    ug_l = val * factor
                    dl_ug_l = rl * factor if rl is not None and rl > 0 else None
                    qual = "=" if mod_upper in ("", "=", "NA") else mod_raw
                    obs = GamaObs(
                        date=dt,
                        detected=True,
                        value_ug_l=ug_l,
                        detection_limit_ug_l=dl_ug_l,
                        original_value=val,
                        qualifier=qual,
                        original_unit=unit_raw,
                        category=cat,
                    )

                obs_key = (
                    wid,
                    dt,
                    obs.detected,
                    round(obs.value_ug_l, 4) if obs.value_ug_l is not None else None,
                    round(obs.detection_limit_ug_l, 4)
                    if obs.detection_limit_ug_l is not None
                    else None,
                    obs.qualifier,
                )
                if obs_key in seen_obs:
                    dedup_skipped += 1
                    continue
                seen_obs.add(obs_key)

                retained_measurements += 1
                qualifier_counts[obs.qualifier] += 1
                if not obs.detected:
                    non_detect_measurements += 1
                if classify_obs(obs, 10.0) == "indeterminate":
                    indeterminate_obs_10 += 1
                if classify_obs(obs, 50.0) == "indeterminate":
                    indeterminate_obs_50 += 1
                by_source[label] += 1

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

                series_by_well[wid].append(obs)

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
    # For each year and municipal well, keep list of observations to classify cleanly without zero substitution
    annual_muni_obs: dict[str, dict[str, list[GamaObs]]] = collections.defaultdict(
        lambda: collections.defaultdict(list)
    )
    latest_class_10 = collections.Counter()
    latest_class_50 = collections.Counter()
    all_dates: list[str] = []

    for wid in sorted(wells):
        info = wells[wid]
        cat = str(info["category"])
        well_cats[cat] += 1
        is_muni = cat == "Municipal"

        by_date: dict[str, list[GamaObs]] = collections.defaultdict(list)
        for obs in series_by_well[wid]:
            by_date[obs.date].append(obs)
            all_dates.append(obs.date)
            if is_muni and "2010" <= obs.date[:4] <= "2019":
                annual_muni_obs[obs.date[:4]][wid].append(obs)

        dates = sorted(by_date)
        chosen_series = [select_same_day(by_date[d]) for d in dates]
        first_obs = chosen_series[0]
        latest_obs = chosen_series[-1]

        latest_class_10[classify_obs(latest_obs, 10.0)] += 1
        latest_class_50[classify_obs(latest_obs, 50.0)] += 1
        crossed_10 = 0

        if len(dates) >= 2:
            multi_date_wells += 1
            if is_muni:
                multi_date_municipal += 1
            for th_str, th in (("10", 10.0), ("50", 50.0)):
                det_series = [
                    c for c in (classify_obs(o, th) for o in chosen_series) if c != "indeterminate"
                ]
                if len(det_series) >= 2:
                    up = det_series[0] == "at_or_below" and det_series[-1] == "exceeds"
                    down = det_series[0] == "exceeds" and det_series[-1] == "at_or_below"
                    any_c = any(det_series[i] != det_series[i + 1] for i in range(len(det_series) - 1))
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

        latest_num = (
            round(latest_obs.value_ug_l, 2)
            if latest_obs.detected and latest_obs.value_ug_l is not None
            else (
                round(latest_obs.detection_limit_ug_l, 2)
                if latest_obs.detection_limit_ug_l is not None
                else None
            )
        )
        first_num = (
            round(first_obs.value_ug_l, 2)
            if first_obs.detected and first_obs.value_ug_l is not None
            else (
                round(first_obs.detection_limit_ug_l, 2)
                if first_obs.detection_limit_ug_l is not None
                else None
            )
        )

        # Compact well record:
        # [well_id, lat, lon, norm_value_or_dl_ug_l, censored(0/1), county, category, latest_date,
        #  sample_dates_count, first_value_or_dl, crossed_10(0/1), qualifier, orig_unit, orig_value_or_dl]
        orig_out = (
            round(latest_obs.original_value, 6)
            if latest_obs.original_value is not None
            else None
        )
        records.append(
            [
                wid,
                info["lat"],
                info["lon"],
                latest_num,
                0 if latest_obs.detected else 1,
                info["county"],
                cat,
                latest_obs.date,
                len(dates),
                first_num,
                crossed_10,
                latest_obs.qualifier,
                latest_obs.original_unit,
                orig_out,
            ]
        )

    annual_trends = []
    for yr in sorted(annual_muni_obs):
        wmap = annual_muni_obs[yr]
        tested = len(wmap)
        gt10 = indet10 = gt50 = indet50 = 0
        for obs_list in wmap.values():
            c10s = {classify_obs(o, 10.0) for o in obs_list}
            if "exceeds" in c10s:
                gt10 += 1
            elif "at_or_below" not in c10s:
                indet10 += 1
            c50s = {classify_obs(o, 50.0) for o in obs_list}
            if "exceeds" in c50s:
                gt50 += 1
            elif "at_or_below" not in c50s:
                indet50 += 1
        det10 = tested - indet10
        annual_trends.append(
            {
                "year": int(yr),
                "municipal_wells_tested": tested,
                "determinate_10": det10,
                "indeterminate_10": indet10,
                "above_10": gt10,
                "above_50": gt50,
                "indeterminate_50": indet50,
                "pct_above_10": round(100.0 * gt10 / det10, 1) if det10 else 0.0,
            }
        )

    det_10 = latest_class_10["exceeds"] + latest_class_10["at_or_below"]
    det_50 = latest_class_50["exceeds"] + latest_class_50["at_or_below"]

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
        "censoring_policy": (
            "Non-detects ('<' and 'ND') preserve original qualifier, original measured value/limit, "
            "original unit, and positive normalized detection/reporting limit without zero substitution. "
            "Non-detects with missing/zero limit or DL > threshold (e.g., '< 12 ug/L' at 10 ug/L) are "
            "classified as 'indeterminate' and excluded from exceedance denominators; temporal threshold "
            "crossings count transitions between consecutive determinate observations (excluding "
            "indeterminate non-detects)."
        ),
        "raw_rows": raw_rows,
        "retained_measurements": retained_measurements,
        "deduplicated_rows": dedup_skipped,
        "excluded_blank_or_unknown_unit": excluded_blank_or_unknown_unit,
        "excluded_invalid": excluded_invalid,
        "non_detect_measurements": non_detect_measurements,
        "qualifier_counts": dict(qualifier_counts),
        "indeterminate_observations": {"10": indeterminate_obs_10, "50": indeterminate_obs_50},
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
            "at_or_below_10": latest_class_10["at_or_below"],
            "above_10": latest_class_10["exceeds"],
            "indeterminate_10": latest_class_10["indeterminate"],
            "determinate_pct_above_10": round(100.0 * latest_class_10["exceeds"] / det_10, 1)
            if det_10
            else 0.0,
            "at_or_below_50": latest_class_50["at_or_below"],
            "above_50": latest_class_50["exceeds"],
            "indeterminate_50": latest_class_50["indeterminate"],
            "determinate_pct_above_50": round(100.0 * latest_class_50["exceeds"] / det_50, 1)
            if det_50
            else 0.0,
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

    args.output_dir.mkdir(parents=True, exist_ok=True)
    (args.output_dir / "ca_gama.json").write_text(
        json.dumps(records, separators=(",", ":")), encoding="utf-8"
    )
    (args.output_dir / "ca_gama_meta.json").write_text(
        json.dumps(metadata, indent=2) + "\n", encoding="utf-8"
    )
    print(json.dumps(metadata, indent=2))


if __name__ == "__main__":
    main()
