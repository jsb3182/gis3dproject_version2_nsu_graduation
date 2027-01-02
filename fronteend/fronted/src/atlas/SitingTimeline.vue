<script setup>
import { Pause, Play, X } from '@lucide/vue'
import { num } from './locations.js'
import {hazardNames} from './cityResearch.js'

defineProps({p:{type:Object,required:true}})
defineEmits(['close'])
const clock=seconds=>Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')
</script>

<template>
  <div class="timeline floating siting-clock">
    <div v-if="p.weighted && p.population.timed" class="cohorts" role="group" aria-label="재생 연령">
      <button :aria-pressed="!p.seniorsOnly" @click="p.seniorsOnly=false">모든 연령</button>
      <button :aria-pressed="p.seniorsOnly" @click="p.seniorsOnly=true">65세 이상만</button>
    </div>
    <button class="play" @click="p.toggle()" :aria-label="p.running ? '비교 일시 정지' : '비교 재생'">
      <component :is="p.running ? Pause : Play" :size="16" fill="currentColor"/>
    </button>
    <div class="progress-box">
      <div>
        <b v-if="p.disaster">{{p.detoursOnly?'우회':p.current?.name||'전체'}} · {{clock(p.seconds)}}</b>
        <b v-else-if="p.hazard">{{p.detoursOnly?'우회 · ':p.current?p.current.name+' · ':''}}{{hazardNames[p.hazard.kind]}} {{Math.round(p.hazard.radius)}}m · {{clock(p.seconds)}}</b>
        <b v-else>{{p.buildingId || (p.focus ? '후보 '+p.focus.letter : p.end && p.current ? p.current.name : '전체')}} · {{clock(p.seconds)}}</b>
        <span aria-live="off">{{p.seniorsOnly?'65세 이상':p.weighted?'예상 도착':'도착'}} {{num(p.playback.previous)}} → <strong>{{num(p.playback.current)}}</strong>{{p.weighted?'명':'개'}}</span>
      </div>
      <input v-model.number="p.seconds" type="range" min="0" :max="p.end || 600" :step="p.end ? 1 : 5" @input="p.running=false" aria-label="설치 전후 경과 초">
    </div>
    <div class="switches" role="group" aria-label="같은 시점 비교">
      <button :aria-pressed="!p.after" @click="p.after=false">설치 전</button>
      <button :aria-pressed="p.after" @click="p.after=true">설치 후</button>
    </div>
    <button class="icon-btn" aria-label="비교 닫기" @click="$emit('close')"><X :size="16"/></button>
  </div>
</template>

<style scoped>
.siting-clock{gap:11px;width:min(548px,calc(100% - 24px))}
.siting-clock .progress-box>div{flex-wrap:wrap;row-gap:0}
.switches{display:flex;gap:3px;background:#edf1f7;padding:3px;border-radius:9px}
.switches button{border-radius:6px;padding:7px;font-size:12px;font-weight:650;white-space:nowrap}
.switches button[aria-pressed=true]{background:#193f80;color:#fff}
.timed-plan .siting-clock{width:min(754px,calc(100% - 24px))}
.cohorts{white-space:nowrap;display:flex;padding:3px;gap:3px;border:1px solid var(--line);border-radius:9px}
.cohorts button{min-height:32px;border-radius:7px;font-size:12px;font-weight:650;padding:0 9px;color:var(--muted)}
.cohorts button[aria-pressed=true]{background:#e8f0ff;color:#1648bd}
.cohorts button:last-child[aria-pressed=true]{background:#fff0e3;color:#9d3b09}
@container map-area (max-width:635px){
  .timed-plan .timeline.siting-clock{padding-top:47px;gap:5px}
  .comparing.timed-plan .timeline.siting-clock{width:100%}
  .cohorts{position:absolute;top:5px;left:50%;transform:translateX(-50%);padding:1px}
  .cohorts button{padding:0 16px}
}
@media(max-width:520px){
  .siting-clock{gap:5px}
  .siting-clock .progress-box>div{font-size:10.5px;gap:2px}
  .switches button{padding:7px 4px;font-size:11px}
  .siting-clock .icon-btn{min-width:22px;width:22px}
}
</style>
