#!/usr/bin/env python3
"""Reproducible preprocessing adapter for Eawag global groundwater arsenic synthesis
(Podgorski & Berg 2020, Science).

Usage (from repo root):
    python3 scripts/preprocess_eawag.py path/to/eawag/data.zip

Source:
    Podgorski, J., & Berg, M. (2020). Global threat of arsenic in groundwater.
    Science, 368(6493), 845-850. doi:10.1126/science.aba1510
    Dataset DOI: https://doi.org/10.25678/0001ZT
    License: CC0 1.0 Universal Public Domain Dedication
             (https://creativecommons.org/publicdomain/zero/1.0)

CRITICAL SCIENTIFIC DISTINCTION:
    arsenic_concentrations_predictor_data.csv contains 1 km^2 pixel-averaged arsenic
    concentrations compiled across global studies — NOT individual well measurements.
    These records are explicitly labeled as aggregated 1 km^2 grid pixels and
    neighborhood well-switching optimization is DISABLED.
"""

from __future__ import annotations

import collections
import csv
import io
import json
import math
import sys
import zipfile
from pathlib import Path


def macro_region(lat: float, lon: float) -> str:
    if -60 <= lat <= 15 and -85 <= lon <= -30:
        return "South America"
    if 15 < lat <= 75 and -170 <= lon <= -50:
        return "North & Central America"
    if 5 <= lat <= 38 and 60 <= lon <= 98:
        return "South Asia"
    if -12 <= lat <= 55 and 98 < lon <= 155:
        return "East & Southeast Asia"
    if 35 <= lat <= 72 and -15 <= lon <= 60:
        return "Europe & Western Eurasia"
    if 12 <= lat < 35 and 30 <= lon < 60:
        return "Middle East & North Africa"
    if -38 <= lat < 35 and -20 <= lon <= 55:
        return "Africa"
    if -50 <= lat < -10 and 110 <= lon <= 180:
        return "Oceania"
    return "Other / Global"


REGION_NAMES = [
    "South Asia",
    "East & Southeast Asia",
    "North & Central America",
    "Europe & Western Eurasia",
    "South America",
    "Africa",
    "Middle East & North Africa",
    "Oceania",
    "Other / Global",
]
REGION_INDEX = {name: i for i, name in enumerate(REGION_NAMES)}


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit("Usage: python3 scripts/preprocess_eawag.py path/to/data.zip")

    zip_path = Path(sys.argv[1])
    records: list[list[object]] = []
    excluded = 0
    regions: dict[str, dict[str, int]] = collections.defaultdict(
        lambda: {"total": 0, "gt10": 0, "gt50": 0}
    )

    with zipfile.ZipFile(zip_path) as archive:
        with archive.open("data/arsenic_concentrations_predictor_data.csv") as raw_stream:
            reader = csv.DictReader(io.TextIOWrapper(raw_stream, encoding="utf-8-sig", errors="replace"))
            raw_rows = 0
            for idx, r in enumerate(reader, start=1):
                raw_rows += 1
                try:
                    lat = float((r.get("Latitude") or "").strip())
                    lon = float((r.get("Longitude") or "").strip())
                    as_ppb = float((r.get("As_ppb") or "").strip())
                    if not (
                        math.isfinite(lat)
                        and math.isfinite(lon)
                        and math.isfinite(as_ppb)
                        and -90 <= lat <= 90
                        and -180 <= lon <= 180
                        and as_ppb >= 0
                    ):
                        excluded += 1
                        continue
                except ValueError:
                    excluded += 1
                    continue

                reg = macro_region(lat, lon)
                regions[reg]["total"] += 1
                if as_ppb > 10.0:
                    regions[reg]["gt10"] += 1
                if as_ppb > 50.0:
                    regions[reg]["gt50"] += 1

                # Compact 1km2 pixel record: [pixel_idx, lat, lon, as_ppb, region_index]
                records.append([idx, round(lat, 3), round(lon, 3), round(as_ppb, 1), REGION_INDEX[reg]])

        gw_util_count = 0
        with archive.open("data/groundwater_utilization_by_country.csv") as util_stream:
            util_reader = csv.DictReader(io.TextIOWrapper(util_stream, encoding="utf-8-sig", errors="replace"))
            gw_util_count = sum(1 for _ in util_reader)

    values = [float(r[3]) for r in records]
    region_summary = [
        {
            "region": reg,
            "pixels": stats["total"],
            "above_10": stats["gt10"],
            "above_50": stats["gt50"],
            "pct_above_10": round(100.0 * stats["gt10"] / stats["total"], 1),
        }
        for reg, stats in sorted(regions.items(), key=lambda kv: -kv[1]["gt10"])
    ]

    metadata = {
        "dataset_id": "eawag-global-arsenic-2020",
        "title": "Eawag Global Groundwater Arsenic Synthesis — 1 km² Pixel Averages (Podgorski & Berg 2020)",
        "citation": (
            "Podgorski, J., & Berg, M. (2020). Global threat of arsenic in groundwater. "
            "Science, 368(6493), 845-850. https://doi.org/10.1126/science.aba1510; "
            "Eawag ERIC Open https://doi.org/10.25678/0001ZT"
        ),
        "doi": "https://doi.org/10.25678/0001ZT",
        "source_url": "https://opendata.eawag.ch/dataset/global-threat-of-arsenic-in-groundwater",
        "license": "CC0 1.0 Universal (Public Domain Dedication)",
        "license_url": "https://creativecommons.org/publicdomain/zero/1.0",
        "raw_rows": raw_rows,
        "retained_pixels": len(records),
        "excluded_invalid": excluded,
        "country_utilization_rows": gw_util_count,
        "aggregation_warning": (
            "Each record is a 1 km² spatial pixel average compiled from 80+ global studies, "
            "NOT an individual well measurement. Do not interpret pixel values as individual "
            "drinking-water wells or run local well-switching optimization."
        ),
        "threshold_counts_ug_l": {
            "at_or_below_10": sum(v <= 10.0 for v in values),
            "above_10": sum(v > 10.0 for v in values),
            "above_50": sum(v > 50.0 for v in values),
        },
        "region_names": REGION_NAMES,
        "regional_summary": region_summary,
        "supports_neighborhood_optimization": False,
    }

    Path("src/data/eawag_global.json").write_text(
        json.dumps(records, separators=(",", ":")), encoding="utf-8"
    )
    Path("src/data/eawag_global_meta.json").write_text(
        json.dumps(metadata, indent=2) + "\n", encoding="utf-8"
    )
    print(json.dumps(metadata, indent=2))


if __name__ == "__main__":
    main()
