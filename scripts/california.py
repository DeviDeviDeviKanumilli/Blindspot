"""Build the historical California monitoring subset from a WQX 3.0 CSV."""
import csv
import datetime
import json
import math
import pathlib
import sys

URL = ("https://www.waterqualitydata.us/wqx3/Result/search?statecode=US%3A06"
       "&characteristicName=Arsenic&siteType=Well&startDateLo=01-01-2022"
       "&startDateHi=12-31-2023&mimeType=csv&zip=no&dataProfile=fullPhysChem")
required = dict(Org_Identifier="USGS", Location_StatePostalCode="CA", Location_Type="Well",
                Activity_TypeCode="Sample-Routine", Activity_MediaSubdivision="Groundwater",
                Result_Characteristic="Arsenic", Result_MeasureStatusIdentifier="Accepted",
                Result_MeasureUnit="ug/L", Result_MeasureQualifierCode="",
                Result_SampleFraction="Filtered field and/or lab", Result_MeasureType="Actual")
if len(sys.argv) != 2:
    sys.exit(f"Download {URL} and pass the CSV path")
observations = {}
with open(sys.argv[1], encoding="utf-8-sig") as f:
    for row in csv.DictReader(f):
        if any(row[k] != v for k, v in required.items()):
            continue
        try:
            value = float(row["Result_Measure"])
            lat, lon = float(row["Location_Latitude"]), float(row["Location_Longitude"])
            day = datetime.date.fromisoformat(row["Activity_StartDate"])
        except ValueError:
            continue
        if not (math.isfinite(value) and value >= 0 and 32 < lat < 43 and -125 < lon < -114 and day.year in (2022, 2023)):
            continue
        key = row["Result_MeasureIdentifier"]
        assert key and key not in observations
        observations[key] = dict(id=row["Location_Identifier"], county=row["Location_CountyName"],
                                 lat=lat, lon=lon, date=str(day), value=value, result=key,
                                 unit=row["Result_MeasureUnit"])
assert observations
rows = sorted(observations.values(), key=lambda r: (r["id"], r["date"], r["result"]))
print(len(rows), len(set(r["id"] for r in rows)))
pathlib.Path("src/data/california.json").write_text(json.dumps(dict(url=URL, rows=rows), indent=2)+"\n")
