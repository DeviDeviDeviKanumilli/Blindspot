#!/usr/bin/env python3
"""Reproducible preprocessing adapter for USGS/EPA Water Quality Portal (WQX 3.0)
groundwater arsenic records.

Usage (from repo root):
    python3 scripts/preprocess_usgs_wqp.py path/to/wqp_us_2018_2025.csv [--output-dir src/data]

Data hygiene & censoring rules:
    - Retain ONLY Activity_MediaSubdivision == "Groundwater" (excluding Produced water,
      Artificial, and Surface water).
    - Exclude Result_ResultDetectionCondition == "Systematic Contamination".
    - Require explicit, recognized concentration/limit units (ug/L, ppb, mg/L). Never
      silently assume a blank unit.
    - Preserve non-detect qualifiers ('<'), original units, and numeric detection limits
      (DetectionLimit_MeasureA / B). NEVER substitute zero for non-detects.
    - Threshold-aware classification:
        * Detected value v: "exceeds" if v > T else "at_or_below"
        * Non-detect < DL:  "at_or_below" if (DL is not None and 0 < DL <= T) else "indeterminate"
    - Same-day resolution selects one winning observation deterministically and attributes
      status, qualifier, detection limit, and unit strictly from that selected observation.
    - Temporal threshold crossings compare consecutive determinate observations
      (excluding indeterminate non-detects, which never produce spurious crossings).
"""

from __future__ import annotations

import argparse
import collections
import hashlib
import json
import math
from dataclasses import dataclass
from pathlib import Path

from fetch_wqp_national import API_QUERY, read_valid_snapshot

STATUS_RANK = {"Accepted": 3, "Final": 3, "Validated": 3, "Historical": 2, "Provisional": 1}
NATIONAL_QUERY = API_QUERY
US_STATE_CODES = {
    "AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "FL", "GA",
    "HI", "ID", "IL", "IN", "IA", "KS", "KY", "LA", "ME", "MD",
    "MA", "MI", "MN", "MS", "MO", "MT", "NE", "NV", "NH", "NJ",
    "NM", "NY", "NC", "ND", "OH", "OK", "OR", "PA", "RI", "SC",
    "SD", "TN", "TX", "UT", "VT", "VA", "WA", "WV", "WI", "WY",
}


@dataclass(frozen=True)
class Obs:
    date: str
    detected: bool
    value_ug_l: float | None
    detection_limit_ug_l: float | None
    original_value: float | None
    qualifier: str
    original_unit: str
    status: str


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = math.pi / 180.0
    dlat = (lat2 - lat1) * r
    dlon = (lon2 - lon1) * r
    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(lat1 * r) * math.cos(lat2 * r) * math.sin(dlon / 2) ** 2
    )
    return 2.0 * 6_371_000.0 * math.asin(math.sqrt(min(1.0, max(0.0, a))))


def parse_finite(raw: str | None) -> float | None:
    if raw is None or not raw.strip():
        return None
    try:
        v = float(raw.strip())
    except ValueError:
        return None
    return v if math.isfinite(v) else None


def unit_to_ug_l(val: float, unit_raw: str) -> tuple[float, str] | None:
    u = unit_raw.strip()
    low = u.lower()
    if low == "mg/l":
        return val * 1000.0, u
    if low in ("ug/l", "µg/l", "μg/l", "ppb"):
        return val, u
    return None


def classify_obs(obs: Obs, threshold: float) -> str:
    if obs.detected:
        assert obs.value_ug_l is not None
        return "exceeds" if obs.value_ug_l > threshold else "at_or_below"
    if obs.detection_limit_ug_l is not None and 0 < obs.detection_limit_ug_l <= threshold:
        return "at_or_below"
    return "indeterminate"


