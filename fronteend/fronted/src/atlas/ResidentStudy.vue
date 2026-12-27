<script setup>
import {computed} from 'vue'
import {ChevronDown, ChevronRight, Download, Play, Route} from '@lucide/vue'
import {num} from './locations.js'
import FireHistory from './FireHistory.vue'

const props=defineProps({p:{type:Object,required:true}})
const emit=defineEmits(['mode','preview','fit','export'])
const model=computed(()=>props.p.population.model)
const choices=computed(()=>props.p.population.options)
const timed=computed(()=>props.p.population.timed)
const history=computed(()=>props.p.population.history)
const result=computed(()=>props.p.result)
const score=computed(()=>model.value.plans[props.p.mode].scores)
const ratio=(n,total)=>(100*n/total).toFixed(2)+'%'
function heat(value) {
  if(props.p.preview!=null) emit('fit')
  props.p.heat=value
}
</script>

<template>
  <section class="resident" aria-label="인구 기반 후보 비교">
    <div class="methods segments" role="group" aria-label="NSGA-II 배치안">
      <button v-for="(item,k) in choices" :key="k" :aria-pressed="p.mode===k"
        @click="p.mode!==k && emit('mode',k)">{{item.label}}</button>
    </div>
    <p class="intro">{{choices[p.mode].description}}</p>
    <div v-if="timed" class="conditions">
      <span>일반 4km/h</span><span>65세 이상 0.85m/s</span><span>경사 반영</span>
    </div>
    <div class="line"><b>10분 내 배정 추정</b><small>등록인구 {{num(result.n)}}명 기준</small></div>
    <div class="totals" role="group" aria-label="설치 전후 지도 전환">
      <button v-for="added in [false,true]" :key="String(added)" :aria-pressed="p.after===added" @click="p.after=added">
        <span>{{added?'3곳 추가 가정':'설치 전'}}</span>
        <strong>{{num(added?result.after:result.before)}}<span>명</span></strong>
        <span>{{ratio(added?result.after:result.before,result.n)}}</span>
      </button>
    </div>
    <div class="line gain"><b>+{{num(result.gain)}}명</b><span>이 중 65세 이상 약 {{num(result.older)}}명</span></div>
    <div v-if="timed" class="age-line">
      <span>65세 이상 배정</span>
      <b>{{num(result.oldBefore)}} → {{num(result.oldBefore+result.older)}}명</b>
    </div>
    <p>배정률이 10%p 이상 오르는 리 {{result.fair}}곳 · {{result.covered}}개 리 집계</p>
    <template v-if="p.mode==='fire'">
      <div class="line gain"><span>화재 이력 가중 배정률 개선</span><b>+{{result.exposure.toFixed(2)}}%p</b></div>
      <p>각 리의 주건축물 수에 해당 구의 주건축물 한 동당 5년간 건물 화재 건수를 곱해 가중치를 정했습니다. 시설별 화재 확률과는 구분해 주세요.</p>
    </template>
    <button class="primary full" @click="emit('preview','all')"><Play :size="15"/>전체 설치 전후 시뮬레이션</button>
    <button v-if="p.preview!=null" class="quiet full" @click="emit('fit')"><Route :size="15"/>재생 닫고 지도 보기</button>
    <div class="line candidates"><b>추가 후보지</b><small>각 {{num(model.size)}}명 수용 가정</small></div>
    <button class="candidate" v-for="pin in result.pins" :key="pin.id"
      :aria-pressed="p.preview===pin.id" @click="emit('preview',pin.id)">
      <span class="letter">{{pin.letter}}</span>
      <span><b>{{pin.area}}</b><small>{{pin.lat.toFixed(5)}}, {{pin.lon.toFixed(5)}}</small></span>
      <b class="gain">+{{num(pin.gain)}}명</b><ChevronRight :size="15"/>
    </button>
    <p v-if="p.focus" class="focus">{{p.focus.letter}} 후보의 신규 배정 지역<br>{{[...p.focus.benefits].join(' · ')}}</p>
    <p v-if="timed && p.focus">이 후보에 배정된 고령층 {{num(p.focus.older)}}명 · 1인당 평균 누적 오르막 {{(p.focus.climb/p.focus.gain).toFixed(1)}}m</p>
    <p v-if="timed"><i class="age-key"></i>주황색 점은 이동 중인 65세 이상 그룹입니다.</p>
    <p>후보를 누르면 2D·3D로 경로를 확대합니다. 점은 배정 그룹이며 크기는 100명·500명 기준으로 달라집니다.</p>
    <div class="segments view" role="group" aria-label="2D 지도 표시">
      <button :aria-pressed="!p.heat || p.preview!=null" @click="heat(false)">리별 배정 현황</button>
      <button :aria-pressed="p.heat && p.preview==null" @click="heat(true)">미배정 인구 히트맵</button>
    </div>
    <p v-if="p.heat && p.preview==null">500m 격자의 미배정 추정 인원을 상대 밀도로 표시합니다. 색이 진할수록 밀도가 높습니다.</p>
    <label class="select-field">
      <select aria-label="상주인구 법정리 상세" :value="p.selected" @change="emit('mode',p.mode,$event.target.value)">
        <option value="">전체 보기 · 법정리별 상세</option>
        <option v-for="r in result.areas" :key="r.code" :value="r.code">{{r.district}} {{r.name}}</option>
      </select><ChevronDown/>
    </label>
    <div v-if="p.current" class="local">
      <b>{{p.current.name}}</b>
      <p v-if="timed">건축물대장 {{num(p.current.ledger.entries)}}건 · 주건축물 {{num(p.current.ledger.main)}}동<br>
        주거용 주건축물 {{num(p.current.ledger.housing)}}동 중 6층 이상 {{num(p.current.ledger.highRise)}}동<br>
        주거용 주건축물 연면적 합 {{num(p.current.ledger.residentialArea)}}㎡</p>
      <p v-if="p.current.people==null">주민등록 원자료에 해당 리가 없어 집계에서 제외했습니다.</p>
      <template v-else>
        <p>등록 {{num(p.current.people)}}명 · 65세 이상 {{num(p.current.older)}}명<br>
          예상 배정 {{num(p.current.before)}} → {{num(p.current.after)}}명<br>
          <template v-if="timed">65세 이상 배정 {{num(p.current.oldBefore)}} → {{num(p.current.oldBefore+p.current.oldGain)}}명<br></template>
          OSM 주거건물 {{num(p.current.buildings)}}동 · 출발점 보정 {{p.current.anchored}}개 격자</p>
      </template>
      <p>리 상세는 전체 배치안에 따른 지역별 결과입니다.</p>
    </div>
    <button class="quiet full export" @click="emit('export')"><Download :size="15"/>법정리별 {{timed?'다섯':'네'}} 가지 배치안 받기 (CSV)</button>
    <FireHistory v-if="p.mode==='fire'" :history="history"/>
    <details v-else-if="timed">
      <summary>천안시 화재 이력 · {{num(history.events)}}건</summary>
      <FireHistory :history="history"/>
    </details>
    <details>
      <summary>{{timed?'다섯':'네'}} 가지 배치안 비교</summary>
      <table>
        <thead><tr><th>기준</th><th>추가 배정</th><th>65세 이상</th><th>개선 리</th><th v-if="timed">화재 가중</th></tr></thead>
        <tbody>
          <tr v-for="(item,k) in choices" :key="k" :class="{chosen:k===p.mode}">
            <th>{{item.label}}</th><td>{{num(p.population.plans[k].gain)}}명</td>
            <td>{{num(p.population.plans[k].older)}}명</td><td>{{p.population.plans[k].fair}}곳</td>
            <td v-if="timed">{{p.population.plans[k].exposure.toFixed(2)}}%p</td>
          </tr>
        </tbody>
      </table>
      <p>개선 리는 배정률이 10%p 이상 오른 지역입니다. 65세 이상은 추가 배정 중 고령층 추정 인원입니다.</p>
      <p>이전 {{timed?'평지 인구 우선안':'격자 기준 최대 연결안'}}의 위치 3곳을 현재 보행망과 정원 조건으로 다시 계산하면 {{num(model.priorGain)}}명이 추가 배정됩니다.</p>
    </details>
    <details>
      <summary>NSGA-II 탐색과 배정 기준</summary>
      <p>후보 {{num(model.eligible)}}곳에서 서로 다른 리의 교차점 3곳을 고릅니다. 기존 시설과 다른 후보까지 직선거리가 300m를 넘어야 합니다. 기존 법정리 시설 {{model.facilityCount}}곳의 정원 중앙값을 반올림했습니다.</p>
      <p v-if="timed">건축HUB 표제부 {{num(history.entries)}}건을 법정리·구별로 집계했습니다. 출발점은 인구 분포와 기존 OSM 주거건물 위치로 계산합니다. 고령층은 리별 연령 비율로 격자에 배분합니다.</p>
      <p v-if="timed">30m급 표면고도로 경사를 추정해 보행 방향과 연령별 이동 시간을 구했습니다. 도로 실측값과 차이가 있을 수 있습니다.</p>
      <p v-else>모든 연령에 시속 4km를 적용하며 경사는 반영하지 않습니다.</p>
      <p>10분 안에 도착하는 경로를 소요시간 순으로 배정합니다. 기존 시설에 먼저 배정하고, 남은 인원만 신규 후보에 배정합니다. 주황색 점선은 각 100m 이내의 추정 연결 구간입니다.</p>
      <p>세 번의 탐색에서 {{num(model.evaluated)}}개 조합을 평가했습니다. 추가 인원·고령층·개선 리 수·시간 절감{{timed?'·화재 이력':''}}을 함께 고려한 비지배 해는 {{model.frontier.length}}개입니다. 선택한 안은 10분 한도 기준 약 {{num(Math.round(score[3]/6000))}}인·분을 절감합니다.</p>
      <p>기존과 설치 후 모두 배정되지 않은 인원은 재생하지 않습니다. 혼잡, 신호 대기, 건물 내부 이동은 반영하지 않습니다.</p>
    </details>
    <p class="study-note">{{model.registration}} 주민등록인구를 2025년 인구 분포로 나눈 연구용 추정치입니다. 학정리는 원자료 누락으로 제외했습니다. 실제 부지와 보행 가능 여부는 현장 확인이 필요합니다.</p>
    <p class="sources">
      <a :href="timed?'?study=flat#siting':'?study=relief#siting'">{{timed?'이전 평지 모형 보기':'경사·연령을 반영한 모형 보기'}}</a><br>
      <template v-if="timed">
        <a href="https://www.data.go.kr/data/15044720/fileData.do" target="_blank" rel="noopener">건축HUB 표제부 {{model.ledgerMonth}}</a> ·
        <a href="https://www.data.go.kr/data/15044003/fileData.do" target="_blank" rel="noopener">소방청 화재발생 정보</a><br>
        <a href="https://registry.opendata.aws/copernicus-dem/" target="_blank" rel="noopener">Copernicus GLO-30</a><br>
        <small lang="en">{{model.attribution.split(' · ').at(-1)}}</small><br>
      </template>
      <a href="https://www.data.go.kr/data/15099158/fileData.do" target="_blank" rel="noopener">행정안전부</a> ·
      <a href="https://hub.worldpop.org/geodata/summary?id=74031" target="_blank" rel="noopener">WorldPop</a>
      <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a><br>
      <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors · ODbL</a>
      <br>보행망·주거건물 {{model.osm.slice(0,10)}} · <a href="https://github.com/jsb3182/gis3dproject_version2_nsu_graduation/tree/codex/atlas-release/python/webgis/walk" target="_blank" rel="noopener">산출 코드</a>
    </p>
  </section>
