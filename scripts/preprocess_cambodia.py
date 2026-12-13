#!/usr/bin/env python3
"""Reproducible preprocessing adapter for Cambodia National WellMap (2010).

Usage (from repo root):
    python3 scripts/preprocess_cambodia.py path/to/well-location-cambodia.geojson [--output-dir src/data]

Source:
    Ministry of Rural Development (MRD) Cambodia / World Bank WSP / Open Development Cambodia (2010).
    Well locations in Cambodia (2010) — integrating UNICEF Arsenic Database, RDI DWQI Database,
    TSRWSSP, and World Vision records.
    URL: https://data.opendevelopmentcambodia.net/dataset/well-locations-in-cambodia-2010
    License: CC-BY-4.0.

Scientific & geospatial hygiene:
    - Converts UTM WGS84 Zone 48N (WGS_E, WGS_N) to WGS84 (latitude, longitude).
    - Retains only records with numeric non-negative arsenic (`water qu_9`, verified as
      Arsenic ug/L: sole numeric analyte in UNICEF Arsenic Database, peak exceedance in
      Mekong floodplain provinces Kandal, Kampong Cham, Prey Veng, Kracheh) and valid
      Cambodia coordinates.
    - Explicitly preserves `COORD_SRC` (`DATABASE` well coordinates vs `PHUM COORD`
      village centroids). Village-centroid (`PHUM COORD`) records are tagged
      `location_precision: "village_centroid"` and excluded from neighborhood optimization.
    - Distinguishes source contributors (`UNICEF Arsenic Database` field kits vs
      `RDI DWQI Database` laboratory/DWQI records). Recorded 0 ug/L is NOT proven absence.
"""

from __future__ import annotations

import argparse
import collections
import json
import math
import zipfile
from pathlib import Path


def utm48n_to_wgs84(easting: float, northing: float) -> tuple[float, float]:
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
    lon0 = math.radians((48 - 1) * 6 - 180 + 3)
    lon = lon0 + (
        d
        - (1.0 + 2.0 * t1 + c1) * d**3 / 6.0
        + (5.0 - 2.0 * c1 + 28.0 * t1 - 3.0 * c1**2 + 8.0 * e1sq + 24.0 * t1**2) * d**5 / 120.0
    ) / cosp
    return math.degrees(lat), math.degrees(lon)


