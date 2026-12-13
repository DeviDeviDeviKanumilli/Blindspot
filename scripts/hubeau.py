"""Build regional snapshots from ADES via Hub'Eau. Run from repository root."""
import json, unicodedata, re, sys
from urllib.request import urlopen
from pathlib import Path
from collections import defaultdict

url = ('https://hubeau.eaufrance.fr/api/v1/qualite_nappes/analyses?code_param=1369'
       '&date_debut_prelevement=2024-01-01&date_fin_prelevement=2024-12-31&size=5000'
       '&fields=bss_id,latitude,longitude,nom_commune_actuel,nom_region,date_debut_prelevement,resultat,code_remarque_analyse,code_unite,code_qualification')
latest = {}
page = 1
seen = 0
while True:
    with (open(sys.argv[1]+str(page)) if len(sys.argv)>1 else urlopen(url+'&page='+str(page))) as stream:
        payload = json.load(stream)
    seen += len(payload['data'])
    for r in payload['data']:
        sid, date = r['bss_id'], r['date_debut_prelevement']
        if not (sid and date and r['nom_region'] and r['latitude'] and r['longitude']):
            continue
        if sid not in latest or date > latest[sid][0]['date_debut_prelevement']:
            latest[sid] = [r]
        elif date == latest[sid][0]['date_debut_prelevement'] and r not in latest[sid]:
            latest[sid].append(r)
    if not payload['next']:
        break
    page += 1
assert seen == payload['count']
groups = defaultdict(list)
for sid, samples in sorted(latest.items()):
    if len(samples) != 1:
        continue
    r = samples[0]
    remark, value = r['code_remarque_analyse'], r['resultat']
    if r['code_qualification'] != '1' or r['code_unite'] != '280' or remark not in (1,2,10):
        continue
    if value is None or value < 0 or (remark != 1 and not value):
        continue
    groups[r['nom_region']].append([sid,r['latitude'],r['longitude'],value,remark,r['nom_commune_actuel'] or sid,r['date_debut_prelevement'][:10]])
regions, data = [], {}
for name, rows in sorted(groups.items()):
    slug = unicodedata.normalize('NFKD',name.lower()).encode('ascii','ignore').decode()
    key = 'fr-'+re.sub('[^a-z0-9]+','-',slug)
    data[key] = rows
    regions.append(dict(id=key,name=name,count=len(rows),lat=sum(r[1] for r in rows)/len(rows),lon=sum(r[2] for r in rows)/len(rows)))
for file, items in [('hubeau',data),('hubeau_meta',regions)]:
    Path('src/data/'+file+'.json').write_text(json.dumps(items,ensure_ascii=False,separators=(',',':'))+'\n')
print(len(regions),sum(map(len,data.values())))