def select_same_day(items: list[Obs]) -> Obs:
    """Conservatively pick one winning observation on a date and keep its exact metadata."""
    # Detected takes precedence over non-detect; higher concentration/upper bound wins;
    # exact ties prefer higher status rank then deterministic qualifier/status order.
    def sort_key(o: Obs) -> tuple[int, float, int, str, str]:
        if o.detected and o.value_ug_l is not None:
            return (2, o.value_ug_l, STATUS_RANK.get(o.status, 0), o.status, o.qualifier)
        # Non-detect with missing/zero DL is indeterminate -> treat upper bound as +inf among non-detects
        bound = (
            o.detection_limit_ug_l
            if o.detection_limit_ug_l is not None and o.detection_limit_ug_l > 0
            else float("inf")
        )
        return (1, bound, STATUS_RANK.get(o.status, 0), o.status, o.qualifier)

    return max(items, key=sort_key)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("csv_path", type=Path)
    parser.add_argument("--output-dir", type=Path, default=Path("src/data"))
    parser.add_argument("--api-query", default=NATIONAL_QUERY)
    parser.add_argument(
        "--coverage-note",
        default="",
        help="optional scope note for the specific source snapshot being processed",
    )
    args = parser.parse_args()

    raw_rows = read_valid_snapshot(
        args.csv_path,
        enforce_national_date_range=args.api_query == NATIONAL_QUERY,
    )

    excluded_non_groundwater = 0
    excluded_contaminated_qc = 0
    excluded_blank_or_unknown_unit = 0
    excluded_invalid_coord_or_value = 0
    retained_measurements = 0
    non_detect_measurements = 0
    indeterminate_obs_10 = 0
    indeterminate_obs_50 = 0
    provisional_measurements = 0
    measurement_status_counts = collections.Counter()
    duplicate_site_date_groups = 0
    discarded_same_day_rows = 0
    resolved_site_date_observations = 0

    wells: dict[str, dict[str, object]] = {}
    series_by_well: dict[str, list[Obs]] = collections.defaultdict(list)
    states = collections.Counter()

    for r in raw_rows:
        media_sub = (r.get("Activity_MediaSubdivision") or "").strip()
        if media_sub != "Groundwater":
            excluded_non_groundwater += 1
            continue

        det_cond = (r.get("Result_ResultDetectionCondition") or "").strip()
        if det_cond == "Systematic Contamination":
            excluded_contaminated_qc += 1
            continue

        wid = (r.get("Location_Identifier") or "").strip()
        dt = (r.get("Activity_StartDate") or "").strip()
        lat = parse_finite(r.get("Location_LatitudeStandardized") or r.get("Location_Latitude"))
        lon = parse_finite(r.get("Location_LongitudeStandardized") or r.get("Location_Longitude"))
        if (
            not wid
            or not dt
            or lat is None
            or lon is None
            or not (-90 <= lat <= 90 and -180 <= lon <= 180)
        ):
            excluded_invalid_coord_or_value += 1
            continue

        status = (r.get("Result_MeasureStatusIdentifier") or "").strip() or "Unknown"
        if det_cond == "Not Detected":
            dl_a = parse_finite(r.get("DetectionLimit_MeasureA"))
            unit_a = (r.get("DetectionLimit_MeasureUnitA") or "").strip()
            dl_b = parse_finite(r.get("DetectionLimit_MeasureB"))
            unit_b = (r.get("DetectionLimit_MeasureUnitB") or "").strip()

            dl_ug_l: float | None = None
            orig_val: float | None = None
            orig_unit = ""
            if dl_a is not None and unit_a:
                conv = unit_to_ug_l(dl_a, unit_a)
                if conv is None:
                    excluded_blank_or_unknown_unit += 1
                    continue
                dl_ug_l, orig_unit = conv
                orig_val = dl_a
            elif dl_b is not None and unit_b:
                conv = unit_to_ug_l(dl_b, unit_b)
                if conv is None:
                    excluded_blank_or_unknown_unit += 1
                    continue
                dl_ug_l, orig_unit = conv
                orig_val = dl_b
            elif dl_a is not None or dl_b is not None:
                # Numeric detection limit supplied with blank/unsupported unit -> cannot infer unit safely
                excluded_blank_or_unknown_unit += 1
                continue
            else:
                # Non-detect with no detection limit at all -> preserve as indeterminate
                orig_unit = (r.get("Result_MeasureUnit") or "").strip() or "unspecified"

            obs = Obs(
                date=dt,
                detected=False,
                value_ug_l=None,
                detection_limit_ug_l=dl_ug_l,
                original_value=orig_val,
                qualifier="<",
                original_unit=orig_unit,
                status=status,
            )
            non_detect_measurements += 1
        else:
            raw_val = parse_finite(r.get("Result_Measure"))
            unit_raw = (r.get("Result_MeasureUnit") or "").strip()
            if raw_val is None or raw_val < 0:
                excluded_invalid_coord_or_value += 1
                continue
            conv = unit_to_ug_l(raw_val, unit_raw)
            if conv is None:
                excluded_blank_or_unknown_unit += 1
                continue
            ug_l, orig_unit = conv
            qual = (r.get("Result_MeasureQualifierCode") or "").strip() or "="
            obs = Obs(
                date=dt,
                detected=True,
                value_ug_l=ug_l,
                detection_limit_ug_l=parse_finite(r.get("DetectionLimit_MeasureA")),
                original_value=raw_val,
                qualifier=qual,
                original_unit=orig_unit,
                status=status,
            )

        if classify_obs(obs, 10.0) == "indeterminate":
            indeterminate_obs_10 += 1
        if classify_obs(obs, 50.0) == "indeterminate":
            indeterminate_obs_50 += 1
        if status.lower() == "provisional":
            provisional_measurements += 1
        measurement_status_counts[status] += 1

        retained_measurements += 1
        state = (r.get("Location_StatePostalCode") or "").strip() or "US"
        county = (r.get("Location_CountyName") or "").strip() or state
        states[state] += 1

        if wid not in wells:
            wells[wid] = {
                "id": wid,
                "lat": round(lat, 5),
                "lon": round(lon, 5),
                "state": state,
                "county": county,
            }
        series_by_well[wid].append(obs)

    records: list[list[object]] = []
    multi_date_wells = 0
    crossings = {
        "10": {"first_to_last_up": 0, "first_to_last_down": 0, "any_consecutive": 0},
        "50": {"first_to_last_up": 0, "first_to_last_down": 0, "any_consecutive": 0},
    }
    latest_class_10 = collections.Counter()
    latest_class_50 = collections.Counter()
    all_dates: list[str] = []

    for wid in sorted(wells):
        info = wells[wid]
        by_date: dict[str, list[Obs]] = collections.defaultdict(list)
        for obs in series_by_well[wid]:
            by_date[obs.date].append(obs)
            all_dates.append(obs.date)

        dates = sorted(by_date)
        for same_day_items in by_date.values():
            if len(same_day_items) > 1:
                duplicate_site_date_groups += 1
                discarded_same_day_rows += len(same_day_items) - 1
        chosen_series = [select_same_day(by_date[d]) for d in dates]
        resolved_site_date_observations += len(chosen_series)
        first_obs = chosen_series[0]
        latest_obs = chosen_series[-1]

        latest_class_10[classify_obs(latest_obs, 10.0)] += 1
        latest_class_50[classify_obs(latest_obs, 50.0)] += 1

        crossed_10 = 0
        if len(dates) >= 2:
            multi_date_wells += 1
            for th_str, th in (("10", 10.0), ("50", 50.0)):
                # Only determinate classifications participate in threshold crossings
                det_series = [
                    c for c in (classify_obs(o, th) for o in chosen_series) if c != "indeterminate"
                ]
                if len(det_series) >= 2:
                    if det_series[0] == "at_or_below" and det_series[-1] == "exceeds":
                        crossings[th_str]["first_to_last_up"] += 1
                    elif det_series[0] == "exceeds" and det_series[-1] == "at_or_below":
                        crossings[th_str]["first_to_last_down"] += 1
                    if any(det_series[i] != det_series[i + 1] for i in range(len(det_series) - 1)):
                        crossings[th_str]["any_consecutive"] += 1
                        if th == 10.0:
                            crossed_10 = 1

        latest_num = (
            round(latest_obs.value_ug_l, 3)
            if latest_obs.detected and latest_obs.value_ug_l is not None
            else (
                round(latest_obs.detection_limit_ug_l, 3)
                if latest_obs.detection_limit_ug_l is not None
                else None
            )
        )
        first_num = (
            round(first_obs.value_ug_l, 3)
            if first_obs.detected and first_obs.value_ug_l is not None
            else (
                round(first_obs.detection_limit_ug_l, 3)
                if first_obs.detection_limit_ug_l is not None
                else None
            )
        )

        # Compact well record:
        # [well_id, lat, lon, norm_value_or_dl_ug_l, censored(0/1), county_state, latest_date,
        #  sample_dates_count, first_value_or_dl, crossed_10(0/1), status, qualifier, orig_unit, orig_value_or_dl]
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
                f"{info['county']}, {info['state']}",
                latest_obs.date,
                len(dates),
                first_num,
                crossed_10,
                latest_obs.status,
                latest_obs.qualifier,
                latest_obs.original_unit,
                orig_out,
            ]
        )

    if not records:
        raise ValueError(
            "The input snapshot produced no retained groundwater wells; refusing to write empty outputs"
        )

    if len(records) >= 2:
        # Each pair contributes to both sites' nearest-neighbor minima. Scan each
        # unordered pair once to avoid computing the same Haversine distance twice.
        nearest = [float("inf")] * len(records)
        for i, a in enumerate(records[:-1]):
            lat_a, lon_a = float(a[1]), float(a[2])
            for j in range(i + 1, len(records)):
                b = records[j]
                distance = haversine_m(lat_a, lon_a, float(b[1]), float(b[2]))
                if distance < nearest[i]:
                    nearest[i] = distance
                if distance < nearest[j]:
                    nearest[j] = distance
        nn_dists = sorted(nearest)
    else:
        nn_dists = [0.0]

    det_10 = latest_class_10["exceeds"] + latest_class_10["at_or_below"]
    det_50 = latest_class_50["exceeds"] + latest_class_50["at_or_below"]
    wells_by_state = collections.Counter(str(info["state"]) for info in wells.values())
    observed_codes = set(wells_by_state)
    state_count = len(observed_codes & US_STATE_CODES)
    has_dc = "DC" in observed_codes
    other_codes = sorted(observed_codes - US_STATE_CODES - {"DC", "US"})
    has_us_fallback = "US" in observed_codes
    if state_count == 50:
        geographic_coverage = "all 50 U.S. states" + (" and Washington, D.C." if has_dc else "")
    elif state_count:
        geographic_coverage = f"{state_count} U.S. states" + (" and Washington, D.C." if has_dc else "")
    elif has_dc:
        geographic_coverage = "Washington, D.C."
    else:
        geographic_coverage = "No U.S. state coverage could be inferred from the retained records"
    coverage_notes = [args.coverage_note.strip()] if args.coverage_note.strip() else []
    if other_codes:
        coverage_notes.append("Additional WQP state/jurisdiction codes present: " + ", ".join(other_codes) + ".")
    if has_us_fallback:
        coverage_notes.append(
            f"{wells_by_state['US']} retained wells have no state code and use the US fallback label."
        )
    coverage_note = " ".join(coverage_notes)
    source_sha256 = hashlib.sha256(args.csv_path.read_bytes()).hexdigest()
    median_nn = round(nn_dists[len(nn_dists) // 2], 1)

    metadata = {
        "dataset_id": "usgs-wqp-wqx3-us-2018-2025",
        "title": "USGS Water Quality Portal (WQX 3.0) Groundwater Arsenic — National NWIS extract (2018–2025)",
        "geographic_coverage": geographic_coverage,
        "coverage_note": coverage_note,
        "citation": (
            "U.S. Geological Survey (USGS) via National Water Quality Monitoring Council "
            "Water Quality Portal (WQX 3.0), nationwide NWIS groundwater arsenic extract "
            "(2018–2025); accessed from the official WQP API."
        ),
        "source_url": "https://www.waterqualitydata.us/",
        "api_query": args.api_query,
        "raw_csv_sha256": source_sha256,
        "license": "U.S. Government Public Domain (17 U.S.C. 105)",
        "method": "lab",
        "instrument": "Methods as reported on individual USGS NWIS/WQP records; this extract can include multiple methods.",
        "censoring_policy": (
            "Non-detects preserve original qualifier ('<'), original measured value/limit, original unit, "
            "and Censoring Level detection limit (normalized to ug/L) without zero substitution. "
            "Non-detects with DL > threshold or missing DL are classified as 'indeterminate' and excluded "
            "from exceedance denominators; temporal threshold crossings count transitions between "
            "consecutive determinate observations (excluding indeterminate non-detects)."
        ),
        "raw_rows": len(raw_rows),
        "retained_measurements": retained_measurements,
        "retained_wells": len(records),
        "excluded_non_groundwater": excluded_non_groundwater,
        "excluded_systematic_contamination": excluded_contaminated_qc,
        "excluded_blank_or_unknown_unit": excluded_blank_or_unknown_unit,
        "excluded_invalid_coord_or_value": excluded_invalid_coord_or_value,
        "non_detect_measurements": non_detect_measurements,
        "indeterminate_observations": {"10": indeterminate_obs_10, "50": indeterminate_obs_50},
        "provisional_measurements": provisional_measurements,
        "measurement_status_counts": dict(sorted(measurement_status_counts.items())),
        "date_range": [min(all_dates), max(all_dates)] if all_dates else [],
        "measurements_by_state": dict(states),
        "wells_by_state": dict(sorted(wells_by_state.items())),
        "same_day_duplicate_groups": duplicate_site_date_groups,
        "same_day_discarded_rows": discarded_same_day_rows,
        "resolved_site_date_observations": resolved_site_date_observations,
        "multi_date_wells": multi_date_wells,
        "temporal_crossings": crossings,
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
        "spatial_density_assessment": {
            "median_nearest_neighbor_m": median_nn,
            "within_100m_count": sum(d <= 100.0 for d in nn_dists),
            "within_200m_count": sum(d <= 200.0 for d in nn_dists),
            "supports_neighborhood_optimization": False,
            "reason": (
                f"National USGS NWIS monitoring network (median {round(median_nn):,} m "
                "nearest-neighbor spacing; monitoring/observation wells, not household drinking wells). "
                "Neighborhood switching optimization is disabled."
            ),
        },
    }

    args.output_dir.mkdir(parents=True, exist_ok=True)
    (args.output_dir / "usgs_wqp.json").write_text(
        json.dumps(records, separators=(",", ":")), encoding="utf-8"
    )
    (args.output_dir / "usgs_wqp_meta.json").write_text(
        json.dumps(metadata, indent=2) + "\n", encoding="utf-8"
    )
    print(json.dumps(metadata, indent=2))


if __name__ == "__main__":
    main()
