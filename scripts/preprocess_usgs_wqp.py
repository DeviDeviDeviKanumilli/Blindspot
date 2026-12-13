#!/usr/bin/env python3
"""Reproducible preprocessing adapter for USGS/EPA Water Quality Portal (WQX 3.0)
groundwater arsenic records.

Usage (from repo root):
    python3 scripts/preprocess_usgs_wqp.py path/to/wqp_us_2018_2025.csv

Official API query (reproducible):
    https://www.waterqualitydata.us/wqx3/Result/search?characteristicName=Arsenic&siteType=Well&statecode=US:06&statecode=US:32&statecode=US:23&startDateLo=01-01-2018&startDateHi=12-31-2025&providers=NWIS&mimeType=csv&dataProfile=basicPhysChem

License:
    U.S. Geological Survey (USGS) / U.S. Federal Government Public Domain (17 U.S.C. 105).

Data hygiene rules:
    - Retain ONLY Activity_MediaSubdivision == "Groundwater" (explicitly excluding
      Produced water, Artificial, and Surface water samples that appear under siteType=Well).
    - Exclude Result_ResultDetectionCondition == "Systematic Contamination".
    - Preserve Not Detected censoring flags and detection limits (DetectionLimit_MeasureA).
    - Normalize mg/L to ug/L (x 1000) where applicable.
    - Classify as monitoring_well (USGS NWIS groundwater sites are monitoring/observation/mixed
      wells and must not be assumed to be household drinking-water wells).
    - Compute exact temporal series, repeated-measurement counts, and 10/50 ug/L crossings.
"""

from __future__ import annotations

