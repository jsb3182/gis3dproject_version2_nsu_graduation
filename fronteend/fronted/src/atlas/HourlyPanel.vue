<script setup>
import { computed, onMounted, onUnmounted } from 'vue'
import { ChevronRight, MapPinPlus, ChevronDown, Download, RefreshCw, Info, Play, Route, X } from '@lucide/vue'
import AccessPanel from './AccessPanel.vue'
import { useAtlas } from './store.js'
import { km, num } from './locations.js'
import { hourlySummary } from './hourly.js'

const props=defineProps({h:{type:Object,required:true}})
const emit=defineEmits(['pick','fit','preview','simulate','info','siting','city'])
const atlas=useAtlas()
const cfg=atlas.config
const top=computed(()=>Math.max(1,...props.h.series.map(s=>s.total ?? 0)))
const interval=15*60*1000
let timer
let lastCheck=0
function check(force=false) {
  if (!force && (document.hidden || atlas.playing || props.h.running || Date.now()-lastCheck<interval)) return
  if (props.h.status!=='ready' || props.h.reading) return
  lastCheck=Date.now()
  return props.h.refresh()
}
const onVisible=()=>check()
onMounted(()=>{
  check()
  timer=setInterval(onVisible,interval)
  document.addEventListener('visibilitychange',onVisible)
})
onUnmounted(()=>{
  clearInterval(timer)
  document.removeEventListener('visibilitychange',onVisible)
})
const current=computed(()=>props.h.series.find(item=>item.time===props.h.hour))
const checked=computed(()=>props.h.checkedAt ? new Date(props.h.checkedAt).toLocaleString('ko-KR',
  {timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}) : '')
const title=s=>s.time+'시 · '+(s.total==null ? '관측값 없음' : num(s.total)+'명 · '+num(s.n)+(props.h.areaOnly?'개 구역':'개 격자'))
function download() {
  const {scope,frame,day,date,areaOnly}=props.h
  save(hourlySummary(frame,day,date,areaOnly),scope+'_'+date+'_시간별_관측합계.csv')
}
function save(csv,filename) {
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}))
  link.download=filename
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),1000)
}
</script>

