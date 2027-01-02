// train.py와의 파이프 전용. 좌표와 격자 식별자는 전달하지 않는다.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {decodeCity} from '../../src/atlas/cityData.js'
import {collectAI,radius} from '../../src/atlas/cityAIFeatures.js'

if(process.stdout.isTTY) throw Error('직접 실행하지 말고 train.py로 학습하세요.')
function source(name,sha) {
  const file=readFileSync(new URL('../../../../.tmp/atlas-city/'+name,import.meta.url))
  assert.equal(createHash('sha256').update(file).digest('hex'),sha,name+'의 버전을 확인하세요.')
  return JSON.parse(file)
}
const city=await decodeCity(source('city.json','62f1a218fa9d3cefaa69e4bb31209bea6752b636cd7d545239ed10833f55551e'))
const graph=source('graph.json','441d4f663ae30ed0cefce3c57d25e962350b76946de97bf018bfb44692237a13')
assert.equal(city.cells.length,graph.cells.length)
const grids=new Map()
const rows=collectAI(city).map(({i,group,x,edges,reached})=>{
  const local=graph.cells[i]
  for(const k of ['code','node','lon','lat']) assert.equal(city.cells[i][k],local[k])
  assert.ok(local.id && x)
  if(!grids.has(local.id)) grids.set(local.id,grids.size)
  return {grid:grids.get(local.id),group,x,edges,y:Number(reached)}
})
process.stdout.write(JSON.stringify({radius,rows}))
