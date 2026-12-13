#!/usr/bin/env python3
"""Reproducible preprocessing adapter for Pakistan EarthChem 2724 individual wells.

Usage (from repo root):
    python3 scripts/preprocess_pakistan.py path/to/2724-3_ECL_Mushtaq_Well_individual_Dataset_v2.xlsx

Source:
    Mushtaq, N., Farooqi, A., Khattak, J., Hussain, I., Mailloux, B., Bostick, B.,
    Nghiem, A., van Geen, A. (2022). Well water and drill cuttings from north Punjab,
    Pakistan v.2, Version 1.0. EarthChem Library / IEDA.
    DOI: https://doi.org/10.26022/IEDA/112724
    URL: https://ecl.earthchem.org/view.php?id=2724
    License: Creative Commons Attribution-ShareAlike 4.0 International (CC-BY-SA-4.0)

Important joining & scientific rules:
    - Coordinates ('2 Sampling Features', rows >= 8) and analytical results ('Data ',
      rows >= 10) are joined positionally after asserting 100% sample-name alignment
      across every row. We NEVER join by sample name alone because 983 collector sample
      names recur at differing coordinates.
    - Stable namespaced IDs `PK-R{row_index:05d}` preserve original positional order.
    - Arsenic is measured with ITS Arsenic Econo Quick categorical field kits
      (0, 10, 20, 25, 50, 100, 200, 300, 400, 500, 1000 ug/L), NOT continuous lab assays.
    - Recorded 0 ug/L values reflect kit color-chart category 0 (not proven absence of As).
    - Individual sample collection dates are absent in the workbook and remain unknown.
"""

from __future__ import annotations

import argparse
import collections
import json
import math
import sys
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}


def parse_finite(raw: str | None) -> float | None:
    if raw is None or not raw.strip():
        return None
    try:
        value = float(raw.strip())
    except ValueError:
        return None
    return value if math.isfinite(value) else None


