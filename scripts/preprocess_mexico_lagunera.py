#!/usr/bin/env python3
"""Reproducible preprocessing adapter for Mexico Comarca Lagunera Groundwater Arsenic & Fluoride
Monitoring Network Dataset (Zenodo 10.5281/zenodo.23424291, CC BY 4.0).

Usage (from repo root):
    python3 scripts/preprocess_mexico_lagunera.py path/to/Dataset_WRENG7711_revised.xlsx [--output-dir src/data]

Source:
    Supplementary Material: Optimal design of groundwater quality monitoring network using a
    multicriteria prioritization approach for toxicologically important trace elements
    (Arsenic and Fluoride) — Comarca Lagunera, Mexico (latest revision).
    Zenodo. DOI: https://doi.org/10.5281/zenodo.23424291 (concept DOI 10.5281/zenodo.20357021)
    License: CC BY 4.0.
"""

from __future__ import annotations

import argparse
import collections
import json
import math
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}


def utm13n_to_wgs84(easting: float, northing: float) -> tuple[float, float]:
    a = 6378137.0
    f = 1.0 / 298.257223563
    e2 = 2.0 * f - f * f
    e1sq = e2 / (1.0 - e2)
    k0 = 0.9996
    x = easting - 500000.0
    m = northing / k0
    mu = m / (a * (1.0 - e2 / 4.0 - 3.0 * e2**2 / 64.0 - 5.0 * e2**3 / 256.0))
    e1 = (1.0 - math.sqrt(1.0 - e2)) / (1.0 + math.sqrt(1.0 - e2))
    phi1 = (
        mu
        + (3.0 * e1 / 2.0 - 27.0 * e1**3 / 32.0) * math.sin(2.0 * mu)
        + (21.0 * e1**2 / 16.0 - 55.0 * e1**4 / 32.0) * math.sin(4.0 * mu)
        + (151.0 * e1**3 / 96.0) * math.sin(6.0 * mu)
        + (1097.0 * e1**4 / 512.0) * math.sin(8.0 * mu)
    )
    sinp, cosp, tanp = math.sin(phi1), math.cos(phi1), math.tan(phi1)
    n1 = a / math.sqrt(1.0 - e2 * sinp * sinp)
    t1 = tanp * tanp
    c1 = e1sq * cosp * cosp
    r1 = a * (1.0 - e2) / ((1.0 - e2 * sinp * sinp) ** 1.5)
    d = x / (n1 * k0)
    lat = phi1 - (n1 * tanp / r1) * (
        d**2 / 2.0
        - (5.0 + 3.0 * t1 + 10.0 * c1 - 4.0 * c1**2 - 9.0 * e1sq) * d**4 / 24.0
        + (61.0 + 90.0 * t1 + 298.0 * c1 + 45.0 * t1**2 - 252.0 * e1sq - 3.0 * c1**2) * d**6 / 720.0
    )
    lon0 = math.radians((13 - 1) * 6 - 180 + 3)
    lon = lon0 + (
        d
        - (1.0 + 2.0 * t1 + c1) * d**3 / 6.0
        + (5.0 - 2.0 * c1 + 28.0 * t1 - 3.0 * c1**2 + 8.0 * e1sq + 24.0 * t1**2) * d**5 / 120.0
    ) / cosp
    return math.degrees(lat), math.degrees(lon)


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = math.pi / 180.0
    dlat, dlon = (lat2 - lat1) * r, (lon2 - lon1) * r
    a = math.sin(dlat / 2) ** 2 + math.cos(lat1 * r) * math.cos(lat2 * r) * math.sin(dlon / 2) ** 2
    return 2.0 * 6_371_000.0 * math.asin(math.sqrt(min(1.0, max(0.0, a))))


