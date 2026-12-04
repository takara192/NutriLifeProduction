import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import { openTestStore } from "./mysql-fixture.js";
import {normalizeWorkout,normalizeDraft} from '../src/validation.js';
import {MOTION_MODELS,normalizeAnalysis} from '../src/motion-analysis.js';
import {CAMERA_PROFILES} from '../src/exercise-profiles.js';
const analysis=code=>({captureId:randomUUID(),exerciseCode:code,algorithmVersion:'nm-motion-2',measurement:CAMERA_PROFILES[code].mode,profileVersion:CAMERA_PROFILES[code].version,modelId:'pose_lite_v1',modelSha256:MOTION_MODELS.pose_lite_v1.sha256,cameraFacing:'BACK',startedAt:'2026-11-29T00:00:00Z',endedAt:'2026-11-29T00:00:10Z',activeDurationMs:10000,machineReps:0,meetsCriteriaReps:0,needsAdjustmentReps:0,unassessedReps:0,totalFrames:100,observedFrames:90,observationGaps:1,meanInferenceMs:50,repetitions:[],...(code==='plank'?{hold:{qualifiedMs:6000,needsAdjustmentMs:1000,unobservedMs:3000}}:{})});
test('nine types expose six experimental camera profiles and three timers',async ()=>{const s=await openTestStore();try{const c=await s.catalog();assert.equal(c.length,9);assert.equal(c.filter(e=>e.cameraAvailable).length,6);assert.equal(c.filter(e=>e.timerAvailable).length,3);assert.ok(c.filter(e=>e.cameraAvailable).every(e=>e.cameraStatus==='EXPERIMENTAL'));}finally{await s.close();}});
test('hold analysis persists separately from confirmed seconds and can be edited without overwriting machine',async ()=>{
 const s=await openTestStore();try{
 const a=analysis('plank');const payload=normalizeWorkout({startedAt:'2026-11-29T00:00:00Z',recordedDurationSeconds:600,items:[{exerciseTypeId:'plank',sets:[{recordedDurationSeconds:7,analysis:a}]}]},await s.catalog(),Date.now());
 const w=(await s.create('alice',randomUUID(),'hash',payload)).data;assert.equal(w.items[0].sets[0].confirmedReps,null);assert.equal(w.items[0].sets[0].analysis.hold.qualifiedMs,6000);
 const b={startedAt:w.startedAt,recordedDurationSeconds:600,items:[{id:w.items[0].id,exerciseTypeId:'plank',sets:[{id:w.items[0].sets[0].id,recordedDurationSeconds:8,analysis:a}]}]};
 const updated=(await s.update('alice',w.id,1,randomUUID(),'edit',normalizeWorkout(b,await s.catalog(),Date.now(),true))).data;assert.equal(updated.items[0].sets[0].recordedDurationSeconds,8);assert.equal(updated.items[0].sets[0].analysis.hold.qualifiedMs,6000);
 }finally{await s.close();}
});
test('profiles and hold totals are validated and all rep profiles accept version two',()=>{
 for(const code of ['squat','push_up','jumping_jack','lunge','glute_bridge'])assert.equal(normalizeAnalysis(analysis(code),code).measurement,'REPS');
 const a=analysis('plank');a.hold.qualifiedMs=10000;assert.throws(()=>normalizeAnalysis(a,'plank'));
 const b=analysis('lunge');b.profileVersion='squat-1';assert.throws(()=>normalizeAnalysis(b,'lunge'));
});
