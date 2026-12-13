#!/usr/bin/env python3
"""Reproducible empirical validation for HydroShare Araihazar Dataset 1 (paired kit vs lab).

Usage (from repo root):
    python3 scripts/preprocess_hydroshare_paired.py path/to/Dataset1.csv

Source:
    M. Y. Jameel (2021). Groundwater arsenic measurements from Araihazar, Bangladesh
    (Dataset 1: paired field-kit and laboratory measurements). HydroShare. CC BY 4.0.
    DOI: https://doi.org/10.4211/hs.8e1373d87419447c945625af13f0a2ea
"""

from __future__ import annotations

import argparse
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
        v = float(raw.strip())
    except ValueError:
        return None
    return v if math.isfinite(v) else None


def wilson_ci(successes: int, total: int, z: float = 1.959963984540054) -> list[float]:
    if total == 0:
        return [0.0, 0.0]
    p = successes / total
    denom = 1.0 + (z * z) / total
    center = (p + (z * z) / (2.0 * total)) / denom
    half = z * math.sqrt((p * (1.0 - p) + (z * z) / (4.0 * total)) / total) / denom
    return [round(max(0.0, center - half), 4), round(min(1.0, center + half), 4)]


def metrics_for_threshold(
    pairs: list[tuple[float, float]], threshold: int, kit_inclusive: bool = False
) -> dict[str, object]:
    # Standard strict exceedance: kit > threshold vs lab > threshold
    # Optional inclusive kit check: kit >= threshold vs lab > threshold (useful because kit bins sit on 10 and 50)
    def kit_pos(k: float) -> bool:
        return k >= threshold if kit_inclusive else k > threshold

    tp = sum(1 for k, l in pairs if kit_pos(k) and l > threshold)
    fn = sum(1 for k, l in pairs if not kit_pos(k) and l > threshold)
    fp = sum(1 for k, l in pairs if kit_pos(k) and l <= threshold)
    tn = sum(1 for k, l in pairs if not kit_pos(k) and l <= threshold)

    pos = tp + fn
    neg = tn + fp
    pred_pos = tp + fp
    pred_neg = tn + fn

    sens = tp / pos if pos else 0.0
    spec = tn / neg if neg else 0.0
    fnr = fn / pos if pos else 0.0
    fpr = fp / neg if neg else 0.0
    ppv = tp / pred_pos if pred_pos else 0.0
    npv = tn / pred_neg if pred_neg else 0.0

    return {
        "threshold_ug_l": threshold,
        "rule": f"kit >= {threshold} vs lab > {threshold}"
        if kit_inclusive
        else f"kit > {threshold} vs lab > {threshold}",
        "tp": tp,
        "fn": fn,
        "fp": fp,
        "tn": tn,
        "sensitivity": round(sens, 4),
        "sensitivity_ci95": wilson_ci(tp, pos),
        "specificity": round(spec, 4),
        "specificity_ci95": wilson_ci(tn, neg),
        "fnr": round(fnr, 4),
        "fnr_ci95": wilson_ci(fn, pos),
        "fpr": round(fpr, 4),
        "fpr_ci95": wilson_ci(fp, neg),
        "ppv": round(ppv, 4),
        "ppv_ci95": wilson_ci(tp, pred_pos),
        "npv": round(npv, 4),
        "npv_ci95": wilson_ci(tn, pred_neg),
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("csv_path", type=Path)
    parser.add_argument("--output-dir", type=Path, default=Path("src/data"))
    parser.add_argument("--no-assert-full", action="store_true")
    args = parser.parse_args()
    csv_path = args.csv_path
    with csv_path.open(encoding="utf-8-sig", newline="") as handle:
        raw_rows = list(csv.DictReader(handle))

    pairs: list[tuple[float, float]] = []
    excluded_missing_or_invalid = 0
    geolocated_count = 0
    by_category: dict[float, list[float]] = collections.defaultdict(list)
    lab_values: list[float] = []
    mapped = []

    for index, row in enumerate(raw_rows, start=1):
        kit = parse_finite(row.get("Kit category"))
        lab = parse_finite(row.get("Laboratory measured As (ppb)"))
        if kit is None or lab is None or kit < 0.0 or lab < 0.0:
            excluded_missing_or_invalid += 1
            continue
        lat = parse_finite(row.get("Latitude"))
        lon = parse_finite(row.get("Longitude"))
        if lat is not None and lon is not None and -90 <= lat <= 90 and -180 <= lon <= 180:
            geolocated_count += 1
            mapped.append([index, (row.get("Sample") or str(index)).strip(), lat, lon, kit, lab])
        pairs.append((kit, lab))
        by_category[kit].append(lab)
        lab_values.append(lab)

    categories = []
    for cat in sorted(by_category):
        labs = sorted(by_category[cat])
        n = len(labs)
        gt10 = sum(v > 10.0 for v in labs)
        gt50 = sum(v > 50.0 for v in labs)
        median = labs[n // 2] if n % 2 == 1 else (labs[n // 2 - 1] + labs[n // 2]) / 2.0
        categories.append(
            {
                "kit_ug_l": int(cat) if cat.is_integer() else cat,
                "n": n,
                "lab_median_ug_l": round(median, 2),
                "lab_min_ug_l": round(labs[0], 2),
                "lab_max_ug_l": round(labs[-1], 2),
                "lab_gt_10_count": gt10,
                "lab_gt_10_rate": round(gt10 / n, 4),
                "lab_gt_10_ci95": wilson_ci(gt10, n),
                "lab_gt_50_count": gt50,
                "lab_gt_50_rate": round(gt50 / n, 4),
                "lab_gt_50_ci95": wilson_ci(gt50, n),
            }
        )

    if not args.no_assert_full:
        assert len(pairs) == 943, f"Expected 943 valid pairs, got {len(pairs)}"

    output = {
        "dataset_id": "hydroshare-arai-2021-dataset-1",
        "title": "Paired field-kit and laboratory arsenic measurements from Araihazar, Bangladesh (Dataset 1)",
        "citation": (
            "Jameel, M. Y. (2021). Groundwater arsenic measurements from Araihazar, "
            "Bangladesh. HydroShare. https://doi.org/10.4211/hs.8e1373d87419447c945625af13f0a2ea"
        ),
        "doi": "https://doi.org/10.4211/hs.8e1373d87419447c945625af13f0a2ea",
        "license": "CC BY 4.0",
        "license_url": "https://creativecommons.org/licenses/by/4.0/",
        "raw_rows": len(raw_rows),
        "valid_pairs": len(pairs),
        "excluded_missing_or_invalid": excluded_missing_or_invalid,
        "geolocated_pairs": geolocated_count,
        "lab_detection_note": (
            f"Lab minimum reported concentration is {min(lab_values)} ppb "
            f"({sum(v == 0.1 for v in lab_values)} records at 0.1 ppb, "
            f"{sum(v == 0.0 for v in lab_values)} at 0.0 ppb). "
            "Kit category 999 (n=30) appears alongside 1000 (n=6) as an upper-range visual cap."
        ),
        "transferability_warning": (
            "Empirical exceedance frequencies are specific to this Araihazar paired cohort "
            "and must NOT be transferred automatically to Pakistan (ITS Econo Quick) or other "
            "field kits without instrument- and site-specific paired laboratory validation."
        ),
        "thresholds": {
            "10": metrics_for_threshold(pairs, 10, kit_inclusive=False),
            "10_kit_ge": metrics_for_threshold(pairs, 10, kit_inclusive=True),
            "50": metrics_for_threshold(pairs, 50, kit_inclusive=False),
            "50_kit_ge": metrics_for_threshold(pairs, 50, kit_inclusive=True),
        },
        "by_kit_category": categories,
    }

    args.output_dir.mkdir(parents=True, exist_ok=True)
    (args.output_dir / "hs_paired_validation.json").write_text(
        json.dumps(output, indent=2) + "\n", encoding="utf-8"
    )
    (args.output_dir / "hs_paired_points.json").write_text(
        json.dumps(mapped, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )
    print(json.dumps(output, indent=2))


if __name__ == "__main__":
    main()
