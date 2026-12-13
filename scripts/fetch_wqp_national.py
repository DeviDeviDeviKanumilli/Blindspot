#!/usr/bin/env python3
"""Download a reproducible nationwide NWIS arsenic snapshot from official WQX 3.0.

The CSV is intentionally written to a caller-selected raw-data path rather than
into public assets. The processed, compact JSON is generated separately by
scripts/preprocess_usgs_wqp.py.

Example (PowerShell, from repository root):
    python scripts/fetch_wqp_national.py --output ..\aquifer-raw\wqp-nationwide\wqp-us-nwis-arsenic-2018-2025.csv
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import os
import shutil
import sys
import tempfile
import urllib.request
from pathlib import Path

API_QUERY = (
    "https://www.waterqualitydata.us/wqx3/Result/search?countrycode=US"
    "&characteristicName=Arsenic&siteType=Well&startDateLo=01-01-2018"
    "&startDateHi=12-31-2025&providers=NWIS&mimeType=csv&dataProfile=basicPhysChem"
)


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

        # Validate the download before it replaces any existing raw snapshot.
        with temp_path.open("r", encoding="utf-8-sig", newline="") as source:
            reader = csv.DictReader(source)
            headers = set(reader.fieldnames or [])
            required = {"Location_Identifier", "Activity_StartDate", "Characteristic_Name"}
            if not required.issubset(headers):
                raise ValueError(f"Unexpected WQX CSV headers: missing {sorted(required - headers)}")
            row_count = 0
            for row_number, row in enumerate(reader, start=2):
                if None in row or any(value is None for value in row.values()):
                    raise ValueError(f"Malformed CSV row {row_number}: truncated or extra fields")
                row_count += 1

        if row_count == 0:
            raise ValueError("WQX returned a header-only CSV; refusing to replace the raw snapshot")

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
