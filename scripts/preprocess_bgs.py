#!/usr/bin/env python3
"""Reproducible preprocessing adapter for BGS/DPHE National Hydrochemical Survey
and BGS/DPHE Mandari Village Survey (Bangladesh).

Usage (from repo root):
    python3 scripts/preprocess_bgs.py path/to/national.csv path/to/mandari.csv [--output-dir src/data] [--no-assert-full]

Censoring & detection-limit rules:
    - Preserve censored qualifiers ('<') and positive numeric detection limits
      (e.g., <0.5 ug/L, <6 ug/L in BGS National; <30 ug/L in BGS Mandari).
      NEVER substitute zero for censored non-detects.
    - Threshold-aware classification:
        * Detected value v: "exceeds" if v > T else "at_or_below"
        * Non-detect < DL:  "at_or_below" if (DL is not None and 0 < DL <= T) else "indeterminate"
    - In BGS Mandari, the ICP-AES lab detection limit is 30 ug/L (25 records '<30'),
      so '<30' is INDETERMINATE at the 10 ug/L WHO guideline (0 determinate <=10 ug/L
      wells) and DETERMINATE 'at_or_below' at the 50 ug/L Bangladesh national standard.

Required attribution:
    BGS and DPHE. 2001. Arsenic contamination of groundwater in Bangladesh.
    Kinniburgh, D G, and Smedley, P L (editors). British Geological Survey
    Technical Report WC/00/19. (Nottingham: British Geological Survey).
"""

from __future__ import annotations

import argparse
import collections
import csv
import json
import math
from pathlib import Path

BGS_CITATION = (
    "BGS and DPHE (2001). Arsenic contamination of groundwater in Bangladesh. "
    "Kinniburgh, D. G., and Smedley, P. L. (eds). British Geological Survey "
    "Technical Report WC/00/19."
)
BGS_LICENSE = (
    "BGS/DPHE reproduction permitted with mandatory acknowledgement and citation "
    "(Technical Report WC/00/19)."
)
BGS_CENSORING_POLICY = (
    "Censored laboratory readings ('<DL') preserve their original '<' qualifier and "
    "positive numeric detection limit without zero substitution. Non-detects with "
    "DL > threshold (such as '<30 ug/L' at the 10 ug/L WHO guideline) or missing DL "
    "are classified as 'indeterminate' and excluded from exceedance denominators."
)


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = math.pi / 180.0
    dlat = (lat2 - lat1) * r
    dlon = (lon2 - lon1) * r
    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(lat1 * r) * math.cos(lat2 * r) * math.sin(dlon / 2) ** 2
    )
    return 2.0 * 6_371_000.0 * math.asin(math.sqrt(min(1.0, max(0.0, a))))


def parse_bgs_date(raw: str | None) -> str:
    if not raw or not raw.strip():
        return ""
    parts = raw.strip().split("/")
    if len(parts) == 3 and all(p.isdigit() for p in parts):
        day, month, year = int(parts[0]), int(parts[1]), int(parts[2])
        if 1900 <= year <= 2030 and 1 <= month <= 12 and 1 <= day <= 31:
            return f"{year:04d}-{month:02d}-{day:02d}"
    return raw.strip()


def parse_value_or_censored(
    raw: str | None,
) -> tuple[float | None, bool, float | None, str]:
    """Returns (detected_value, is_censored, detection_limit, qualifier).
    Never substitutes zero for censored non-detects.
    """
    if raw is None or not raw.strip():
        return None, False, None, ""
    text = raw.strip()
    if text.startswith("<"):
        try:
            dl = float(text[1:].strip())
            if math.isfinite(dl) and dl > 0:
                return None, True, dl, "<"
            if math.isfinite(dl) and dl == 0:
                return None, True, None, "<"
        except ValueError:
            return None, False, None, ""
        return None, False, None, ""
    try:
        val = float(text)
        if math.isfinite(val) and val >= 0:
            return val, False, None, "="
    except ValueError:
        return None, False, None, ""
    return None, False, None, ""


def classify_bgs(
    detected_val: float | None,
    is_censored: bool,
    dl: float | None,
    threshold: float,
) -> str:
    if not is_censored:
        if detected_val is None:
            return "indeterminate"
        return "exceeds" if detected_val > threshold else "at_or_below"
    if dl is not None and 0 < dl <= threshold:
        return "at_or_below"
    return "indeterminate"


