#!/usr/bin/env python3
"""Convert the cited raw groundwater datasets into compact, attributable Batch JSON.

Usage (from the repository root):
    python scripts/preprocess_data.py \
        --bangladesh-csv data/raw/Dataset2.csv \
        --india-csv data/raw/CGWB_Groundwater_Quality_2024_Cleaned.csv

The source CSVs are intentionally kept out of the application bundle. Each
generated JSON file is a Batch (`sources` and `measurements`) with an additional
`metadata` object that records provenance and selection rules.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import math
import re
from collections import OrderedDict
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parents[1]
DEFAULT_BANGLADESH_CSV = ROOT / "data" / "raw" / "Dataset2.csv"
DEFAULT_INDIA_CSV = ROOT / "data" / "raw" / "CGWB_Groundwater_Quality_2024_Cleaned.csv"
DEFAULT_OUTPUT_DIR = ROOT / "src" / "data"
MAX_JSON_BYTES = 1_800_000

BANGLADESH_RESOURCE_URL = "https://www.hydroshare.org/resource/8e1373d87419447c945625af13f0a2ea/"
BANGLADESH_FILE_URL = (
    "https://www.hydroshare.org/resource/8e1373d87419447c945625af13f0a2ea/"
    "data/contents/Dataset2.csv"
)
INDIA_OFFICIAL_URL = "https://cgwb.gov.in/en/ground-water-quality"
INDIA_COPYRIGHT_URL = "https://cgwb.gov.in/en/copyright-policy"
INDIA_MIRROR_URL = (
    "https://github.com/josharu/Ground-Water-Analysis-in-India/blob/main/"
    "data/processed/CGWB_Groundwater_Quality_2024_Cleaned.csv"
)


def load_rows(path: Path) -> list[dict[str, str]]:
    with path.open("r", encoding="utf-8-sig", newline="") as stream:
        return list(csv.DictReader(stream))


def finite_number(value: str | None) -> float | None:
    if value is None or not value.strip():
        return None
    try:
        number = float(value.strip())
    except ValueError:
        return None
    return number if math.isfinite(number) else None


def compact_json(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def byte_length(value: Any) -> int:
    return len(compact_json(value).encode("utf-8"))


def split_records(
    records: list[tuple[dict[str, Any], list[dict[str, Any]]]],
    metadata: dict[str, Any],
    max_bytes: int,
) -> list[list[tuple[dict[str, Any], list[dict[str, Any]]]]]:
    """Split source/measurement pairs while respecting the minified UTF-8 cap."""
    worst_case_metadata = dict(metadata)
    worst_case_metadata["part"] = {"index": 9999, "count": 9999}
    empty_batch = {
        "metadata": worst_case_metadata,
        "sources": [],
        "measurements": [],
    }
    base_bytes = byte_length(empty_batch)
    chunks: list[list[tuple[dict[str, Any], list[dict[str, Any]]]]] = []
    current: list[tuple[dict[str, Any], list[dict[str, Any]]]] = []
    current_bytes = base_bytes
    current_measurement_count = 0

    for source, measurements in records:
        if not measurements:
            raise ValueError("Every selected source must have at least one measurement")
        item_bytes = byte_length(source) + sum(byte_length(item) for item in measurements)
        source_comma = int(bool(current))
        measurement_commas = (
            len(measurements)
            if current_measurement_count
            else max(0, len(measurements) - 1)
        )
        added_bytes = item_bytes + source_comma + measurement_commas
        if current and current_bytes + added_bytes > max_bytes:
            chunks.append(current)
            current = []
            current_bytes = base_bytes
            current_measurement_count = 0
            source_comma = 0
            measurement_commas = max(0, len(measurements) - 1)
            added_bytes = item_bytes + measurement_commas
        if current_bytes + added_bytes > max_bytes:
            raise ValueError("A single source/measurement pair exceeds the JSON size cap")
        current.append((source, measurements))
        current_bytes += added_bytes
        current_measurement_count += len(measurements)

    if current:
        chunks.append(current)
    return chunks


def build_parts(
    output_dir: Path,
    prefix: str,
    records: list[tuple[dict[str, Any], list[dict[str, Any]]]],
    metadata: dict[str, Any],
    max_bytes: int,
) -> list[tuple[Path, str]]:
    chunks = split_records(records, metadata, max_bytes)
    outputs: list[tuple[Path, str]] = []
    for index, chunk in enumerate(chunks, start=1):
        batch = {
            "metadata": {**metadata, "part": {"index": index, "count": len(chunks)}},
            "sources": [source for source, _ in chunk],
            "measurements": [measurement for _, items in chunk for measurement in items],
        }
        payload = compact_json(batch) + "\n"
        if len(payload.encode("utf-8")) > max_bytes:
            raise ValueError(f"{prefix} part {index} exceeded the configured byte cap")
        path = output_dir / f"{prefix}-{index:02d}.json"
        outputs.append((path, payload))
    return outputs


def source_record(
    *,
    source_id: str,
    external_id: str,
    country: str,
    latitude: float,
    longitude: float,
    precision: str,
    source_type: str,
) -> dict[str, Any]:
    return {
        "source_id": source_id,
        "external_id": external_id,
        "country": country,
        "latitude": latitude,
        "longitude": longitude,
        "location_precision": precision,
        "source_type": source_type,
        "ownership": "unknown",
        "sharing_status": "unknown",
        "operational_status": "unknown",
        "preferred_language": "unknown",
    }


def measurement_record(
    *,
    measurement_id: str,
    source_id: str,
    value: float,
    normalized_ug_l: float,
    original_unit: str,
    collection_date: str,
    dataset_id: str,
) -> dict[str, Any]:
    return {
        "measurement_id": measurement_id,
        "source_id": source_id,
        "analyte": "arsenic",
        "value": value,
        "original_unit": original_unit,
        "normalized_ug_l": normalized_ug_l,
        "collection_date": collection_date,
        "method": "lab",
        "verification_status": "verified",
        "dataset_id": dataset_id,
    }


def process_bangladesh(path: Path) -> tuple[list[tuple[dict[str, Any], list[dict[str, Any]]]], dict[str, Any]]:
    raw = load_rows(path)
    selected: list[tuple[dict[str, Any], list[dict[str, Any]]]] = []
    excluded_missing_coordinates = 0
    excluded_missing_year_marker = 0

    for row in raw:
        latitude = finite_number(row.get("Latitude"))
        longitude = finite_number(row.get("Longitude"))
        if (
            latitude is None
            or longitude is None
            or not -90 <= latitude <= 90
            or not -180 <= longitude <= 180
        ):
            excluded_missing_coordinates += 1
            continue

        # This cohort reproduces the 6,593-row reference analysis. The source
        # Year field is not treated as a sample collection date.
        year_marker = (row.get("Year") or "").strip().casefold()
        if not year_marker or year_marker == "n.a":
            excluded_missing_year_marker += 1
            continue

        value = finite_number(row.get("As_ppb"))
        well_id = (row.get("Well_ID") or "").strip()
        if value is None or value < 0 or not well_id:
            continue

        source_id = f"bd-arai-{well_id}"
        source = source_record(
            source_id=source_id,
            external_id=well_id,
            country="Bangladesh",
            latitude=latitude,
            longitude=longitude,
            precision="reported GPS coordinates (WGS 84)",
            source_type="drinking_well",
        )
        measurement = measurement_record(
            measurement_id=f"{source_id}-arsenic",
            source_id=source_id,
            value=value,
            normalized_ug_l=value,
            original_unit="ppb",
            collection_date="unknown",
            dataset_id="hydroshare-arai-2021-dataset-2",
        )
        selected.append((source, [measurement]))

    values = [measurements[0]["value"] for _, measurements in selected]
    metadata = {
        "dataset_id": "hydroshare-arai-2021-dataset-2",
        "title": "Groundwater arsenic measurements from Araihazar, Bangladesh (Dataset 2)",
        "citation": (
            "Jameel, M. Y. (2021). Groundwater arsenic measurements from Araihazar, "
            "Bangladesh. HydroShare. https://doi.org/10.4211/hs.8e1373d87419447c945625af13f0a2ea"
        ),
        "source_url": BANGLADESH_RESOURCE_URL,
        "raw_file_url": BANGLADESH_FILE_URL,
        "original_study": "van Geen et al. (2003), https://doi.org/10.1029/2002WR001617",
        "license": "Creative Commons Attribution 4.0 International (CC BY 4.0)",
        "license_url": "https://creativecommons.org/licenses/by/4.0/",
        "unit_note": "The HydroShare source states arsenic is in ppb (µg/L); 1 ppb is represented as 1 µg/L.",
        "date_note": "The source does not supply sample collection dates. Its Year column is not interpreted as a sample date.",
        "selection_method": (
            "Preserve source row order. Retain rows with numeric arsenic and valid coordinates; "
            "reproduce the 6,593-row reference cohort by excluding rows whose Year field is blank "
            "or N.A. No coordinates, dates, access, or operating status are imputed."
        ),
        "raw_rows": len(raw),
        "selected_wells": len(selected),
        "excluded_missing_or_invalid_coordinates": excluded_missing_coordinates,
        "excluded_blank_or_NA_year_marker": excluded_missing_year_marker,
        "threshold_counts_ug_l": {
            "above_50": sum(value > 50 for value in values),
            "above_10_through_50": sum(10 < value <= 50 for value in values),
            "at_or_below_10": sum(value <= 10 for value in values),
        },
    }
    return selected, metadata


def normalized_text(row: dict[str, str], field: str) -> str:
    return (row.get(field) or "").strip().casefold()


def india_identity(row: dict[str, str]) -> tuple[str, str, str, str, str]:
    latitude = float(row["Latitude"])
    longitude = float(row["Longitude"])
    return (
        normalized_text(row, "State"),
        normalized_text(row, "District"),
        normalized_text(row, "Station"),
        f"{round(latitude, 3):.3f}",
        f"{round(longitude, 3):.3f}",
    )


def process_india(
    path: Path,
) -> tuple[
    list[tuple[dict[str, Any], list[dict[str, Any]]]],
    list[tuple[dict[str, Any], list[dict[str, Any]]]],
    dict[str, Any],
]:
    raw = load_rows(path)
    valid_counts: dict[str, int] = {"Pre-Monsoon": 0, "Post-Monsoon": 0}
    groups: OrderedDict[tuple[str, str, str, str, str], dict[str, list[tuple[int, dict[str, str], float, float]]]] = OrderedDict()

    for index, row in enumerate(raw):
        value = finite_number(row.get("As_ppb"))
        latitude = finite_number(row.get("Latitude"))
        longitude = finite_number(row.get("Longitude"))
        if (
            value is None
            or latitude is None
            or longitude is None
            or not 0 < latitude <= 90
            or not 0 < longitude <= 180
        ):
            continue
        season = (row.get("Season") or "").strip()
        if season not in valid_counts:
            continue
        valid_counts[season] += 1
        if not all(normalized_text(row, field) for field in ("State", "District", "Station")):
            continue
        identity = india_identity(row)
        season_rows = groups.setdefault(identity, {"Pre-Monsoon": [], "Post-Monsoon": []})
        season_rows[season].append((index, row, latitude, longitude))

    pairs: list[tuple[tuple[str, str, str, str, str], dict[str, Any], dict[str, Any]]] = []
    duplicate_season_identities = 0
    for identity, season_rows in groups.items():
        pre = season_rows["Pre-Monsoon"]
        post = season_rows["Post-Monsoon"]
        if len(pre) == 1 and len(post) == 1:
            pairs.append((identity, pre[0][1], post[0][1]))
        elif len(pre) > 1 or len(post) > 1:
            duplicate_season_identities += 1
    pairs.sort(key=lambda pair: next(
        index for index, row, _, _ in groups[pair[0]]["Pre-Monsoon"]
        if row is pair[1]
    ))

    pre_records: list[tuple[dict[str, Any], list[dict[str, Any]]]] = []
    post_records: list[tuple[dict[str, Any], list[dict[str, Any]]]] = []
    crossings_10 = {"upward": 0, "downward": 0}
    crossings_50 = {"upward": 0, "downward": 0}
    analytes = (
        ("arsenic", "As_ppb", "ppb", 1.0),
        ("fluoride", "F_mgL", "mg/L", 1000.0),
        ("nitrate", "NO3_mgL", "mg/L", 1000.0),
        ("iron", "Fe_mgL", "mg/L", 1000.0),
        ("uranium", "U_ppb", "ppb", 1.0),
    )

    def seasonal_measurements(
        row: dict[str, str], source_id: str, season_slug: str, collection_date: str
    ) -> list[dict[str, Any]]:
        output: list[dict[str, Any]] = []
        for analyte, column, unit, factor in analytes:
            value = finite_number(row.get(column))
            if value is None:
                continue
            output.append({
                "measurement_id": f"{source_id}-{season_slug}-{analyte}",
                "source_id": source_id,
                "analyte": analyte,
                "value": value,
                "original_unit": unit,
                "normalized_ug_l": value * factor,
                "collection_date": collection_date,
                "method": "lab",
                "verification_status": "verified",
                "dataset_id": "cgwb-ground-water-quality-2024",
            })
        return output

    for identity, pre_row, post_row in pairs:
        canonical = "\x1f".join(identity)
        source_id = "in-cgwb-2024-" + hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:16]
        # Keep the pre-monsoon source point as the canonical location. Pairing
        # allows only 0.001-degree rounded coordinate identity, never an average.
        source = source_record(
            source_id=source_id,
            external_id=(pre_row.get("Station") or "").strip(),
            country="India",
            latitude=float(pre_row["Latitude"]),
            longitude=float(pre_row["Longitude"]),
            precision="CGWB reported coordinates; station pairing rounded to 0.001 degree",
            source_type="monitoring_well",
        )
        pre_value = float(pre_row["As_ppb"])
        post_value = float(post_row["As_ppb"])
        for threshold, counts in ((10, crossings_10), (50, crossings_50)):
            if pre_value <= threshold < post_value:
                counts["upward"] += 1
            elif post_value <= threshold < pre_value:
                counts["downward"] += 1
        pre_records.append((source, seasonal_measurements(
            pre_row, source_id, "pre-monsoon", "2024 pre-monsoon"
        )))
        post_records.append((source, seasonal_measurements(
            post_row, source_id, "post-monsoon", "2024 post-monsoon"
        )))

    metadata = {
        "dataset_id": "cgwb-ground-water-quality-2024",
        "title": "Ground Water Quality Data 2024 (CGWB; paired arsenic observations)",
        "citation": "Central Ground Water Board (CGWB), Ground Water Quality Data - 2024.",
        "official_source_url": INDIA_OFFICIAL_URL,
        "mirror_url": INDIA_MIRROR_URL,
        "copyright_policy_url": INDIA_COPYRIGHT_URL,
        "attribution": "Central Ground Water Board, Ministry of Jal Shakti, Government of India; processed CSV mirror by josharu.",
        "license_note": (
            "CGWB's copyright policy permits reproduction of CGWB site material with accurate context "
            "and prominent attribution, unless third-party rights apply. The specific 2024 download's "
            "data-specific license is not stated here; see the cited CGWB policy and source page."
        ),
        "unit_note": "The source field is As_ppb; ppb is represented as µg/L for normalized_ug_l.",
        "included_analytes": {
            "arsenic": "As_ppb (ppb; normalized 1:1 to µg/L)",
            "fluoride": "F_mgL (mg/L; multiplied by 1,000 for µg/L)",
            "nitrate": "NO3_mgL (mg/L; multiplied by 1,000 for µg/L)",
            "iron": "Fe_mgL (mg/L; multiplied by 1,000 for µg/L)",
            "uranium": "U_ppb (ppb; normalized 1:1 to µg/L)",
        },
        "selection_method": (
            "Use numeric As_ppb values (including reported zeroes) with positive in-range coordinates. "
            "Pair on trimmed, case-insensitive State, District, Station and coordinates rounded to 0.001°; "
            "require all identity fields and exactly one valid pre-monsoon plus one valid post-monsoon row. "
            "Conflicting records for the same station key and season are omitted. Distinct station identifiers "
            "at co-located coordinates remain distinct; no coordinate-only joins or duplicate averaging. "
            "Pairs are emitted in pre-monsoon source-row order. The source provides seasons in 2024, not exact dates."
        ),
        "raw_rows": len(raw),
        "valid_geolocated_arsenic_observations": sum(valid_counts.values()),
        "valid_pre_monsoon_observations": valid_counts["Pre-Monsoon"],
        "valid_post_monsoon_observations": valid_counts["Post-Monsoon"],
        "paired_station_count": len(pairs),
        "paired_measurement_counts": {
            "pre_monsoon": sum(len(items) for _, items in pre_records),
            "post_monsoon": sum(len(items) for _, items in post_records),
        },
        "duplicate_season_identity_groups_excluded": duplicate_season_identities,
        "threshold_crossings": {
            "10_ug_l": {**crossings_10, "total": sum(crossings_10.values())},
            "50_ug_l": {**crossings_50, "total": sum(crossings_50.values())},
        },
    }
    return pre_records, post_records, metadata


def remove_stale_parts(output_dir: Path, keep: set[Path]) -> None:
    generated_name = re.compile(r"^(?:bangladesh|india-pre|india-post)-\d+\.json$")
    resolved_keep = {path.resolve() for path in keep}
    for path in output_dir.iterdir():
        if path.is_file() and generated_name.fullmatch(path.name) and path.resolve() not in resolved_keep:
            path.unlink()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bangladesh-csv", type=Path, default=DEFAULT_BANGLADESH_CSV)
    parser.add_argument("--india-csv", type=Path, default=DEFAULT_INDIA_CSV)
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUTPUT_DIR)
    parser.add_argument("--max-bytes", type=int, default=MAX_JSON_BYTES)
    args = parser.parse_args()

    if args.max_bytes <= 0:
        parser.error("--max-bytes must be positive")
    for path in (args.bangladesh_csv, args.india_csv):
        if not path.is_file():
            parser.error(f"CSV not found: {path}")

    args.output_dir.mkdir(parents=True, exist_ok=True)
    bangladesh_records, bangladesh_metadata = process_bangladesh(args.bangladesh_csv)
    bangladesh_outputs = build_parts(
        args.output_dir, "bangladesh", bangladesh_records, bangladesh_metadata, args.max_bytes
    )

    india_pre, india_post, india_metadata = process_india(args.india_csv)
    india_pre_outputs = build_parts(
        args.output_dir, "india-pre", india_pre, india_metadata, args.max_bytes
    )
    india_post_outputs = build_parts(
        args.output_dir, "india-post", india_post, india_metadata, args.max_bytes
    )

    outputs = (*bangladesh_outputs, *india_pre_outputs, *india_post_outputs)
    for path, payload in outputs:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(payload, encoding="utf-8")
    remove_stale_parts(args.output_dir, {path for path, _ in outputs})

    for path, _ in outputs:
        try:
            display_path = path.relative_to(ROOT)
        except ValueError:
            display_path = path.resolve()
        print(f"{display_path}: {path.stat().st_size:,} bytes")
    print(
        "Bangladesh: "
        f"{bangladesh_metadata['selected_wells']:,} wells; "
        f"threshold counts {bangladesh_metadata['threshold_counts_ug_l']}"
    )
    print(
        "India: "
        f"{india_metadata['paired_station_count']:,} pairs; "
        f"threshold crossings {india_metadata['threshold_crossings']}"
    )


if __name__ == "__main__":
    main()