def read_sheet(zf: zipfile.ZipFile, sheet_path: str, ss: list[str]) -> list[tuple[int, dict[str, str]]]:
    root = ET.fromstring(zf.read(sheet_path))
    rows = []
    for row_el in root.findall(".//m:sheetData/m:row", NS):
        rnum = int(row_el.attrib["r"])
        cells: dict[str, str] = {}
        for c in row_el.findall("m:c", NS):
            col = "".join(ch for ch in c.attrib["r"] if ch.isalpha())
            t = c.attrib.get("t", "")
            v = c.find("m:v", NS)
            if v is not None and v.text is not None:
                cells[col] = ss[int(v.text)] if t == "s" else v.text
        rows.append((rnum, cells))
    return rows


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("xlsx_path", type=Path)
    parser.add_argument("--output-dir", type=Path, default=Path("src/data"))
    args = parser.parse_args()

    with zipfile.ZipFile(args.xlsx_path) as zf:
        sr = ET.fromstring(zf.read("xl/sharedStrings.xml"))
        ss = ["".join(t.text or "" for t in si.findall(".//m:t", NS)) for si in sr.findall("m:si", NS)]
        s1 = read_sheet(zf, "xl/worksheets/sheet1.xml", ss)
        s2 = read_sheet(zf, "xl/worksheets/sheet2.xml", ss)

    records: list[list[object]] = []
    uses = collections.Counter()
    priorities = collections.Counter()
    as_vals: list[float] = []
    f_vals: list[float] = []

    for rnum, c in s1:
        if rnum < 3:
            continue
        wid = c.get("A", "").strip()
        if not wid:
            continue
        e, n = float(c["B"]), float(c["C"])
        lat, lon = utm13n_to_wgs84(e, n)
        as_ug = round(float(c["D"]), 2)
        f_mg = round(float(c["E"]), 3)
        use = c.get("F", "Unknown").strip()
        as_rank = int(float(c["G"])) if c.get("G") else None
        asf_rank = int(float(c["K"])) if c.get("K") else None
        alpha_norm = round(float(c["I"]), 3) if c.get("I") else None
        prio = c.get("J", "Unknown").strip()

        uses[use] += 1
        priorities[prio] += 1
        as_vals.append(as_ug)
        f_vals.append(f_mg)
        # Compact tuple:
        # [well_id, lat, lon, as_ug_l, f_mg_l, water_use, priority, alpha_norm, as_opt_rank, asf_opt_rank]
        records.append(
            [
                wid,
                round(lat, 5),
                round(lon, 5),
                as_ug,
                f_mg,
                use,
                prio,
                alpha_norm,
                as_rank,
                asf_rank,
            ]
        )

    # Extract variance-reduction milestones from sheet2 (k = 0, 5, 10, 20, 50, 116)
    vr_by_k: dict[int, dict[str, float]] = {}
    for rnum, c in s2:
        if rnum < 3 or not c.get("A"):
            continue
        k = int(float(c["A"]))
        if k in (0, 5, 10, 20, 50, len(records)):
            vr_by_k[k] = {
                "as_opt_var": round(float(c["B"]), 2),
                "as_adv_var": round(float(c["C"]), 2),
                "asf_opt_var": round(float(c["F"]), 2),
                "asf_adv_var": round(float(c["G"]), 2),
            }

    nn_dists = sorted(
        min(
            haversine_m(float(a[1]), float(a[2]), float(b[1]), float(b[2]))
            for j, b in enumerate(records)
            if i != j
        )
        for i, a in enumerate(records)
    ) if len(records) >= 2 else [0.0]

    metadata = {
        "dataset_id": "mx-comarca-lagunera-23424291",
        "title": "Comarca Lagunera, Mexico — Groundwater Arsenic & Fluoride Monitoring Network (Zenodo 23424291)",
        "citation": (
            "Supplementary Material (2025): Optimal design of groundwater quality monitoring network "
            "using a multicriteria prioritization approach for toxicologically important trace elements "
            "(Arsenic and Fluoride). Zenodo. https://doi.org/10.5281/zenodo.23424291"
        ),
        "doi": "https://doi.org/10.5281/zenodo.23424291",
        "concept_doi": "https://doi.org/10.5281/zenodo.20357021",
        "source_url": "https://zenodo.org/records/23424291",
        "license": "CC BY 4.0",
        "method": "lab",
        "instrument": "Laboratory groundwater Arsenic (µg/L) & Fluoride (mg/L) survey; UTM WGS84 Zone 13N converted to WGS84",
        "source_unit": "ug/L",
        "retained_wells": len(records),
        "wells_by_water_use": dict(uses),
        "wells_by_priority": dict(priorities),
        "threshold_counts_ug_l": {
            "at_or_below_10": sum(v <= 10.0 for v in as_vals),
            "above_10": sum(v > 10.0 for v in as_vals),
            "above_50": sum(v > 50.0 for v in as_vals),
            "pct_above_10": round(100.0 * sum(v > 10.0 for v in as_vals) / len(as_vals), 1),
            "pct_above_50": round(100.0 * sum(v > 50.0 for v in as_vals) / len(as_vals), 1),
            "fluoride_above_1_5_mg_l": sum(v > 1.5 for v in f_vals),
        },
        "variance_reduction_milestones": vr_by_k,
        "methodology_comparison_note": (
            "The source paper optimizes regional kriging variance reduction across As + F + water-use "
            "priority weights (geostatistical monitoring-network design), whereas Aquifer optimizes "
            "neighborhood straight-line coverage of contaminated wells. Because median inter-well spacing "
            "is 1,541 m (0 within 100 m; 58 agricultural + 58 public supply) and 97.4% exceed 10 ug/L, "
            "household well-switching optimization is inapplicable and disabled; multicriteria monitoring "
            "priority weights and variance-reduction ranks are preserved per well."
        ),
        "spatial_density_assessment": {
            "median_nearest_neighbor_m": round(nn_dists[len(nn_dists) // 2], 1),
            "within_100m_count": sum(d <= 100.0 for d in nn_dists),
            "within_200m_count": sum(d <= 200.0 for d in nn_dists),
            "supports_neighborhood_optimization": False,
        },
    }

    args.output_dir.mkdir(parents=True, exist_ok=True)
    (args.output_dir / "mx_lagunera.json").write_text(
        json.dumps(records, separators=(",", ":")), encoding="utf-8"
    )
    (args.output_dir / "mx_lagunera_meta.json").write_text(
        json.dumps(metadata, indent=2) + "\n", encoding="utf-8"
    )
    print("=== MEXICO LAGUNERA ===")
    print(json.dumps(metadata, indent=2))


if __name__ == "__main__":
    main()
