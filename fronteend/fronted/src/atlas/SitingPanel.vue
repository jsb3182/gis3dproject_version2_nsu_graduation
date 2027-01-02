<script setup>
import { computed, ref, watch } from 'vue'
import { ArrowLeft, ChevronDown, ChevronRight, Download, Play, Route } from '@lucide/vue'
import { num } from './locations.js'
import { comparisonCsv, exclusion, schemes } from './siting.js'
import ResidentStudy from './ResidentStudy.vue'
import { residentsCsv } from './residents.js'

const props=defineProps({p:{type:Object,required:true}})
const emit=defineEmits(['back','mode','preview','fit','example','city'])
const model=computed(()=>props.p.study?.model)
const results=computed(()=>props.p.result)
const scores=computed(()=>props.p.mode==='spread' ? model.value.spreadScores : model.value.scores)
const local=computed(()=>props.p.mode==='local')
const ratio=(n,total)=>total ? (100*n/total).toFixed(2)+'%' : '산출 불가'
const filter=ref('zero')
const matches=computed(()=>props.p.ranked.filter(r=>filter.value==='zero' ? !r.before :
  filter.value==='blocked' ? !r.eligible : true))
const panel=ref(null)
watch(()=>[props.p.mode,props.p.selected],()=>{
  const local=props.p.weighted && props.p.selected && panel.value?.querySelector('.local')
  if(local) local.scrollIntoView({block:'nearest'})
  else panel.value?.scrollTo({top:0})
},{flush:'post'})
function exportCsv() {
  const csv=props.p.weighted ? residentsCsv(props.p.population) : comparisonCsv(props.p.study)
  const data=new Blob([csv],{type:'text/csv;charset=utf-8'})
  const link=document.createElement('a')
  link.href=URL.createObjectURL(data)
  link.download=props.p.weighted ? '천안시_법정리_인구기반_NSGAII.csv' : '천안시_법정리_대피소_설치전후.csv'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),1000)
}
</script>

