"""Run from repo root with Dataset2.csv as the first argument."""
import csv, sys, json
from pathlib import Path
with open(sys.argv[1], encoding="utf-8-sig") as source:
    points = [[r["Well_ID"],float(r["Latitude"]),float(r["Longitude"]),float(r["As_ppb"])]
              for r in csv.DictReader(source) if r["Latitude"] and r["Longitude"]]
assert len(points)==6595 and len({p[0] for p in points})==len(points)
Path("src/data/bd.json").write_text(json.dumps(points,separators=(",",":")))

with open(sys.argv[1], encoding="utf-8-sig") as source:
    villages = {"BD-"+r["Well_ID"]: r["Village"].strip().title()
                for r in csv.DictReader(source) if r["Latitude"] and r["Longitude"]}
Path("src/data/villages.json").write_text(json.dumps(villages,separators=(",",":")))
