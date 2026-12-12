"""Generate aggregate transitions only. Do not redistribute the raw station file."""
import csv, collections, json, sys
from pathlib import Path

stations = collections.defaultdict(list)
with open(sys.argv[1], encoding="utf-8-sig") as f:
    for row in csv.DictReader(f):
        key = tuple(row[k] for k in ("State","Station","Latitude","Longitude"))
        if all(key):
            stations[key].append(row)
pairs = []
for rows in stations.values():
    if len(rows)!=2 or not all(r["As_ppb"] for r in rows):
        continue
    by_season = {r["Season"]:float(r["As_ppb"]) for r in rows}
    if set(by_season)=={"Pre-Monsoon","Post-Monsoon"}:
        pairs.append((by_season["Pre-Monsoon"],by_season["Post-Monsoon"]))
def summary(t):
    return dict(total=len(pairs),before=sum(a>t for a,b in pairs),
                up=sum(a<=t<b for a,b in pairs),down=sum(b<=t<a for a,b in pairs))
assert summary(10)==dict(total=2007,before=85,up=13,down=53)
Path("src/data/transitions.json").write_text(json.dumps({t:summary(t) for t in (10,50)},indent=2))
