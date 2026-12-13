#!/usr/bin/env python3
"""Build compact map assets for the BGS Bangladesh Special Study and BWDB surveys.

Usage (from the repository root):
    python scripts/preprocess_bgs_additional.py \
        path/to/special-study-areas.csv path/to/bwdb-network.csv

The two CSVs are public downloads linked from the BGS Bangladesh reports and data
page. BGS permits reproduction when its required acknowledgement or the WC/00/19
report citation is included. Output rows use the same 12-field schema as
``bgs_national.json``:
    [sample_id, lat, lon, As_value_or_DL_ug_l, censored_0_1, district,
     well_type, depth_m, sample_date_iso, Fe_mg_l, Mn_mg_l, qualifier]

Only arsenic, coordinates, sample date, and a few compact well descriptors are
retained in the client bundle. The original full-chemistry CSVs remain the
authoritative source for other analytes.
"""

from __future__ import annotations

import argparse
import collections
import csv
import json
import math
import re
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPT_DIR))
from preprocess_bgs import (  # noqa: E402
    BGS_CENSORING_POLICY,
    BGS_CITATION,
    BGS_LICENSE,
    classify_bgs,
    haversine_m,
    parse_optional_float,
    parse_value_or_censored,
    read_bgs_csv,
)

INVENTORY_URL = (
    "https://www.bgs.ac.uk/groundwater/quality/groundwater-and-health/"
    "arsenic-contamination-of-groundwater/bangladesh-reports/"
)


def parse_bgs_date(raw: str | None) -> str:
    """Parse BGS DD/MM/YYYY and DD/MM/YY date labels without guessing dates."""
    if not raw or not raw.strip():
        return ""
    text = raw.strip()
    match = re.fullmatch(r"(\d{1,2})/(\d{1,2})/(\d{2,4})", text)
    if not match:
        return text
    day, month, year = (int(part) for part in match.groups())
    if year < 100:
        # These BWDB dates are 1998–1999; applying the explicit 19xx century
        # avoids Python's platform-dependent two-digit date pivot.
        year += 1900
    if not (1900 <= year <= 2030 and 1 <= month <= 12 and 1 <= day <= 31):
        return ""
    return f"{year:04d}-{month:02d}-{day:02d}"


