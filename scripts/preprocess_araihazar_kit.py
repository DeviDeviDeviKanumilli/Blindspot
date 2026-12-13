#!/usr/bin/env python3
"""Convert the HydroShare Araihazar workbook to a historical field-kit map."""

from __future__ import annotations

import argparse
import collections
import hashlib
import json
import zipfile
from pathlib import Path

from preprocess_pakistan import ET, NS, parse_finite, read_sheet_rows


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("xlsx_path", type=Path)
    parser.add_argument("--output-dir", type=Path, default=Path("src/data"))
    args = parser.parse_args()
    with zipfile.ZipFile(args.xlsx_path) as archive:
        workbook = ET.fromstring(archive.read("xl/workbook.xml"))
        sheets = [sheet.attrib.get("name") for sheet in workbook.findall(".//m:sheet", NS)]
        if sheets != ["Dissolved As Concentration"]:
            parser.error("Expected the single Dissolved As Concentration worksheet")
        strings = ET.fromstring(archive.read("xl/sharedStrings.xml"))
        shared = [
            "".join(t.text or "" for t in item.findall(".//m:t", NS))
            for item in strings.findall("m:si", NS)
        ]
        heading, *records = read_sheet_rows(archive, "xl/worksheets/sheet1.xml", shared)
    expected = {"B": "lat", "C": "lon", "G": "Union", "H": "Village", "J": "As_Result", "K": "Depth_m"}
    if any(heading[1].get(key) != name for key, name in expected.items()):
        parser.error("Unexpected Araihazar workbook columns")

    rows = []
    categories = collections.Counter()
    for index, row in records:
        lat = parse_finite(row.get("B"))
        lon = parse_finite(row.get("C"))
        category = parse_finite(row.get("J"))
        if lat is None or lon is None or not 0 < lat <= 90 or not 0 < lon <= 180:
            continue
        if category is None or category < 0:
            continue
        # Row positions are stable in the released workbook and survey IDs repeat.
        category = int(category) if category.is_integer() else category
        rows.append([index, lat, lon, category, row.get("G", "").strip(), row.get("H", "").strip(),
                     parse_finite(row.get("K"))])
        categories[category] += 1

    if not rows:
        raise ValueError(
            f"The input workbook produced no retained observations from {len(records)} data rows; "
            "refusing to write empty outputs"
        )

    metadata = {
        "source_url": "https://doi.org/10.4211/hs.48e779d1aeac49609e3077625092e31b",
        "citation": "Knappett et al. (2024), Mass fluxes of dissolved arsenic discharging to the Meghna River — Data, HydroShare, Dissolved As Concentration worksheet.",
        "license": "CC BY 4.0",
        "sha256": hashlib.sha256(args.xlsx_path.read_bytes()).hexdigest(),
        "raw_rows": len(records),
        "retained_observations": len(rows),
        "category_counts": dict(sorted(categories.items())),
        "notes": [
            "The workbook does not specify individual collection dates.",
            "As_Result is a historical field-kit category. Categories 0 and 999 lack explicit quantitative interpretations in the workbook.",
        ],
    }
    args.output_dir.mkdir(parents=True, exist_ok=True)
    (args.output_dir / "bd_araihazar_kit.json").write_text(
        json.dumps(rows, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8"
    )
    (args.output_dir / "bd_araihazar_kit_meta.json").write_text(
        json.dumps(metadata, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(f"Retained {len(rows):,} of {len(records):,} historical observations.")


if __name__ == "__main__":
    main()
