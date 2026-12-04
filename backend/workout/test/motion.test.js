import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import { openTestStore } from "./mysql-fixture.js";
import {createApp} from '../src/app.js';
import {MOTION_MODELS} from '../src/motion-analysis.js';
let store,server,url,now=Date.parse('2026-11-29T08:00:00Z');
export const analysis=(code='squat')=>({captureId:randomUUID(),exerciseCode:code,algorithmVersion:'nm-motion-1',modelId:'pose_lite_v1',modelSha256:MOTION_MODELS.pose_lite_v1.sha256,cameraFacing:'BACK',startedAt:'2026-11-29T00:00:00.000Z',endedAt:'2026-11-29T00:00:10.000Z',activeDurationMs:10000,machineReps:1,meetsCriteriaReps:1,needsAdjustmentReps:0,unassessedReps:0,totalFrames:60,observedFrames:55,observationGaps:1,meanInferenceMs:25.5,repetitions:[{index:1,status:'MEETS_CRITERIA',startedOffsetMs:1000,endedOffsetMs:4000,minJointAngle:85,feedbackCodes:[]}]});
const body=()=>({name:'Synthetic camera contract test',startedAt:'2026-11-29T00:00:00Z',recordedDurationSeconds:600,items:[{exerciseTypeId:'squat',sets:[{confirmedReps:2,recordedDurationSeconds:10,analysis:analysis()},{confirmedReps:5}]},{exerciseTypeId:'push_up',sets:[{confirmedReps:1,recordedDurationSeconds:10,analysis:analysis('push_up')}]}]});
async function call(path,{user='alice',method='GET',body,key,revision,lease}={}){const r=await fetch(url+'/api/v1'+path,{method,headers:{Authorization:'Bearer '+user,...(body?{'Content-Type':'application/json'}:{}),...(key?{'Idempotency-Key':key}:{}),...(revision!==undefined?{'If-Match':'"'+revision+'"'}:{}),...(lease?{'X-Motion-Lease':lease}:{})},body:body?JSON.stringify(body):undefined});return {status:r.status,...await r.json()};}
const edit=w=>({name:w.name,startedAt:w.startedAt,recordedDurationSeconds:w.recordedDurationSeconds,items:w.items.map(i=>({id:i.id,exerciseTypeId:i.exerciseTypeId,sets:i.sets.map(s=>({id:s.id,confirmedReps:s.confirmedReps,recordedDurationSeconds:s.recordedDurationSeconds,endedEarly:s.endedEarly,...(s.analysis?{analysis:s.analysis}:{})}))}))});
const create=async b=>{const r=await call('/workouts',{method:'POST',body:b??body(),key:randomUUID()});assert.equal(r.status,201,JSON.stringify(r));return r.data;};
before(async()=>{store=await openTestStore();server=createApp({store,resolveUser:req=>({id:req.get('Authorization').slice(7)}),cursorSecret:'motion-tests',now:()=>now}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));url='http://127.0.0.1:'+server.address().port;});
after(async()=>{await new Promise(r=>server.close(r));await store.close();});
test('multiple exercises preserve original machine reps separately from user confirmation and report one session',async()=>{
 const w=await create();assert.equal(w.source,'INTERNAL');assert.equal(w.items[0].sets[0].analysis.machineReps,1);assert.equal(w.items[0].sets[0].confirmedReps,2);assert.equal(w.items[0].sets[1].recordingMethod,'MANUAL');assert.equal(w.items[1].sets[0].recordingMethod,'CAMERA');
 assert.equal((await call('/workouts/'+w.id,{user:'bob'})).status,404);
 const p=edit(w);p.items.reverse();p.items[1].sets.reverse();p.items[1].sets[1].confirmedReps=3;
 const r=await call('/workouts/'+w.id,{method:'PUT',revision:1,key:randomUUID(),body:p});assert.equal(r.status,200,JSON.stringify(r));
 assert.equal(r.data.items[1].sets[1].analysis.machineReps,1);assert.equal(r.data.items[1].sets[1].confirmedReps,3);assert.equal(r.data.items[1].sets[1].id,w.items[0].sets[0].id);
 assert.equal((await call('/reports/workouts/weekly?weekStart=2026-11-23')).data.workoutCount,1);
});
test('machine analysis is immutable, capture cannot be reused, and failed updates are atomic',async()=>{
 const w=await create();const p=edit(w);p.items[0].sets[0].analysis.meanInferenceMs=30;
 const r=await call('/workouts/'+w.id,{method:'PUT',revision:1,key:randomUUID(),body:p});assert.equal(r.status,409);
 const read=(await call('/workouts/'+w.id)).data;assert.equal(read.revision,1);assert.equal(read.items[0].sets[0].analysis.meanInferenceMs,25.5);
 const other=body();other.items[0].sets[0].analysis=read.items[0].sets[0].analysis;
 assert.equal((await call('/workouts',{method:'POST',key:randomUUID(),body:other})).status,409);
 const noAnalysis=edit(read);delete noAnalysis.items[0].sets[0].analysis;
 const kept=await call('/workouts/'+w.id,{method:'PUT',revision:1,key:randomUUID(),body:noAnalysis});assert.equal(kept.status,200);assert.equal(kept.data.items[0].sets[0].analysis.machineReps,1);
 await call('/workouts/'+w.id,{method:'DELETE',revision:2,key:randomUUID()});assert.equal(await store.db.prepare('SELECT 1 FROM workout_set_analyses WHERE capture_id=?').get(read.items[0].sets[0].analysis.captureId),undefined);
});
test('rejects wrong exercise, model hash, inconsistent counts, time and extra uploaded media',async()=>{
 for(const mutate of [a=>a.exerciseCode='push_up',a=>a.modelSha256='wrong',a=>a.machineReps=2,a=>a.activeDurationMs=20000,a=>a.video='base64',a=>a.repetitions[0].endedOffsetMs=15000]){
 const b=body();mutate(b.items[0].sets[0].analysis);const r=await call('/workouts',{method:'POST',key:randomUUID(),body:b});assert.equal(r.status,422,JSON.stringify(r));
 }
 const b=body();b.items[0].sets[0].recordedDurationSeconds=11;assert.equal((await call('/workouts',{method:'POST',key:randomUUID(),body:b})).status,422);
});
test('camera lease is exclusive, owner scoped, renewed by token and expires',async()=>{
 const captureId=randomUUID(),controllerId=randomUUID();const first=await call('/motion-leases',{method:'POST',body:{captureId,controllerId}});assert.equal(first.status,200);
 const token=first.data.leaseToken;assert.equal((await call('/motion-leases/current')).data.leaseToken,undefined);
 assert.equal((await call('/motion-leases',{method:'POST',body:{captureId:randomUUID(),controllerId:randomUUID()}})).status,409);
 assert.equal((await call('/motion-leases/'+captureId,{method:'PUT',lease:token,user:'bob'})).status,409);
 assert.equal((await call('/motion-leases/'+captureId,{method:'PUT',lease:'wrong'})).status,409);
 assert.equal((await call('/motion-leases/'+captureId,{method:'PUT',lease:token})).status,200);
 now+=120001;assert.equal((await call('/motion-leases/current')).data,null);
 assert.equal((await call('/motion-leases/'+captureId,{method:'PUT',lease:token})).status,409);
 const next=await call('/motion-leases',{method:'POST',body:{captureId:randomUUID(),controllerId}});assert.equal(next.status,200);
 await call('/motion-leases/'+next.data.captureId,{method:'DELETE',lease:next.data.leaseToken});
});
test('active camera draft can be read but not edited, completed or deleted until release',async()=>{
 const id=randomUUID(),captureId=randomUUID();const form={name:'Camera draft',date:'2026-11-29',time:'07:00',minutes:'10',notes:'',items:[]};
 assert.equal((await call('/workout-drafts/'+id,{method:'PUT',revision:0,key:randomUUID(),body:{form}})).status,200);
 const lease=await call('/motion-leases',{method:'POST',body:{captureId,controllerId:randomUUID(),draftId:id,draftRevision:1}});assert.equal(lease.status,200);
 assert.equal((await call('/workout-drafts/'+id)).status,200);
 for(const [method,path] of [['PUT',''],['DELETE',''],['POST','/complete']])assert.equal((await call('/workout-drafts/'+id+path,{method,revision:1,key:randomUUID(),...(method==='PUT'?{body:{form}}:method==='POST'?{body:body()}: {})})).status,409);
 await call('/motion-leases/'+captureId,{method:'DELETE',lease:lease.data.leaseToken});
 assert.equal((await call('/workout-drafts/'+id,{method:'PUT',revision:1,key:randomUUID(),body:{form}})).status,200);
});
test('optional observation diagnostics survive round trip and cannot contain arbitrary fields',async()=>{
 const b=body();b.items[0].sets[0].analysis.observationIssues={NEED_SIDE_VIEW:3,LOW_CONFIDENCE:2};
 const w=await create(b);assert.deepEqual(w.items[0].sets[0].analysis.observationIssues,{LOW_CONFIDENCE:2,NEED_SIDE_VIEW:3});
 const p=edit(w);const saved=await call('/workouts/'+w.id,{method:'PUT',revision:1,key:randomUUID(),body:p});assert.equal(saved.status,200);
 for(const issues of [{photo:1},{LOW_CONFIDENCE:100},{LOW_CONFIDENCE:-1},{LOW_CONFIDENCE:40,NEED_SIDE_VIEW:40}]){const bad=body();bad.items[0].sets[0].analysis.observationIssues=issues;assert.equal((await call('/workouts',{method:'POST',key:randomUUID(),body:bad})).status,422);}
});