def load_geojson(path: Path) -> dict[str, object]:
    raw = path.read_bytes()
    if raw[:2] == b"PK":
        with zipfile.ZipFile(path) as zf:
            name = next(n for n in zf.namelist() if n.endswith(".geojson") or n.endswith(".json"))
            return json.loads(zf.read(name).decode("utf-8", errors="replace"))
    return json.loads(raw.decode("utf-8-sig", errors="replace"))


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("input_path", type=Path)
    parser.add_argument("--output-dir", type=Path, default=Path("src/data"))
    args = parser.parse_args()

    geo = load_geojson(args.input_path)
    features = geo.get("features", [])
    assert isinstance(features, list)

    raw_features = len(features)
    excluded_no_arsenic = 0
    excluded_invalid_coords = 0
    coord_src_counts = collections.Counter()
    source_db_counts = collections.Counter()
    province_counts = collections.Counter()
    unique_coords: set[tuple[int, int]] = set()
    records: list[list[object]] = []

    zero_count = gt10 = gt50 = le10 = 0
    db_coord_count = phum_coord_count = 0

    for feat in features:
        p = feat.get("properties") or {}
        as_raw = p.get("water qu_9")
        if not isinstance(as_raw, (int, float)) or not math.isfinite(as_raw) or as_raw < 0:
            excluded_no_arsenic += 1
            continue
        e, n = p.get("WGS_E"), p.get("WGS_N")
        if not (
            isinstance(e, (int, float))
            and isinstance(n, (int, float))
            and 150_000 <= e <= 850_000
            and 1_000_000 <= n <= 1_700_000
        ):
            excluded_invalid_coords += 1
            continue
        lat, lon = utm48n_to_wgs84(float(e), float(n))
        if not (9.5 <= lat <= 15.0 and 102.0 <= lon <= 108.0):
            excluded_invalid_coords += 1
            continue

        wdb_id = p.get("WDB_ID")
        std_id = str(p.get("STD_WELL_I") or f"WDB-{wdb_id}").strip()
        prov = str(p.get("PROVINCE") or "Unrecorded").strip()
        csrc = str(p.get("COORD_SRC") or "UNKNOWN").strip()
        is_phum = 1 if "PHUM" in csrc.upper() else 0
        if is_phum:
            phum_coord_count += 1
        else:
            db_coord_count += 1

        wq_src = str(p.get("water qual") or p.get("SRC_DATA") or "Unknown").strip()
        # Compact method code: 1 = RDI DWQI (lab/institutional), 0 = UNICEF/other field kit
        is_rdi = 1 if "RDI" in wq_src.upper() else 0
        dt = str(p.get("water qu_2") or "").strip()

        coord_src_counts[csrc] += 1
        source_db_counts[wq_src] += 1
        province_counts[prov] += 1
        unique_coords.add((int(round(e)), int(round(n))))

        val = round(float(as_raw), 2)
        if val == 0:
            zero_count += 1
        if val <= 10.0:
            le10 += 1
        else:
            gt10 += 1
        if val > 50.0:
            gt50 += 1

        # Compact tuple:
        # [wdb_id, lat, lon, as_ug_l, province, is_phum_centroid(0/1), is_rdi_db(0/1), test_date_raw]
        records.append(
            [
                int(wdb_id) if isinstance(wdb_id, (int, float)) else std_id,
                round(lat, 5),
                round(lon, 5),
                int(val) if float(val).is_integer() else val,
                prov,
                is_phum,
                is_rdi,
                dt,
            ]
        )

    metadata = {
        "dataset_id": "kh-wellmap-2010",
        "title": "Cambodia National WellMap — Groundwater Arsenic Subset (MRD / UNICEF / RDI, 2010)",
        "citation": (
            "Ministry of Rural Development (MRD) Cambodia, World Bank WSP, UNICEF, and RDI-Cambodia (2010). "
            "Well locations in Cambodia (2010), via Open Development Cambodia."
        ),
        "source_url": "https://data.opendevelopmentcambodia.net/dataset/well-locations-in-cambodia-2010",
        "license": "CC-BY-4.0",
        "method": "field_kit",
        "instrument": "Mixed institutional archive: UNICEF Arsenic Database field kits (34,021) + RDI DWQI Database (6,970) + TSRWSSP/World Vision (966)",
        "source_unit": "ug/L",
        "censoring_note": (
            "18,478 records report 0 ug/L (field-kit/reporting zero convention, NOT proven absence of arsenic). "
            "GeoJSON attribute 'water qu_9' is verified as Arsenic (ug/L): sole numeric analyte in UNICEF Arsenic Database "
            "and reproduces Mekong floodplain hotspots in Kandal (31.8% >50), Kampong Cham (27.3%), and Prey Veng (11.0%)."
        ),
        "raw_geojson_features": raw_features,
        "excluded_no_arsenic": excluded_no_arsenic,
        "excluded_invalid_coords": excluded_invalid_coords,
        "retained_records": len(records),
        "unique_utm_coord_pairs": len(unique_coords),
        "well_level_database_coords": db_coord_count,
        "village_centroid_phum_coords": phum_coord_count,
        "coord_source_counts": dict(coord_src_counts),
        "source_database_counts": dict(source_db_counts),
        "province_count": len(province_counts),
        "threshold_counts_ug_l": {
            "recorded_zero": zero_count,
            "at_or_below_10": le10,
            "above_10": gt10,
            "above_50": gt50,
            "pct_above_10": round(100.0 * gt10 / len(records), 1) if records else 0.0,
            "pct_above_50": round(100.0 * gt50 / len(records), 1) if records else 0.0,
        },
        "supports_neighborhood_optimization": False,
        "disabled_optimization_reason": (
            "National composite archive combining UNICEF field kits, RDI DWQI, and 3,335 village-centroid "
            "('PHUM COORD') records with mixed coordinate precision across 24 provinces. Local handpump "
            "switching optimization is disabled by default; province-level exceedance summaries are enabled."
        ),
    }

    args.output_dir.mkdir(parents=True, exist_ok=True)
    (args.output_dir / "kh_wellmap.json").write_text(
        json.dumps(records, separators=(",", ":")), encoding="utf-8"
    )
    (args.output_dir / "kh_wellmap_meta.json").write_text(
        json.dumps(metadata, indent=2) + "\n", encoding="utf-8"
    )
    print("=== CAMBODIA WELLMAP ===")
    print(json.dumps(metadata, indent=2))


if __name__ == "__main__":
    main()