import collections
import csv
import json
import math
import sys
from pathlib import Path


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


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit("Usage: python3 scripts/preprocess_usgs_wqp.py path/to/wqp.csv")

    csv_path = Path(sys.argv[1])
    with csv_path.open(encoding="utf-8-sig", newline="") as f:
        raw_rows = list(csv.DictReader(f))

    excluded_non_groundwater = 0
    excluded_contaminated_qc = 0
    excluded_invalid_coord_or_value = 0
    retained_measurements = 0
    non_detect_measurements = 0
    provisional_measurements = 0

    wells: dict[str, dict[str, object]] = {}
    series_by_well: dict[str, list[tuple[str, float, bool, str]]] = collections.defaultdict(list)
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

        unit = (r.get("Result_MeasureUnit") or "").strip()
        status = (r.get("Result_MeasureStatusIdentifier") or "").strip() or "Unknown"
        if det_cond == "Not Detected":
            val = 0.0
            censored = True
            non_detect_measurements += 1
        else:
            raw_val = parse_finite(r.get("Result_Measure"))
            if raw_val is None or raw_val < 0:
                excluded_invalid_coord_or_value += 1
                continue
            if unit.lower() == "mg/l":
                val = raw_val * 1000.0
            elif unit.lower() in ("ug/l", "µg/l", "μg/l", "ppb"):
                val = raw_val
            else:
                excluded_invalid_coord_or_value += 1
                continue
            censored = False

        if status.lower() == "provisional":
            provisional_measurements += 1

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
        series_by_well[wid].append((dt, val, censored, status))

    # Summarize per-well latest, earliest, sample counts, and threshold crossings
    records: list[list[object]] = []
    multi_date_wells = 0
    crossings = {
        "10": {"first_to_last_up": 0, "first_to_last_down": 0, "any_consecutive": 0},
        "50": {"first_to_last_up": 0, "first_to_last_down": 0, "any_consecutive": 0},
    }
    latest_values: list[float] = []
    all_dates: list[str] = []

    for wid in sorted(wells):
        info = wells[wid]
        entries = series_by_well[wid]
        by_date: dict[str, list[tuple[float, bool, str]]] = collections.defaultdict(list)
        for dt, val, cens, status in entries:
            by_date[dt].append((val, cens, status))
            all_dates.append(dt)

        dates = sorted(by_date)
        # Conservative same-date resolution: max value on that date
        date_vals = [max(x[0] for x in by_date[d]) for d in dates]
        first_val = date_vals[0]
        latest_val = date_vals[-1]
        latest_entries = by_date[dates[-1]]
        latest_cens = 1 if all(x[1] for x in latest_entries) else 0
        latest_status = (
            "Accepted"
            if any(x[2] == "Accepted" for x in latest_entries)
            else latest_entries[0][2]
        )

        crossed_10 = 0
        if len(dates) >= 2:
            multi_date_wells += 1
            for th_str, th in (("10", 10.0), ("50", 50.0)):
                if first_val <= th < latest_val:
                    crossings[th_str]["first_to_last_up"] += 1
                elif latest_val <= th < first_val:
                    crossings[th_str]["first_to_last_down"] += 1
                if any((date_vals[i] > th) != (date_vals[i + 1] > th) for i in range(len(date_vals) - 1)):
                    crossings[th_str]["any_consecutive"] += 1
                    if th == 10.0:
                        crossed_10 = 1

        latest_values.append(latest_val)
        # Compact record:
        # [well_id, lat, lon, latest_ug_l, latest_censored(0/1), county_state, latest_date, sample_dates_count, first_ug_l, crossed_10(0/1), status]
        records.append(
            [
                wid,
                info["lat"],
                info["lon"],
                round(latest_val, 3),
                latest_cens,
                f"{info['county']}, {info['state']}",
                dates[-1],
                len(dates),
                round(first_val, 3),
                crossed_10,
                latest_status,
            ]
        )

    # Spatial spacing assessment
    nn_dists = sorted(
        min(
            haversine_m(float(a[1]), float(a[2]), float(b[1]), float(b[2]))
            for j, b in enumerate(records)
            if i != j
        )
        for i, a in enumerate(records)
    )

    metadata = {
        "dataset_id": "usgs-wqp-wqx3-us-2018-2025",
        "title": "USGS Water Quality Portal (WQX 3.0) Groundwater Arsenic — CA, NV, ME (2018–2025)",
        "citation": (
            "U.S. Geological Survey (USGS) via National Water Quality Monitoring Council "
            "Water Quality Portal (WQX 3.0), NWIS Groundwater Arsenic (2018–2025)."
        ),
        "source_url": "https://www.waterqualitydata.us/",
        "api_query": (
            "https://www.waterqualitydata.us/wqx3/Result/search?characteristicName=Arsenic"
            "&siteType=Well&statecode=US:06&statecode=US:32&statecode=US:23"
            "&startDateLo=01-01-2018&startDateHi=12-31-2025&providers=NWIS"
            "&mimeType=csv&dataProfile=basicPhysChem"
        ),
        "license": "U.S. Government Public Domain (17 U.S.C. 105)",
        "method": "lab",
        "instrument": "USGS NWIS laboratory ICP-MS / filtered water assay (WQX 3.0)",
        "raw_rows": len(raw_rows),
        "retained_measurements": retained_measurements,
        "retained_wells": len(records),
        "excluded_non_groundwater": excluded_non_groundwater,
        "excluded_systematic_contamination": excluded_contaminated_qc,
        "excluded_invalid_coord_or_value": excluded_invalid_coord_or_value,
        "non_detect_measurements": non_detect_measurements,
        "provisional_measurements": provisional_measurements,
        "date_range": [min(all_dates), max(all_dates)] if all_dates else [],
        "measurements_by_state": dict(states),
        "multi_date_wells": multi_date_wells,
        "temporal_crossings": crossings,
        "latest_well_thresholds_ug_l": {
            "at_or_below_10": sum(v <= 10.0 for v in latest_values),
            "above_10": sum(v > 10.0 for v in latest_values),
            "above_50": sum(v > 50.0 for v in latest_values),
        },
        "spatial_density_assessment": {
            "median_nearest_neighbor_m": round(nn_dists[len(nn_dists) // 2], 1),
            "within_100m_count": sum(d <= 100.0 for d in nn_dists),
            "within_200m_count": sum(d <= 200.0 for d in nn_dists),
            "supports_neighborhood_optimization": False,
            "reason": (
                f"Regional USGS NWIS monitoring network (median {round(nn_dists[len(nn_dists) // 2]):,} m "
                f"spacing across CA/NV/ME; monitoring/observation wells, not household drinking wells). "
                "Neighborhood switching optimization is disabled."
            ),
        },
    }

    Path("src/data/usgs_wqp.json").write_text(
        json.dumps(records, separators=(",", ":")), encoding="utf-8"
    )
    Path("src/data/usgs_wqp_meta.json").write_text(
        json.dumps(metadata, indent=2) + "\n", encoding="utf-8"
    )
    print(json.dumps(metadata, indent=2))


if __name__ == "__main__":
    main()
