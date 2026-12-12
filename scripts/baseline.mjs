import {readFileSync} from 'node:fs'
import {distanceMeters} from '../src/engine/spatial.ts'
const points=JSON.parse(readFileSync(new URL('../src/data/bd.json',import.meta.url))).map(([id,latitude,longitude,v])=>({id,latitude,longitude,v}))
const high=points.filter(p=>p.v>50)
const candidates=points.filter(p=>p.v<=10)
const nearest=high.map(p=>Math.min(...candidates.map(s=>distanceMeters(p,s))))
console.log({total:points.length,above50:high.length,belowOrEqual10:candidates.length})
for(const radius of [50,100,200]){
 const covered=nearest.filter(d=>d<=radius).length
 console.log(radius,covered,(covered/high.length*100).toFixed(1)+'%')
}