def read_sheet_rows(
    archive: zipfile.ZipFile, sheet_path: str, shared: list[str]
) -> list[tuple[int, dict[str, str]]]:
    root = ET.fromstring(archive.read(sheet_path))
    rows: list[tuple[int, dict[str, str]]] = []
    for row_el in root.findall(".//m:sheetData/m:row", NS):
        row_num = int(row_el.attrib["r"])
        cells: dict[str, str] = {}
        for c in row_el.findall("m:c", NS):
            ref = c.attrib.get("r", "")
            col = "".join(ch for ch in ref if ch.isalpha())
            cell_type = c.attrib.get("t", "")
            val_el = c.find("m:v", NS)
            if val_el is None:
                inline_el = c.find("m:is", NS)
                val = (
                    "".join(t.text or "" for t in inline_el.findall(".//m:t", NS))
                    if inline_el is not None
                    else ""
                )
            else:
                val = shared[int(val_el.text)] if cell_type == "s" else (val_el.text or "")
            cells[col] = val
        rows.append((row_num, cells))
    return rows


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("xlsx_path", type=Path)
    parser.add_argument("--output-dir", type=Path, default=Path("src/data"))
    parser.add_argument("--no-assert-full", action="store_true")
    args = parser.parse_args()
    xlsx_path = args.xlsx_path
    with zipfile.ZipFile(xlsx_path) as archive:
        ss_root = ET.fromstring(archive.read("xl/sharedStrings.xml"))
        shared = [
            "".join(t.text or "" for t in si.findall(".//m:t", NS))
            for si in ss_root.findall("m:si", NS)
        ]
        s2 = [
            x
            for x in read_sheet_rows(archive, "xl/worksheets/sheet2.xml", shared)
            if x[0] >= 8 and any(v.strip() for v in x[1].values())
        ]
        s3 = [
            x
            for x in read_sheet_rows(archive, "xl/worksheets/sheet3.xml", shared)
            if x[0] >= 10 and any(v.strip() for v in x[1].values())
        ]

    assert len(s2) == len(s3), f"Worksheet length mismatch: {len(s2)} vs {len(s3)}"
    positional_mismatches = sum(
        1
        for (_, r2), (_, r3) in zip(s2, s3)
        if r2.get("A", "").strip() != r3.get("A", "").strip()
    )
    assert positional_mismatches == 0, f"Positional sample-name mismatch count: {positional_mismatches}"

    # Compact row format:
    # [row_index, sample_name, lat, lon, as_ug_l, depth_ft, ec_us_cm, ph, f_mg_l]
    records: list[list[object]] = []
    excluded_invalid_coords = 0
    excluded_invalid_arsenic = 0
    non_empty_dates = 0

    as_freq: collections.Counter[float] = collections.Counter()
    sample_coords: dict[str, set[tuple[float, float]]] = collections.defaultdict(set)
    coord_counts: collections.Counter[tuple[float, float]] = collections.Counter()
    analyte_counts: collections.Counter[str] = collections.Counter()

    for idx, ((_, r2), (_, r3)) in enumerate(zip(s2, s3), start=1):
        sample_name = r2.get("A", "").strip()
        if r3.get("C", "").strip():
            non_empty_dates += 1

        lat = parse_finite(r2.get("C"))
        lon = parse_finite(r2.get("D"))
        if (
            lat is None
            or lon is None
            or not (-90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0)
            or (lat == 0.0 and lon == 0.0)
        ):
            excluded_invalid_coords += 1
            continue

        as_val = parse_finite(r3.get("J"))
        if as_val is None or as_val < 0.0:
            excluded_invalid_arsenic += 1
            continue

        depth = parse_finite(r3.get("D"))
        ec = parse_finite(r3.get("E"))
        ph = parse_finite(r3.get("F"))
        no3 = parse_finite(r3.get("G"))
        fe = parse_finite(r3.get("H"))
        so4 = parse_finite(r3.get("I"))
        fluoride = parse_finite(r3.get("K"))

        for label, val in (
            ("depth_ft", depth),
            ("ec_us_cm", ec),
            ("ph", ph),
            ("no3_mg_l", no3),
            ("fe_mg_l", fe),
            ("so4_mg_l", so4),
            ("f_mg_l", fluoride),
        ):
            if val is not None:
                analyte_counts[label] += 1

        as_freq[as_val] += 1
        sample_coords[sample_name].add((round(lat, 6), round(lon, 6)))
        coord_counts[(lat, lon)] += 1

        # Preserve exact source coordinate floats and compact numeric analyte values
        as_out: int | float = int(as_val) if as_val.is_integer() else round(as_val, 3)
        records.append(
            [
                idx,
                sample_name,
                lat,
                lon,
                as_out,
                round(depth, 1) if depth is not None else None,
                round(ec, 1) if ec is not None else None,
                round(ph, 2) if ph is not None else None,
                round(fluoride, 2) if fluoride is not None else None,
            ]
        )

    repeated_id_diff_coords = sum(1 for cs in sample_coords.values() if len(cs) > 1)
    shared_coord_pairs = sum(1 for c in coord_counts.values() if c > 1)
    records_sharing_coords = sum(c for c in coord_counts.values() if c > 1)
    values = [float(r[4]) for r in records]

    metadata = {
        "dataset_id": "earthchem-2724-pakistan-punjab",
        "title": "Well water from north Punjab, Pakistan (EarthChem 2724 v.2)",
        "citation": (
            "Mushtaq, N., Farooqi, A., Khattak, J., Hussain, I., Mailloux, B., Bostick, B., "
            "Nghiem, A., van Geen, A. (2022). Well water and drill cuttings from north Punjab, "
            "Pakistan v.2, Version 1.0. IEDA. https://doi.org/10.26022/IEDA/112724"
        ),
        "doi": "https://doi.org/10.26022/IEDA/112724",
        "source_url": "https://ecl.earthchem.org/view.php?id=2724",
        "license": "CC-BY-SA-4.0",
        "license_url": "https://spdx.org/licenses/CC-BY-SA-4.0",
        "method": "field_kit",
        "instrument": "ITS Arsenic Econo Quick field test kit (categorical color chart)",
        "source_unit": "ug/L",
        "unit_note": (
            "Categorical field-kit visual bins (0, 10, 20, 25, 50, 100, 200, 300, 400, 500, "
            "1000 ug/L). Not exact continuous laboratory measurements. Recorded 0 ug/L does "
            "not prove absence of arsenic below the visual kit detection threshold."
        ),
        "date_note": "Individual sample collection dates are absent in the source workbook.",
        "join_note": (
            "Joined positionally across '2 Sampling Features' (rows 8..20585) and 'Data ' "
            "(rows 10..20587) with 0 sample-name mismatches. Never joined by sample name alone "
            "because 983 collector names recur at differing coordinates."
        ),
        "raw_rows": len(s2),
        "positional_mismatches": positional_mismatches,
        "retained_records": len(records),
        "excluded_invalid_coords": excluded_invalid_coords,
        "excluded_invalid_arsenic": excluded_invalid_arsenic,
        "non_empty_dates": non_empty_dates,
        "distinct_sample_names": len(sample_coords),
        "repeated_sample_names_with_differing_coords": repeated_id_diff_coords,
        "distinct_exact_coordinate_pairs": len(coord_counts),
        "shared_coordinate_pairs": shared_coord_pairs,
        "records_sharing_exact_coordinates": records_sharing_coords,
        "arsenic_category_frequencies_ug_l": {
            str(int(k) if k.is_integer() else k): v for k, v in sorted(as_freq.items())
        },
        "available_analytes_counts": dict(analyte_counts),
        "threshold_counts_ug_l": {
            "at_or_below_10": sum(v <= 10.0 for v in values),
            "above_10": sum(v > 10.0 for v in values),
            "above_10_through_50": sum(10.0 < v <= 50.0 for v in values),
            "above_50": sum(v > 50.0 for v in values),
            "recorded_zero": sum(v == 0.0 for v in values),
        },
    }

    if not args.no_assert_full:
        assert len(records) == 20575, f"Expected 20575 retained records, got {len(records)}"
        assert excluded_invalid_coords == 3
        assert excluded_invalid_arsenic == 0

    args.output_dir.mkdir(parents=True, exist_ok=True)
    (args.output_dir / "pk_2724.json").write_text(
        json.dumps(records, separators=(",", ":")), encoding="utf-8"
    )
    (args.output_dir / "pk_2724_meta.json").write_text(
        json.dumps(metadata, indent=2) + "\n", encoding="utf-8"
    )
    print(json.dumps(metadata, indent=2))


if __name__ == "__main__":
    main()