<template>
  <div class="research hourly">
    <div class="panel-title">
      <h1>{{h.research ? '천안시 대피소 접근성' : '시간대별 유동인구'}}</h1>
      <button class="quiet" @click="emit('info')"><Info :size="15"/>분석 기준</button>
    </div>
    <div v-if="h.status==='error'" class="empty" role="alert">
      천안시 격자와 도로를 불러오지 못했습니다.
      <button class="secondary" @click="h.load()">다시 불러오기</button>
    </div>
    <p v-else-if="h.status!=='ready'" class="hint" role="status">천안시 격자와 도로를 불러오는 중입니다.</p>
    <template v-else>
      <button class="to-plan" @click="emit('city')"><MapPinPlus :size="18"/>천안시 전체 · 동적 대피 분석<ChevronRight :size="16"/></button>
      <button class="to-plan" @click="emit('siting')"><MapPinPlus :size="18"/>법정리 건물별 대피소 추가 입지<ChevronRight :size="16"/></button>
      <label class="select-field large">
        <select aria-label="천안시 구 선택" v-model="h.gu">
          <option value="">천안시 전체</option>
          <option v-for="g in h.districts" :key="g.zone" :value="g.zone">{{g.name}}</option>
        </select><ChevronDown/>
      </label>
      <label class="select-field sub-scope">
        <select aria-label="법정리 또는 법정동" :value="h.selected" @change="emit('pick',$event.target.value)">
          <option value="">모든 리·동 ({{h.list.length}}개 구역)</option>
          <option v-for="r in h.list" :key="r.code" :value="r.code">{{r.district}} {{r.name}}</option>
        </select><ChevronDown/>
      </label>

      <button v-if="h.counts" class="quiet switch" @click="h.study=!h.study">
        {{h.research ? '시간대별 관측 보기' : '도로 접근성 연구 보기'}}
      </button>
      <template v-if="h.research">
        <AccessPanel :h="h" @pick="emit('pick',$event)" @preview="emit('preview')" @download="save"/>
        <p v-if="!h.counts" class="quality" role="status">
          {{h.reading ? '시간대별 집계 확인 중' : h.error || '시간대별 유동인구 관측값이 없습니다.'}}
          이 분석은 인구를 사용하지 않습니다.
        </p>
      </template>
      <template v-else>
        <section class="time-pane">
          <div class="metric-top"><b>관측 시각</b><span>한국 표준시</span></div>
          <div class="row-fields">
            <label class="select-field">
              <select aria-label="집계 날짜" :value="h.date" @change="h.selectDate($event.target.value)">
                <option v-for="d in h.dates" :key="d">{{d}}</option>
              </select><ChevronDown/>
            </label>
            <label class="select-field">
              <select aria-label="집계 시간" v-model="h.hour" :disabled="h.reading || !!h.error">
                <option v-for="s in h.series" :key="s.time" :value="s.time" :disabled="!s.available">{{s.time}}시</option>
              </select><ChevronDown/>
            </label>
          </div>
          <p v-if="h.reading" role="status">하루 집계를 불러오는 중입니다.</p>
          <p v-else-if="h.error" role="alert">{{h.error}} <button class="quiet" @click="h.selectDate(h.date)">다시 시도</button></p>
          <template v-else>
            <div class="bars" role="group" aria-label="시간대별 관측 인구 합계">
              <button v-for="s in h.series" :key="s.time" :disabled="!s.available" :aria-pressed="s.time===h.hour"
                :title="title(s)" :aria-label="title(s)" @click="h.hour=s.time">
                <i v-if="s.total!=null" :style="{height:Math.max(3,100*s.total/top)+'%'}"></i>
              </button>
            </div>
            <div class="ticks"><span>00시</span><span>06시</span><span>12시</span><span>18시</span><span>23시</span></div>
          </template>
          <small>출처 · {{h.source}}<br>API 확인 {{checked}} · 한국 시각</small>
          <div class="report" v-if="h.counts">
            <button class="quiet" :disabled="!h.areaOnly && !h.observedPoints.length" @click="emit('fit')">관측 범위 보기</button>
            <button class="quiet" @click="download"><Download :size="14"/>리·동별 시간 통계</button>
          </div>
        </section>
        <p v-if="h.fineSource" class="quality" role="status">
          100m 격자 25개가 모두 관측된 경우만 500m 단위로 합산합니다.
          <span v-if="h.incomplete">이번 조회에서 누락으로 제외한 격자·시각 조합은 천안시 전체 {{num(h.incomplete)}}건입니다.</span>
        </p>
        <section v-if="h.counts && h.areaOnly" class="scope-stats" aria-live="polite">
          <div class="metric-top"><b>{{h.scope}} · {{h.hour}}시</b><span>관측 {{current.n}} / {{h.frame.length}}개 구역</span></div>
          <div class="stat-focus"><strong>{{current.total==null ? '미관측' : num(current.total)+'명'}}</strong><span>리·동 합계</span></div>
          <p>구역별 합계만 제공되어 500m 격자 출발 인원이 필요한 대피 배정은 계산하지 않습니다.</p>
        </section>
        <section v-else-if="h.counts" class="scope-stats" aria-live="polite">
          <div class="metric-top"><b>{{h.scope}} · {{h.hour}}시</b>
            <span>관측 {{num(h.result?.cells.length || 0)}} / {{num(h.points.length)}}개</span>
          </div>
          <template v-if="h.result">
            <div class="stat-focus"><strong>{{num(h.result.total)}}명</strong><span>관측 격자 합계</span></div>
            <dl>
              <div><dt>{{cfg.minutes}}분 내 배정</dt><dd>{{num(h.result.assigned)}}명</dd></div>
              <div><dt>미배정</dt><dd>{{num(h.result.unassigned)}}명</dd></div>
              <div><dt>시간 내 경로 없음</dt><dd>{{num(h.result.unreachable)}}명</dd></div>
              <div><dt>정원 부족</dt><dd>{{num(h.result.unassigned-h.result.unreachable)}}명</dd></div>
            </dl>
            <p v-if="h.result.cells.length<h.points.length">일부 격자만 관측됐습니다. 미관측 격자는 계산에서 제외합니다.</p>
          </template>
          <p v-else>선택한 구역과 시간에 관측된 격자가 없습니다.
            <button v-if="h.current || h.gu" class="quiet" @click="h.gu='';emit('pick','')">천안시 전체 보기</button>
          </p>
        </section>

        <section v-if="h.areaOnly" class="links">
          <div class="metric-top"><h2>{{h.scope}} 도로 연결</h2>
            <button v-if="h.current" class="quiet" @click="emit('pick','')"><X :size="14"/>선택 해제</button>
          </div>
          <div class="figures">
            <div>500m 격자<strong>{{num(h.points.length)}}<small>개</small></strong></div>
            <div>대피소 연결 격자<strong>{{num(h.connected)}}<small>개</small></strong></div>
          </div>
          <p v-if="h.subcellCount" class="grid-proof">100m 원본 격자 <strong>{{num(h.subcellCount)}}개</strong>와 대조 완료</p>
          <p v-if="!h.points.length">구역 안에 500m 격자 중심점이 없습니다.</p>
          <p v-else>격자 중심에서 같은 구의 대피시설까지 시속 5km로 20분 안에 도달할 수 있는 경로를 집계합니다.</p>
          <template v-if="h.example">
            <button class="secondary full" v-if="!h.preview" @click="emit('preview')"><Route :size="17"/>3D 도로 미리보기</button>
            <template v-else>
              <b>{{h.example.area}} → {{h.example.site}} · {{km(h.example.meters)}}</b>
              <button class="secondary full" @click="h.preview=false;emit('fit')">선택 범위로 돌아가기</button>
            </template>
            <small>인구 배정 없이 경로 한 건을 표시합니다.</small>
          </template>
        </section>
        <section v-else-if="h.result" class="model">
          <h2>도로 대피 시뮬레이션</h2>
          <div class="row-fields">
            <label class="select-field">
              <select aria-label="이동 한도" v-model.number="cfg.minutes">
                <option v-for="m in [5,10,15,20]" :key="m" :value="m">{{m}}분 이내</option>
              </select><ChevronDown/>
            </label>
            <label class="select-field">
              <select aria-label="보행 속도" v-model.number="cfg.speed">
                <option v-for="v in [2,3,4,5]" :key="v" :value="v">시속 {{v}}km</option>
              </select><ChevronDown/>
            </label>
          </div>
          <div class="segments">
            <button @click="cfg.strategy='capacity'" :aria-pressed="cfg.strategy==='capacity'">최대 배정</button>
            <button @click="cfg.strategy='huff'" :aria-pressed="cfg.strategy==='huff'">Huff 배정</button>
          </div>
          <button v-if="h.result.tracks.length" class="primary full" @click="emit('simulate')"><Play :size="15"/>3D 대피 경로 재생</button>
          <p v-else>{{h.result.total ? '현재 조건으로 배정되는 도로 경로가 없습니다.' : '관측 인원이 0명입니다.'}}</p>
          <p>선택한 범위의 관측 인원이 동시에 출발하는 가정입니다. 3D 격자의 색은 미도착 비율이며 빨강에 가까울수록 높습니다.</p>
        </section>
        <p class="note">국토교통부 표준노드링크를 활용한 연구용 분석입니다. 점선은 도로까지의 추정 연결 구간이며 실제 보행 가능 여부는 확인되지 않았습니다.</p>
      </template>
      <div class="sync">
        <span>Supabase · 15분마다 확인</span>
        <button @click="check(true)" :disabled="h.reading">
          <RefreshCw :size="14" :class="{spinner:h.reading}"/>{{h.reading ? '확인 중' : '다시 확인'}}
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.to-plan{display:flex;width:100%;justify-content:flex-start;gap:9px;padding:11px 12px;background:#eef3ff;color:#214cac;border-radius:9px;font-weight:650;margin:0 0 12px;font-size:14px}
.to-plan svg:last-child{margin-left:auto}
.to-plan:hover{background:#e0ebff}
.hourly{font-variant-numeric:tabular-nums}
.hourly h2{margin:0}
.hourly .metric-top b{color:var(--ink);font-size:14px}
.hourly .row-fields{margin:8px 0}
.hourly p{font-size:13px;line-height:1.7;color:var(--muted);margin-top:6px}
.sync{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:13px 0 6px;color:var(--muted);font-size:12px}
.sync button{font-size:13px;min-height:34px;color:var(--blue)}
.sync button:disabled{color:var(--muted)}
.hourly .grid-proof{font-size:12px}
.grid-proof strong{color:#006c71}
.hourly .switch{margin-top:12px;color:var(--blue)}
.hourly .quality{margin-top:12px;padding:10px 12px;background:#f1f6fa;border-radius:8px}
.links,.model{margin-top:20px;padding-top:19px;border-top:1px solid var(--line)}
.figures{display:flex;margin:12px 0 8px;padding:12px 0;background:#f1f6fa;color:#435772;border-radius:10px;font-size:12px}
.figures div{flex:1;padding:0 16px}
.figures div+div{border-left:1px solid #d1ddea}
.figures strong{display:block;font-size:25px;color:var(--ink)}
.figures div+div strong{color:#006c71}
.figures small{font-size:13px;margin-left:3px;font-weight:500}
.links b,.links>small{display:block;font-size:12px;margin-top:9px}
.links b{color:#006c71}
.links>small{text-align:center}
.hourly .full{margin-top:12px}
.hourly .note{font-size:12px;margin-top:18px}
.time-pane{margin:18px 0 12px}
.report{display:flex;justify-content:space-between;margin-top:7px}
.report button{color:var(--blue);min-height:28px}
.time-pane small{overflow-wrap:anywhere}
.bars{display:grid;grid-template-columns:repeat(24,1fr);align-items:end;height:65px;border-bottom:1px solid #cad6e4;margin-top:12px}
.bars button{height:100%;align-items:flex-end;padding:0 1px}
.bars button:disabled{background:#f4f7fa;border-right:1px solid white}
.bars button i{background:#60b8b5;width:100%;border-radius:2px 2px 0 0}
.bars button[aria-pressed=true]{background:#e6eeff}
.bars button[aria-pressed=true] i{background:var(--blue)}
.ticks{display:flex;justify-content:space-between;color:var(--muted);font-size:11px;margin:4px 0 9px}
</style>
