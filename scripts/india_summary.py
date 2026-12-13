#!/usr/bin/env python3
"""Generate aggregate India CGWB 2024 seasonal transitions only.

Do not redistribute the raw individual monitoring-station records unless
redistribution rights for the processed derivative are confirmed.

Usage (from repo root):
    python3 scripts/india_summary.py path/to/CGWB_Groundwater_Quality_2024_Cleaned.csv

Pairing rule:
    Group rows by trimmed exact (State, Station, Latitude, Longitude) where all
    four fields are non-empty. Retain a station only if it has exactly 2 rows
    in the file: 1 Pre-Monsoon and 1 Post-Monsoon, both with finite positive
    in-range coordinates and finite non-negative numeric As_ppb. Ambiguous
    duplicate groups are excluded rather than averaged.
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
        raise SystemExit(
            "Usage: python3 scripts/india_summary.py path/to/CGWB_Groundwater_Quality_2024_Cleaned.csv"
        )

    csv_path = Path(sys.argv[1])
    stations: dict[tuple[str, str, str, str], list[dict[str, str]]] = collections.defaultdict(list)
    raw_rows = 0
    excluded_missing_identity = 0

    with csv_path.open(encoding="utf-8-sig", newline="") as handle:
        for row in csv.DictReader(handle):
            raw_rows += 1
            key = tuple((row.get(k) or "").strip() for k in ("State", "Station", "Latitude", "Longitude"))
            if all(key):
                stations[key].append(row)
            else:
                excluded_missing_identity += 1

    pairs: list[tuple[float, float]] = []
    excluded_ambiguous_groups = 0
    excluded_unpaired_or_invalid = 0

    for key, rows in stations.items():
        if len(rows) > 2:
            excluded_ambiguous_groups += 1
            continue
        if len(rows) != 2:
            excluded_unpaired_or_invalid += 1
            continue

        by_season: dict[str, dict[str, str]] = {}
        for row in rows:
            season = (row.get("Season") or "").strip()
            by_season[season] = row
        if set(by_season) != {"Pre-Monsoon", "Post-Monsoon"}:
            excluded_ambiguous_groups += 1
            continue

        lat = parse_finite(key[2])
        lon = parse_finite(key[3])
        pre_val = parse_finite(by_season["Pre-Monsoon"].get("As_ppb"))
        post_val = parse_finite(by_season["Post-Monsoon"].get("As_ppb"))
        if (
            lat is None
            or lon is None
            or not (0.0 < lat <= 90.0 and 0.0 < lon <= 180.0)
            or pre_val is None
            or post_val is None
            or pre_val < 0.0
            or post_val < 0.0
        ):
            excluded_unpaired_or_invalid += 1
            continue

        pairs.append((pre_val, post_val))

    def summary(threshold: int) -> dict[str, int]:
        up = sum(a <= threshold < b for a, b in pairs)
        down = sum(b <= threshold < a for a, b in pairs)
        return {
            "total": len(pairs),
            "before": sum(a > threshold for a, b in pairs),
            "after": sum(b > threshold for a, b in pairs),
            "up": up,
            "down": down,
            "total_crossings": up + down,
        }

    s10 = summary(10)
    s50 = summary(50)
    assert s10 == {
        "total": 2007,
        "before": 85,
        "after": 45,
        "up": 13,
        "down": 53,
        "total_crossings": 66,
    }, f"Unexpected 10 ug/L summary: {s10}"
    assert s50 == {
        "total": 2007,
        "before": 28,
        "after": 15,
        "up": 6,
        "down": 19,
        "total_crossings": 25,
    }, f"Unexpected 50 ug/L summary: {s50}"

    output = {
        "10": s10,
        "50": s50,
        "meta": {
            "source_agency": "Central Ground Water Board (CGWB), India",
            "official_url": "https://cgwb.gov.in/en/ground-water-quality",
            "processed_csv_url": (
                "https://github.com/josharu/Ground-Water-Analysis-in-India/blob/main/"
                "data/processed/CGWB_Groundwater_Quality_2024_Cleaned.csv"
            ),
            "raw_rows": raw_rows,
            "matched_pairs": len(pairs),
            "excluded_missing_identity": excluded_missing_identity,
            "excluded_ambiguous_groups": excluded_ambiguous_groups,
            "excluded_unpaired_or_invalid": excluded_unpaired_or_invalid,
            "pre_monsoon_zero_count": sum(a == 0.0 for a, _ in pairs),
            "post_monsoon_zero_count": sum(b == 0.0 for _, b in pairs),
            "pairing_rule": (
                "Exact trimmed (State, Station, Latitude, Longitude) with exactly one "
                "Pre-Monsoon and one Post-Monsoon numeric As_ppb observation; ambiguous "
                "groups excluded. Monitoring stations only; not household drinking wells."
            ),
            "zero_value_note": (
                "Reported 0.0 ppb values likely include non-detect or below-detection-limit "
                "entries and are preserved as reported without imputation."
            ),
        },
    }
    Path("src/data/transitions.json").write_text(
        json.dumps(output, indent=2) + "\n", encoding="utf-8"
    )
    print(json.dumps(output, indent=2))


if __name__ == "__main__":
    main()