<template>
  <div class="research siting-panel" ref="panel">
    <div class="panel-title">
      <h1>대피소 추가 입지</h1>
      <button class="quiet" @click="emit('back')"><ArrowLeft :size="14"/>접근성 지도</button>
    </div>
    <button class="secondary" style="width:100%;margin-bottom:12px" @click="emit('city')">천안시 전체 · 동적 대피 분석 <ChevronRight :size="16"/></button>
    <div class="basis" role="group" aria-label="입지 비교 기준">
      <button :aria-pressed="p.weighted" @click="!p.weighted && emit('mode','people')">상주인구 · 보행망</button>
      <button :aria-pressed="!p.weighted" @click="p.weighted && emit('mode','selected')">기존 격자 기준</button>
    </div>
    <div v-if="p.status==='error'" class="empty" role="alert">
      기존 도로와 입지 결과를 대조할 수 없습니다.
      <button class="secondary" @click="p.load()">다시 불러오기</button>
    </div>
    <div v-else-if="p.weighted && p.populationState==='error'" class="empty" role="alert">
      상주인구와 보행 경로를 불러오지 못했습니다.
      <button class="secondary" @click="p.loadResidents()">다시 불러오기</button>
      <a href="?study=relief#siting">기존 격자·경사 모형 열기</a>
    </div>
    <p v-else-if="!results" class="hint" role="status">천안시 법정리와 후보 경로를 확인하고 있습니다.</p>
    <ResidentStudy v-else-if="p.weighted" :p="p" @mode="(m,code)=>emit('mode',m,code)"
      @preview="id=>emit('preview',id)" @fit="emit('fit')" @example="emit('example')" @export="exportCsv"/>
    <template v-else>
      <label class="select-field large">
        <select aria-label="법정리 단독 검토" :value="p.selected"
          @change="emit('mode',$event.target.value ? 'local' : 'selected',$event.target.value)">
          <option value="">천안시 법정리 전체 ({{p.rows.length}}개)</option>
          <option v-for="r in p.rows" :key="r.code" :value="r.code">{{r.district}} {{r.name}}</option>
        </select><ChevronDown/>
      </label>
      <div class="segments options" role="group" aria-label="배치 방법">
        <button v-for="(label,key) in schemes" :key="key" :aria-pressed="p.mode===key"
          @click="p.mode!==key && emit('mode',key)">{{label}}</button>
      </div>
      <p>{{local ? '선택한 리 안에 한 곳만 추가한 경우입니다.' : p.mode==='spread' ?
        '서로 다른 세 리에 한 곳씩 추가합니다.' : '신규 연결 격자 수를 최대로 하는 세 곳의 조합입니다.'}}</p>
      <div class="summary-head"><b>{{p.scope}} · 10분 내 연결</b><span>시속 4km</span></div>
      <div class="compare" role="group" aria-label="설치 전후 지도 전환">
        <button v-for="choice in [false,true]" :key="String(choice)" :aria-pressed="p.after===choice" @click="p.after=choice">
          <span>{{choice ? '설치 후 가정' : '설치 전'}}</span>
          <strong>{{num(choice ? results.after : results.before)}}<small> / {{num(results.n)}}개</small></strong>
          <span>{{ratio(choice ? results.after : results.before,results.n)}}</span>
        </button>
      </div>
      <div class="impact" aria-live="polite">
        <b>새로 연결되는 격자 {{results.gain}}개</b>
        <span v-if="!local">연결 없는 리 {{results.zero}} → {{results.zero-results.restored}}곳</span>
        <span v-else>남는 미연결 {{results.n-results.after}}개</span>
      </div>
      <p v-if="!local">기존 연결이 없던 {{results.restored}}개 리에서 처음으로 10분 내 경로가 생깁니다.</p>
      <p v-else>교차점 {{p.current.junctions}}곳 중 거리 기준 통과 {{p.current.clear}}곳 · 적격 후보 {{p.current.eligible}}곳</p>
      <section v-if="results.pins.length">
        <div class="summary-head"><b>후보 권역 {{results.pins.length}}곳</b><span>교차점 주변 검토</span></div>
        <button class="pin" v-for="pin of results.pins" :key="pin.id"
          :aria-pressed="p.preview===pin.id" @click="emit('preview',pin.id)">
          <span class="letter">{{pin.letter}}</span>
          <span><b>{{pin.area}}</b><small>{{pin.lat.toFixed(5)}}, {{pin.lon.toFixed(5)}}</small></span>
          <span class="addition">+{{pin.gain}}개</span><ChevronRight :size="16"/>
        </button>
        <p v-if="p.focus" class="focus">{{p.focus.letter}} 후보로 새로 연결되는 리<br>{{[...p.focus.benefits].join(' · ')}}</p>
        <button class="primary full" @click="emit('preview','all')">
          <Play :size="15"/>{{local ? '이 리' : '전체'}} 설치 전후 시뮬레이션
        </button>
        <button v-if="p.preview!=null" class="quiet full" @click="emit('fit')"><Route :size="15"/>재생 닫고 범위 전체 보기</button>
        <p>후보를 누르면 해당 경로를 2D·3D로 확대합니다. 점 하나는 격자 중심 한 곳입니다. 전후 모두 미연결인 중심은 재생에서 제외합니다. 새로 연결될 점은 설치 전에는 제자리에 남습니다.</p>
      </section>
      <p v-else class="empty-result"><b>단독 후보 없음</b><br>{{exclusion(p.current)}}. 이 조건에서 선정된 후보가 없어 기존 연결을 유지합니다.</p>
      <button class="export quiet" @click="exportCsv"><Download :size="15"/>법정리 {{p.rows.length}}개 비교표 받기 (CSV)</button>
      <details>
        <summary>접근성이 부족한 리 살펴보기</summary>
        <label class="select-field">
          <select aria-label="접근성 부족 목록 필터" v-model="filter">
            <option value="zero">10분 내 연결 없음</option>
            <option value="blocked">적격 후보 없음</option>
            <option value="all">모든 리</option>
          </select><ChevronDown/>
        </label>
        <p>{{matches.length}}개 리 · 기존 연결률이 낮은 순이며 동률이면 미연결 격자가 많은 순입니다.</p>
        <div class="rank">
          <button v-for="r in matches" :key="r.code" @click="emit('mode','local',r.code)">
            <span>{{r.name}}</span><span>연결 {{r.before}} / {{r.total}}개</span><ChevronRight :size="14"/>
          </button>
        </div>
      </details>
      <details>
        <summary>선정 기준과 계산 검증</summary>
        <p>500m 격자 중심에서 같은 구 시설까지 10분 이내인 경로를 비교합니다. 미연결 격자마다 동일한 가중치를 줍니다. 이 분석은 유동인구, 시설 정원과 혼잡을 계산하지 않습니다.</p>
        <p>표준노드링크의 세 갈래 이상 교차점 중 기존 시설에서 300m를 넘고 해당 리에 신규 연결이 생기는 {{num(model.eligible)}}곳을 선별했습니다. 주황 점선은 각각 최대 250m인 추정 연결 구간입니다.</p>
        <p v-if="!local">유전알고리즘으로 후보 조합을 탐색했습니다. 신규 연결 격자 수가 같으면 처음 연결되는 리 수, 이후 새 경로의 거리 합이 짧은 순으로 골랐습니다. 각 중심은 한 번만 셉니다.</p>
        <p v-if="!local">신규 연결 수는 탐욕법 {{scores.greedy}}개, 유전 탐색 {{scores.genetic}}개, 분기 한정 검증 {{scores.optimal}}개입니다.</p>
        <p v-else>해당 리의 적격 교차점을 모두 비교해 리 내부의 신규 연결 격자 수가 가장 많은 한 곳을 고릅니다. 동률이면 새 경로 거리 합이 짧은 곳을 우선합니다.</p>
      </details>
      <p class="caveat">교차점은 주변 부지를 조사하기 위한 기준 위치입니다. 토지 소유권과 건축 가능 여부, 실제 보행로는 현장 확인이 필요합니다.</p>
    </template>
  </div>