def parse_optional_float(raw: str | None) -> float | None:
    if raw is None or not raw.strip():
        return None
    text = raw.strip()
    if text.startswith("<"):
        return None
    try:
        v = float(text)
        return round(v, 3) if math.isfinite(v) else None
    except ValueError:
        return None


def read_bgs_csv(path: Path) -> tuple[list[str], list[str], list[dict[str, str]]]:
    with path.open(encoding="utf-8-sig", errors="replace", newline="") as handle:
        for _ in range(4):
            handle.readline()
        headers = next(csv.reader([handle.readline()]))
        units = next(csv.reader([handle.readline()]))
        rows = list(csv.DictReader(handle, fieldnames=headers))
    return headers, units, rows


def process_national(path: Path, output_dir: Path, assert_full: bool = True) -> None:
    _, _, raw_rows = read_bgs_csv(path)
    records: list[list[object]] = []
    districts: collections.Counter[str] = collections.Counter()
    well_types: collections.Counter[str] = collections.Counter()
    censored_count = 0
    censored_dls: collections.Counter[float] = collections.Counter()
    class_10: collections.Counter[str] = collections.Counter()
    class_50: collections.Counter[str] = collections.Counter()
    excluded_invalid = 0
    dates: list[str] = []

    for row in raw_rows:
        sid = (row.get("SAMPLE_ID") or "").strip()
        if not sid:
            continue
        try:
            lat = float((row.get("LAT_DEG") or "").strip())
            lon = float((row.get("LONG_DEG") or "").strip())
            if not (math.isfinite(lat) and math.isfinite(lon) and -90 <= lat <= 90 and -180 <= lon <= 180):
                excluded_invalid += 1
                continue
        except ValueError:
            excluded_invalid += 1
            continue

        det_val, is_cens, dl, qual = parse_value_or_censored(row.get("As"))
        if not is_cens and det_val is None:
            excluded_invalid += 1
            continue
        if is_cens:
            censored_count += 1
            if dl is not None:
                censored_dls[dl] += 1

        class_10[classify_bgs(det_val, is_cens, dl, 10.0)] += 1
        class_50[classify_bgs(det_val, is_cens, dl, 50.0)] += 1

        district = (row.get("DISTRICT") or "").strip() or "Unrecorded"
        wtype = (row.get("WELL_TYPE") or "").strip() or "unknown"
        date_iso = parse_bgs_date(row.get("SAMPLE_DATE"))
        if date_iso:
            dates.append(date_iso)
        depth = parse_optional_float(row.get("WELL_DEPTH"))
        fe = parse_optional_float(row.get("Fe"))
        mn = parse_optional_float(row.get("Mn"))

        districts[district] += 1
        well_types[wtype] += 1

        val_or_dl = round(dl, 3) if is_cens and dl is not None else (
            round(det_val, 2) if det_val is not None else None
        )

        # Compact record:
        # [sample_id, lat, lon, value_or_dl_ug_l, is_censored(0/1), district, well_type, depth_m, date, fe_mg_l, mn_mg_l, qualifier]
        records.append(
            [
                sid,
                round(lat, 5),
                round(lon, 5),
                val_or_dl,
                1 if is_cens else 0,
                district,
                wtype,
                depth,
                date_iso,
                fe,
                mn,
                qual,
            ]
        )

    nn_dists = sorted(
        min(
            haversine_m(float(a[1]), float(a[2]), float(b[1]), float(b[2]))
            for j, b in enumerate(records)
            if i != j
        )
        for i, a in enumerate(records)
    ) if len(records) >= 2 else [0.0]
    dates_sorted = sorted(d for d in dates if len(d) == 10)
    det_10 = class_10["at_or_below"] + class_10["exceeds"]
    det_50 = class_50["at_or_below"] + class_50["exceeds"]

    metadata = {
        "dataset_id": "bgs-dphe-national-2001",
        "title": "DPHE/BGS National Hydrochemical Survey of Bangladesh (1998–1999)",
        "citation": BGS_CITATION,
        "source_url": "https://www.bgs.ac.uk/groundwater/download/dphe-bgs-national-hydrochemical-survey/",
        "inventory_url": "https://www.bgs.ac.uk/groundwater/quality/groundwater-and-health/arsenic-contamination-of-groundwater/bangladesh-reports/",
        "license": BGS_LICENSE,
        "method": "lab",
        "source_unit": "ug/L",
        "censoring_policy": BGS_CENSORING_POLICY,
        "raw_rows": len(raw_rows),
        "retained_boreholes": len(records),
        "excluded_invalid": excluded_invalid,
        "district_count": len(districts),
        "censored_below_dl_count": censored_count,
        "censored_detection_limits_ug_l": {str(k): v for k, v in sorted(censored_dls.items())},
        "date_range": [dates_sorted[0], dates_sorted[-1]] if dates_sorted else [],
        "well_type_counts": dict(well_types.most_common(10)),
        "threshold_counts_ug_l": {
            "at_or_below_10": class_10["at_or_below"],
            "above_10": class_10["exceeds"],
            "indeterminate_10": class_10["indeterminate"],
            "determinate_pct_above_10": round(100.0 * class_10["exceeds"] / det_10, 1) if det_10 else 0.0,
            "at_or_below_50": class_50["at_or_below"],
            "above_50": class_50["exceeds"],
            "indeterminate_50": class_50["indeterminate"],
            "determinate_pct_above_50": round(100.0 * class_50["exceeds"] / det_50, 1) if det_50 else 0.0,
        },
        "spatial_density_assessment": {
            "median_nearest_neighbor_m": round(nn_dists[len(nn_dists) // 2], 1),
            "p10_nearest_neighbor_m": round(nn_dists[len(nn_dists) // 10], 1),
            "within_100m_count": sum(d <= 100.0 for d in nn_dists),
            "within_200m_count": sum(d <= 200.0 for d in nn_dists),
            "within_1000m_count": sum(d <= 1000.0 for d in nn_dists),
            "supports_neighborhood_optimization": False,
            "reason": (
                "Reconnaissance-scale national survey (median 2,957 m between sampled boreholes "
                "across 61 districts; only 7.6% have any neighbor within 100 m). Neighborhood "
                "well-switching optimization (50–200 m) is scientifically inapplicable and disabled."
            ),
        },
    }

    if assert_full:
        assert len(records) == 3534, f"Expected 3534 BGS national records, got {len(records)}"

    output_dir.mkdir(parents=True, exist_ok=True)
    (output_dir / "bgs_national.json").write_text(
        json.dumps(records, separators=(",", ":")), encoding="utf-8"
    )
    (output_dir / "bgs_national_meta.json").write_text(
        json.dumps(metadata, indent=2) + "\n", encoding="utf-8"
    )
    print("=== BGS NATIONAL ===")
    print(json.dumps(metadata, indent=2))


def process_mandari(path: Path, output_dir: Path, assert_full: bool = True) -> None:
    _, _, raw_rows = read_bgs_csv(path)
    records: list[list[object]] = []
    censored_lab = 0
    censored_dls: collections.Counter[float] = collections.Counter()
    class_10: collections.Counter[str] = collections.Counter()
    class_50: collections.Counter[str] = collections.Counter()
    excluded_invalid = 0
    dates: list[str] = []

    for row in raw_rows:
        sid = (row.get("SAMPLE_ID") or "").strip()
        if not sid:
            continue
        try:
            lat = float((row.get("LAT_DEG") or "").strip())
            lon = float((row.get("LONG_DEG") or "").strip())
            if not (math.isfinite(lat) and math.isfinite(lon) and -90 <= lat <= 90 and -180 <= lon <= 180):
                excluded_invalid += 1
                continue
        except ValueError:
            excluded_invalid += 1
            continue

        det_lab, is_cens, dl, qual = parse_value_or_censored(row.get("As lab"))
        ars_val, ars_cens, ars_dl, _ = parse_value_or_censored(row.get("As arsenator"))
        if not is_cens and det_lab is None:
            excluded_invalid += 1
            continue
        if is_cens:
            censored_lab += 1
            if dl is not None:
                censored_dls[dl] += 1

        class_10[classify_bgs(det_lab, is_cens, dl, 10.0)] += 1
        class_50[classify_bgs(det_lab, is_cens, dl, 50.0)] += 1

        date_iso = parse_bgs_date(row.get("SAMPLE_DATE"))
        if date_iso:
            dates.append(date_iso)
        depth = parse_optional_float(row.get("WELL_DEPTH"))
        wtype = (row.get("WELL_TYPE") or "").strip() or "unknown"

        val_or_dl = round(dl, 3) if is_cens and dl is not None else (
            round(det_lab, 2) if det_lab is not None else None
        )
        ars_out = (
            round(ars_val, 2)
            if not ars_cens and ars_val is not None
            else (round(ars_dl, 2) if ars_dl is not None else None)
        )

        # Compact record:
        # [sample_id, lat, lon, as_lab_or_dl_ug_l, is_censored(0/1), as_arsenator_ug_l, depth_m, wtype, date, qualifier]
        records.append(
            [
                sid,
                round(lat, 5),
                round(lon, 5),
                val_or_dl,
                1 if is_cens else 0,
                ars_out,
                depth,
                wtype,
                date_iso,
                qual,
            ]
        )

    nn_dists = sorted(
        min(
            haversine_m(float(a[1]), float(a[2]), float(b[1]), float(b[2]))
            for j, b in enumerate(records)
            if i != j
        )
        for i, a in enumerate(records)
    ) if len(records) >= 2 else [0.0]
    dates_sorted = sorted(d for d in dates if len(d) == 10)
    det_10 = class_10["at_or_below"] + class_10["exceeds"]
    det_50 = class_50["at_or_below"] + class_50["exceeds"]

    metadata = {
        "dataset_id": "bgs-dphe-mandari-2001",
        "title": "BGS/DPHE Mandari Village Survey, Lakshmipur, Bangladesh (1999)",
        "citation": BGS_CITATION,
        "source_url": "https://www.bgs.ac.uk/groundwater/download/bangladesh-village-survey/",
        "inventory_url": "https://www.bgs.ac.uk/groundwater/quality/groundwater-and-health/arsenic-contamination-of-groundwater/bangladesh-reports/",
        "license": BGS_LICENSE,
        "method": "lab",
        "secondary_method": "field_kit (Arsenator readings also recorded in source file)",
        "source_unit": "ug/L",
        "censoring_policy": BGS_CENSORING_POLICY,
        "raw_rows": len(raw_rows),
        "retained_boreholes": len(records),
        "excluded_invalid": excluded_invalid,
        "censored_lab_below_dl_count": censored_lab,
        "censored_detection_limits_ug_l": {str(k): v for k, v in sorted(censored_dls.items())},
        "date_range": [dates_sorted[0], dates_sorted[-1]] if dates_sorted else [],
        "threshold_counts_ug_l": {
            "at_or_below_10": class_10["at_or_below"],
            "above_10": class_10["exceeds"],
            "indeterminate_10": class_10["indeterminate"],
            "determinate_pct_above_10": round(100.0 * class_10["exceeds"] / det_10, 1) if det_10 else 0.0,
            "at_or_below_50": class_50["at_or_below"],
            "above_50": class_50["exceeds"],
            "indeterminate_50": class_50["indeterminate"],
            "determinate_pct_above_50": round(100.0 * class_50["exceeds"] / det_50, 1) if det_50 else 0.0,
        },
        "spatial_density_assessment": {
            "median_nearest_neighbor_m": round(nn_dists[len(nn_dists) // 2], 1),
            "within_100m_count": sum(d <= 100.0 for d in nn_dists),
            "within_200m_count": sum(d <= 200.0 for d in nn_dists),
            "supports_neighborhood_optimization": True,
            "reason": (
                "Dense single-village survey (median 77.7 m spacing across 236 boreholes). "
                "Because ICP-AES lab detection limit is 30 ug/L (25 '<30' readings are indeterminate "
                "at 10 ug/L with 0 determinate <=10 ug/L wells), switching optimization is valid at "
                "the 50 ug/L Bangladesh standard (70 determinate <=50 ug/L candidates vs 166 >50 ug/L)."
            ),
        },
    }

    if assert_full:
        assert len(records) == 236, f"Expected 236 Mandari records, got {len(records)}"

    output_dir.mkdir(parents=True, exist_ok=True)
    (output_dir / "bgs_mandari.json").write_text(
        json.dumps(records, separators=(",", ":")), encoding="utf-8"
    )
    (output_dir / "bgs_mandari_meta.json").write_text(
        json.dumps(metadata, indent=2) + "\n", encoding="utf-8"
    )
    print("=== BGS MANDARI ===")
    print(json.dumps(metadata, indent=2))


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("national_csv", type=Path)
    parser.add_argument("mandari_csv", type=Path)
    parser.add_argument("--output-dir", type=Path, default=Path("src/data"))
    parser.add_argument("--no-assert-full", action="store_true")
    args = parser.parse_args()
    process_national(args.national_csv, args.output_dir, assert_full=not args.no_assert_full)
    process_mandari(args.mandari_csv, args.output_dir, assert_full=not args.no_assert_full)


if __name__ == "__main__":
    main()