</template>

<style scoped>
.resident{font-size:14px}
.methods button,.view button{font-size:13px;letter-spacing:-.04em;min-height:37px;white-space:nowrap;padding:0 3px}
.resident p{font-size:12.5px;line-height:1.65;color:var(--muted);margin:7px 0;word-break:keep-all}
.resident .intro{margin:9px 0 10px}
.conditions,.age-line{display:flex;align-items:center;justify-content:space-between;font-size:12px;color:var(--muted);gap:5px;flex-wrap:wrap}
.conditions{margin:0 0 13px;border-bottom:1px solid var(--line);padding-bottom:9px}
.age-line{margin-top:6px;font-variant-numeric:tabular-nums}
.age-line b{color:var(--ink);font-size:13px}
.age-key{display:inline-block;width:9px;height:9px;border-radius:50%;background:#bc460a;margin-right:5px}
.sources small{display:block;margin:4px 0;line-height:1.45;font-size:11px}
.sources small+br{display:none}
.methods button{padding:0;min-width:0;font-size:12.5px}
@media(max-width:360px){.resident .methods{flex-wrap:wrap}.resident .methods button{flex:1 1 32%}}
.line{display:flex;justify-content:space-between;align-items:baseline;gap:4px;flex-wrap:wrap}
small{font-size:12px;color:var(--muted)}
.totals{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin:8px 0}
.totals button{display:grid;gap:1px;text-align:left;border:1px solid var(--line);border-radius:9px;padding:9px 12px;font-size:13px;color:var(--muted)}
.totals button[aria-pressed=true]{color:#1248b9;background:#eff5ff;border-color:var(--blue);box-shadow:inset 0 0 0 1px var(--blue)}
.totals strong{font-size:26px;color:var(--ink);line-height:1.4;font-weight:730}
.totals strong span{font-size:13px;font-weight:500;margin-left:3px}
.gain{color:#006963;font-size:13px}
.line.gain b{font-size:16px}
.full{width:100%;margin-top:6px;min-height:42px}
.candidates{margin:18px 0 4px}
.candidate{width:100%;display:grid;grid-template-columns:27px 1fr auto 15px;align-items:center;text-align:left;gap:9px;padding:9px 3px;border-bottom:1px solid var(--line);transition:background .15s}
.candidate:hover,.candidate[aria-pressed=true]{background:var(--wash)}
.candidate small{display:block;margin-top:2px}
.letter{color:white;background:#6343ac;font-weight:700;line-height:26px;border-radius:50%;text-align:center}
.focus,.local{padding:10px 12px;border-left:3px solid var(--blue);background:var(--wash)}
.view{margin:13px 0 9px}
.export,.sources a{color:var(--blue)}
.sources a{text-underline-offset:3px}
details{border-top:1px solid var(--line);font-size:13px}
summary{padding:12px 0;cursor:pointer;font-weight:650}
.study-note{padding-left:10px;border-left:3px solid #b78030}
table{border-collapse:collapse;width:100%;font-size:12px;text-align:right}
td,th{padding:6px 2px}
th:first-child{text-align:left}
.chosen{color:var(--blue);background:var(--wash)}
@media(max-width:390px){.methods button{font-size:12px;padding:0 1px}}
</style>