</template>

<style scoped>
.siting-panel{font-variant-numeric:tabular-nums}
.siting-panel h1{font-size:21px}
.basis{display:flex;margin:9px 0 13px;border-bottom:1px solid var(--line)}
.basis button{flex:1;padding:11px 0;border-bottom:2px solid transparent;font-size:14px;color:var(--muted)}
.basis button[aria-pressed=true]{color:var(--blue);font-weight:700;border-color:var(--blue)}
.siting-panel p{font-size:12.5px;line-height:1.65;color:var(--muted);word-break:keep-all;margin:7px 0}
.options{margin:12px 0 10px}
.options button{font-size:13px;min-height:34px}
.summary-head,.impact,.rank button{display:flex;align-items:center;justify-content:space-between;gap:5px}
.summary-head{margin:17px 0 9px;font-size:14px}
.summary-head span,.impact span,.pin small{color:var(--muted);font-size:12px}
.compare{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.compare button{display:grid;justify-content:start;text-align:left;gap:2px;padding:10px 12px;font-size:12px;border-radius:9px;border:1px solid var(--line);color:var(--muted)}
.compare button[aria-pressed=true]{border-color:var(--blue);background:#eff5ff;color:#1449ac;box-shadow:inset 0 0 0 1px var(--blue)}
.compare strong{font-size:26px;line-height:1.4;color:var(--ink)}
.compare small{font-size:13px;font-weight:500}
.impact{color:#006867;font-size:13px;padding:11px 0 0;flex-wrap:wrap}
.pin{display:grid;grid-template-columns:27px 1fr auto 16px;width:100%;text-align:left;gap:10px;padding:9px 4px;font-size:14px;border-bottom:1px solid var(--line)}
.pin:hover,.pin[aria-pressed=true],.rank button:hover{background:#f3f6fa}
.letter{border-radius:50%;width:26px;line-height:26px;text-align:center;color:white;background:#6343ac;font-weight:700}
.pin small{display:block;font-size:11px;margin-top:2px}
.addition{font-size:13px;color:#006867;font-weight:650}
.siting-panel .full{margin-top:12px;width:100%}
.focus,.empty-result{padding:9px 12px;border-left:3px solid #6343ac;background:#f8f7fd}
.siting-panel .export{min-height:37px;color:var(--blue);font-size:13px;margin:3px 0}
details{border-top:1px solid var(--line);font-size:13px}
summary{padding:12px 0;cursor:pointer;font-weight:600}
.rank{max-height:225px;overflow:auto;padding-bottom:10px}
.rank button{width:100%;min-height:35px;text-align:left;font-size:13px}
.rank span:first-child{flex:1}
.rank span+span{font-size:12px;color:var(--muted)}
.caveat{border-left:3px solid #b78030;padding-left:10px}
</style>
