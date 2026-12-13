#!/usr/bin/env python3
"""Canonical Bangladesh (Araihazar) preprocessing pipeline.

Usage (from repo root):
    python3 scripts/preprocess_data.py path/to/Dataset2.csv

Source:
    M. Y. Jameel (2021), Groundwater arsenic measurements from Araihazar,
    Bangladesh (Dataset 2), HydroShare, CC BY 4.0.
    DOI: https://doi.org/10.4211/hs.8e1373d87419447c945625af13f0a2ea

Exclusion criteria:
    - Exclude rows with missing or non-finite coordinates, or coordinates outside
      WGS 84 bounds (lat in [-90, 90], lon in [-180, 180]).
    - Exclude rows with missing, non-finite, or negative As_ppb.
    - Exclude rows with empty or duplicate Well_ID.
    - Do NOT exclude valid geolocated rows based on the Year column (well
      installation year, not sample collection date).
"""

from __future__ import annotations

import collections
import csv
import json
import math
import sys
from pathlib import Path


def parse_finite(raw: str | None) -> float | None:
    if raw is None or not raw.strip():
        return None
    try:
        value = float(raw.strip())
    except ValueError:
        return None
    return value if math.isfinite(value) else None


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit("Usage: python3 scripts/preprocess_data.py path/to/Dataset2.csv")

    csv_path = Path(sys.argv[1])
    with csv_path.open(encoding="utf-8-sig", newline="") as source:
        rows = list(csv.DictReader(source))

    points: list[list[object]] = []
    villages: dict[str, str] = {}
    seen_ids: set[str] = set()
    coord_counts: collections.Counter[tuple[float, float]] = collections.Counter()

    excluded_missing_or_invalid_coords = 0
    excluded_invalid_arsenic = 0
    excluded_missing_or_duplicate_id = 0
    blank_or_na_install_year_retained = 0

    for row in rows:
        lat = parse_finite(row.get("Latitude"))
        lon = parse_finite(row.get("Longitude"))
        if lat is None or lon is None or not (-90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0):
            excluded_missing_or_invalid_coords += 1
            continue

        arsenic = parse_finite(row.get("As_ppb"))
        if arsenic is None or arsenic < 0.0:
            excluded_invalid_arsenic += 1
            continue

        well_id = (row.get("Well_ID") or "").strip()
        if not well_id or well_id in seen_ids:
            excluded_missing_or_duplicate_id += 1
            continue

        seen_ids.add(well_id)
        year_marker = (row.get("Year") or "").strip().casefold()
        if not year_marker or year_marker == "n.a":
            blank_or_na_install_year_retained += 1

        coord_counts[(lat, lon)] += 1
        points.append([well_id, lat, lon, arsenic])
        village = (row.get("Village") or "").strip().title()
        villages[f"BD-{well_id}"] = village

    duplicate_coord_pairs = sum(1 for c in coord_counts.values() if c > 1)
    wells_sharing_coords = sum(c for c in coord_counts.values() if c > 1)

    values = [float(p[3]) for p in points]
    metadata = {
        "dataset_id": "hydroshare-arai-2021-dataset-2",
        "title": "Groundwater arsenic measurements from Araihazar, Bangladesh (Dataset 2)",
        "citation": (
            "Jameel, M. Y. (2021). Groundwater arsenic measurements from Araihazar, "
            "Bangladesh. HydroShare. https://doi.org/10.4211/hs.8e1373d87419447c945625af13f0a2ea"
        ),
        "doi": "https://doi.org/10.4211/hs.8e1373d87419447c945625af13f0a2ea",
        "license": "CC BY 4.0",
        "license_url": "https://creativecommons.org/licenses/by/4.0/",
        "source_unit": "ppb",
        "unit_note": (
            "Reported in ppb; interpreted 1:1 as ug/L for dilute groundwater in this "
            "historical screening demonstration."
        ),
        "date_note": (
            "Individual sample collection dates are not established by Dataset2.csv. "
            "The Year column records well installation year and is not treated as a test date."
        ),
        "raw_rows": len(rows),
        "retained_wells": len(points),
        "excluded_missing_or_invalid_coords": excluded_missing_or_invalid_coords,
        "excluded_invalid_arsenic": excluded_invalid_arsenic,
        "excluded_missing_or_duplicate_id": excluded_missing_or_duplicate_id,
        "blank_or_na_install_year_retained": blank_or_na_install_year_retained,
        "duplicate_coordinate_pairs": duplicate_coord_pairs,
        "wells_sharing_exact_coordinates": wells_sharing_coords,
        "threshold_counts_ug_l": {
            "at_or_below_10": sum(v <= 10.0 for v in values),
            "above_10": sum(v > 10.0 for v in values),
            "above_10_through_50": sum(10.0 < v <= 50.0 for v in values),
            "above_50": sum(v > 50.0 for v in values),
        },
    }

    assert len(points) == 6595, f"Expected 6595 retained wells, got {len(points)}"
    assert excluded_missing_or_invalid_coords == 10
    assert excluded_invalid_arsenic == 0
    assert excluded_missing_or_duplicate_id == 0

    Path("src/data/bd.json").write_text(
        json.dumps(points, separators=(",", ":")), encoding="utf-8"
    )
    Path("src/data/villages.json").write_text(
        json.dumps(villages, separators=(",", ":")), encoding="utf-8"
    )
    Path("src/data/bd_meta.json").write_text(
        json.dumps(metadata, indent=2) + "\n", encoding="utf-8"
    )
    print(json.dumps(metadata, indent=2))


if __name__ == "__main__":
    main()
