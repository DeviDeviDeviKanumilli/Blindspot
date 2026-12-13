#!/usr/bin/env python3
"""Download a reproducible nationwide NWIS arsenic snapshot from official WQX 3.0.

The CSV is intentionally written to a caller-selected raw-data path rather than
into public assets. The processed, compact JSON is generated separately by
scripts/preprocess_usgs_wqp.py.

Example (PowerShell, from repository root):
    python scripts/fetch_wqp_national.py --output ../aquifer-raw/wqp-nationwide/wqp-us-nwis-arsenic-2018-2025.csv
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import hashlib
import os
import sys
import tempfile
import urllib.request
from pathlib import Path

API_QUERY = (
    "https://www.waterqualitydata.us/wqx3/Result/search?countrycode=US"
    "&characteristicName=Arsenic&siteType=Well&startDateLo=01-01-2018"
    "&startDateHi=12-31-2025&providers=NWIS&mimeType=csv&dataProfile=basicPhysChem"
)
START_DATE = dt.date(2018, 1, 1)
END_DATE = dt.date(2025, 12, 31)
REQUIRED_COLUMNS = {
    "Activity_MediaSubdivision",
    "Activity_StartDate",
    "DetectionLimit_MeasureA",
    "DetectionLimit_MeasureUnitA",
    "DetectionLimit_MeasureB",
    "DetectionLimit_MeasureUnitB",
    "Location_Identifier",
    "Result_Measure",
    "Result_MeasureQualifierCode",
    "Result_MeasureStatusIdentifier",
    "Result_MeasureUnit",
    "Result_ResultDetectionCondition",
}


def read_valid_snapshot(
    csv_path: Path, *, enforce_national_date_range: bool = True
) -> list[dict[str, str]]:
    """Read a complete WQX 3.0 arsenic CSV, optionally enforcing national query dates."""
    with csv_path.open("r", encoding="utf-8-sig", newline="") as source:
        reader = csv.DictReader(source, strict=True)
        headers = reader.fieldnames or []
        if not headers or len(headers) != len(set(headers)):
            raise ValueError("WQX CSV must have a non-empty header with unique column names")

        missing = REQUIRED_COLUMNS - set(headers)
        characteristic_column = (
            "Result_Characteristic"
            if "Result_Characteristic" in headers
            else "Characteristic_Name"
            if "Characteristic_Name" in headers
            else None
        )
        if characteristic_column is None:
            missing.add("Result_Characteristic")
        for standardized, original in (
            ("Location_LatitudeStandardized", "Location_Latitude"),
            ("Location_LongitudeStandardized", "Location_Longitude"),
        ):
            if standardized not in headers and original not in headers:
                missing.add(f"{standardized} or {original}")
        if missing:
            raise ValueError(f"Unexpected WQX CSV headers: missing {sorted(missing)}")

        rows: list[dict[str, str]] = []
        for row_number, row in enumerate(reader, start=2):
            if None in row or any(value is None for value in row.values()):
                raise ValueError(f"Malformed CSV row {row_number}: truncated or extra fields")

            characteristic = (row.get(characteristic_column) or "").strip()
            if characteristic.casefold() != "arsenic":
                raise ValueError(
                    f"Unexpected characteristic on CSV row {row_number}: {characteristic!r}; expected Arsenic"
                )
            raw_date = (row.get("Activity_StartDate") or "").strip()
            try:
                sample_date = dt.date.fromisoformat(raw_date)
            except ValueError as exc:
                raise ValueError(f"Invalid Activity_StartDate on CSV row {row_number}: {raw_date!r}") from exc
            if enforce_national_date_range and not START_DATE <= sample_date <= END_DATE:
                raise ValueError(
                    f"Activity_StartDate outside requested 2018-01-01 through 2025-12-31 range "
                    f"on CSV row {row_number}: {raw_date!r}"
                )
            rows.append(row)

    if not rows:
        raise ValueError("WQX returned a header-only CSV; refusing to use an empty snapshot")
    return rows


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", required=True, type=Path, help="raw CSV destination outside the app public directory")
    parser.add_argument("--timeout", type=int, default=1800, help="request timeout in seconds (default: 1800)")
    args = parser.parse_args()

    output = args.output.expanduser().resolve()
    output.parent.mkdir(parents=True, exist_ok=True)
    fd, temp_name = tempfile.mkstemp(prefix=f".{output.name}.", suffix=".download", dir=output.parent)
    temp_path = Path(temp_name)
    digest = hashlib.sha256()
    byte_count = 0
    request = urllib.request.Request(
        API_QUERY,
        headers={"User-Agent": "Aquifer reproducible WQX3 snapshot downloader/1.0", "Accept": "text/csv"},
    )

    try:
        with os.fdopen(fd, "wb") as destination, urllib.request.urlopen(request, timeout=args.timeout) as response:
            content_type = response.headers.get("Content-Type", "")
            while chunk := response.read(1024 * 1024):
                destination.write(chunk)
                digest.update(chunk)
                byte_count += len(chunk)
            destination.flush()
            os.fsync(destination.fileno())

        # Validate the complete download before it replaces any existing raw snapshot.
        rows = read_valid_snapshot(temp_path)
        row_count = len(rows)

        os.replace(temp_path, output)
        print(f"source: {API_QUERY}")
        print(f"content_type: {content_type}")
        print(f"raw_rows: {row_count}")
        print(f"bytes: {byte_count}")
        print(f"sha256: {digest.hexdigest()}")
        print(f"saved: {output}")
        return 0
    except Exception as exc:
        temp_path.unlink(missing_ok=True)
        print(f"WQX download failed: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