def process_dataset(
    csv_path: Path,
    output_dir: Path,
    *,
    dataset_id: str,
    title: str,
    output_name: str,
    source_url: str,
    analyte_field: str,
    expected_records: int,
    exclude_non_well: bool,
    survey_note: str,
) -> dict[str, object]:
    headers, units, rows = read_bgs_csv(csv_path)
    if analyte_field not in headers:
        raise ValueError(f"{csv_path}: expected analyte column {analyte_field!r}")
    if not units or analyte_field not in headers:
        raise ValueError(f"{csv_path}: missing units row for {analyte_field}")
    analyte_unit = units[headers.index(analyte_field)].strip()
    if analyte_unit.casefold() not in {"ug/l", "µg/l", "μg/l"}:
        raise ValueError(
            f"{csv_path}: expected arsenic in ug/L, found {analyte_unit!r}"
        )

    records: list[list[object]] = []
    source_records = 0
    excluded_invalid = 0
    excluded_non_well_count = 0
    non_well_sample_ids: list[str] = []
    dates: list[str] = []
    districts: collections.Counter[str] = collections.Counter()
    well_types: collections.Counter[str] = collections.Counter()
    censored_count = 0
    censored_dls: collections.Counter[float] = collections.Counter()
    class_10: collections.Counter[str] = collections.Counter()
    class_50: collections.Counter[str] = collections.Counter()
    seen_ids: set[str] = set()

    for row in rows:
        sample_id = (row.get("SAMPLE_ID") or "").strip()
        if not sample_id:
            continue
        source_records += 1
        if sample_id in seen_ids:
            excluded_invalid += 1
            continue
        seen_ids.add(sample_id)

        well_type = (row.get("WELL_TYPE") or "").strip() or "unknown"
        if exclude_non_well and well_type.casefold() == "river sample":
            excluded_non_well_count += 1
            non_well_sample_ids.append(sample_id)
            continue

        try:
            latitude = float((row.get("LAT_DEG") or "").strip())
            longitude = float((row.get("LONG_DEG") or "").strip())
            if not (
                math.isfinite(latitude)
                and math.isfinite(longitude)
                and -90.0 <= latitude <= 90.0
                and -180.0 <= longitude <= 180.0
            ):
                raise ValueError
        except ValueError:
            excluded_invalid += 1
            continue

        value, censored, detection_limit, qualifier = parse_value_or_censored(
            row.get(analyte_field)
        )
        if not censored and value is None:
            excluded_invalid += 1
            continue
        if censored:
            censored_count += 1
            if detection_limit is not None:
                censored_dls[detection_limit] += 1

        class_10[classify_bgs(value, censored, detection_limit, 10.0)] += 1
        class_50[classify_bgs(value, censored, detection_limit, 50.0)] += 1

        district = (row.get("DISTRICT") or "").strip() or "Unrecorded"
        well_type = well_type or "unknown"
        depth_m = parse_optional_float(row.get("WELL_DEPTH"))
        date_iso = parse_bgs_date(row.get("SAMPLE_DATE"))
        if date_iso:
            dates.append(date_iso)
        iron = parse_optional_float(row.get("Fe"))
        manganese = parse_optional_float(row.get("Mn"))
        districts[district] += 1
        well_types[well_type] += 1

        value_or_dl = (
            round(detection_limit, 3)
            if censored and detection_limit is not None
            else round(value, 3) if value is not None else None
        )
        records.append(
            [
                sample_id,
                round(latitude, 5),
                round(longitude, 5),
                value_or_dl,
                1 if censored else 0,
                district,
                well_type,
                depth_m,
                date_iso,
                iron,
                manganese,
                qualifier,
            ]
        )

    if source_records != expected_records:
        raise ValueError(
            f"{csv_path}: expected {expected_records} source records, found {source_records}"
        )
    if len(records) + excluded_invalid + excluded_non_well_count != source_records:
        raise ValueError(f"{csv_path}: source records do not reconcile after filtering")

    nn_distances = sorted(
        min(
            haversine_m(float(source[1]), float(source[2]), float(other[1]), float(other[2]))
            for other_index, other in enumerate(records)
            if source_index != other_index
        )
        for source_index, source in enumerate(records)
    ) if len(records) >= 2 else [0.0]
    sorted_dates = sorted(d for d in dates if len(d) == 10)
    determinate_10 = class_10["at_or_below"] + class_10["exceeds"]
    determinate_50 = class_50["at_or_below"] + class_50["exceeds"]

    metadata: dict[str, object] = {
        "dataset_id": dataset_id,
        "title": title,
        "citation": BGS_CITATION,
        "source_url": source_url,
        "inventory_url": INVENTORY_URL,
        "license": BGS_LICENSE,
        "required_acknowledgement": (
            "This material was produced by the British Geological Survey and the Department "
            "of Public Health Engineering (Bangladesh) undertaking a project funded by the UK "
            "Department for International Development (DFID). Any views expressed are not "
            "necessarily those of DFID."
        ),
        "method": "lab",
        "analyte_field": analyte_field,
        "source_unit": "ug/L",
        "censoring_policy": BGS_CENSORING_POLICY,
        "survey_note": survey_note,
        "raw_rows": source_records,
        "retained_boreholes": len(records),
        "excluded_invalid": excluded_invalid,
        "excluded_non_well_samples": excluded_non_well_count,
        "excluded_non_well_sample_ids": non_well_sample_ids,
        "district_count": len(districts),
        "district_counts": dict(sorted(districts.items())),
        "well_type_counts": dict(well_types.most_common()),
        "censored_below_dl_count": censored_count,
        "censored_detection_limits_ug_l": {
            str(limit): count for limit, count in sorted(censored_dls.items())
        },
        "date_range": [sorted_dates[0], sorted_dates[-1]] if sorted_dates else [],
        "threshold_counts_ug_l": {
            "at_or_below_10": class_10["at_or_below"],
            "above_10": class_10["exceeds"],
            "indeterminate_10": class_10["indeterminate"],
            "determinate_pct_above_10": round(
                100.0 * class_10["exceeds"] / determinate_10, 1
            ) if determinate_10 else 0.0,
            "at_or_below_50": class_50["at_or_below"],
            "above_50": class_50["exceeds"],
            "indeterminate_50": class_50["indeterminate"],
            "determinate_pct_above_50": round(
                100.0 * class_50["exceeds"] / determinate_50, 1
            ) if determinate_50 else 0.0,
        },
        "spatial_density_assessment": {
            "median_nearest_neighbor_m": round(nn_distances[len(nn_distances) // 2], 1),
            "within_100m_count": sum(distance <= 100.0 for distance in nn_distances),
            "within_200m_count": sum(distance <= 200.0 for distance in nn_distances),
            "supports_neighborhood_optimization": False,
            "reason": (
                "Historical multi-area survey points are retained for evidence review and "
                "regional comparison. Coordinates, ownership, access, and current well status "
                "are not verified for household-level switching recommendations."
            ),
        },
    }

    output_dir.mkdir(parents=True, exist_ok=True)
    (output_dir / f"{output_name}.json").write_text(
        json.dumps(records, separators=(",", ":")), encoding="utf-8"
    )
    (output_dir / f"{output_name}_meta.json").write_text(
        json.dumps(metadata, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    print(json.dumps(metadata, indent=2, ensure_ascii=False))
    return metadata


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("special_csv", type=Path)
    parser.add_argument("bwdb_csv", type=Path)
    parser.add_argument("--output-dir", type=Path, default=Path("src/data"))
    args = parser.parse_args()

    process_dataset(
        args.special_csv,
        args.output_dir,
        dataset_id="bgs-dphe-special-study-areas-2001",
        title="BGS/DPHE Special Study Areas, Bangladesh (1997–1999)",
        output_name="bgs_special",
        source_url="https://www.bgs.ac.uk/groundwater/download/bangladesh-special-study-areas/",
        analyte_field="AsTot",
        expected_records=271,
        exclude_non_well=True,
        survey_note=(
            "Three upazila study areas: Nawabganj (now Chapai Nawabganj), Faridpur, and "
            "Lakshmipur. The source CSV includes one explicitly labelled river sample; it is "
            "excluded from the well-point asset."
        ),
    )
    process_dataset(
        args.bwdb_csv,
        args.output_dir,
        dataset_id="bgs-bwdb-water-quality-network-2001",
        title="BGS/DPHE Survey of BWDB Water-Quality Monitoring Network, Bangladesh (1998–1999)",
        output_name="bgs_bwdb",
        source_url="https://www.bgs.ac.uk/groundwater/download/bwdb-water-quality-monitoring-network/",
        analyte_field="As",
        expected_records=113,
        exclude_non_well=False,
        survey_note=(
            "113 BWDB water-quality network boreholes sampled mainly May–July 1998; 11 north-east "
            "samples were collected in 1999. These are monitoring stations, not a representative "
            "sample of household drinking-water wells."
        ),
    )


if __name__ == "__main__":
    main()
