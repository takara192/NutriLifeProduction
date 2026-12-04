import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import { openTestStore } from "./mysql-fixture.js";
import {createApp} from '../src/app.js';
let store,server,url;
const origin='org.nutrimate.fixture',now=Date.parse('2026-11-29T12:00:00Z');
async function call(path,{method='GET',user='alice',body,revision,key}={}){const response=await fetch(url+'/api/v1'+path,{method,headers:{Authorization:'Bearer '+user,...(body?{'Content-Type':'application/json'}:{}),...(revision?{'If-Match':'"'+revision+'"'}:{}),...(key?{'Idempotency-Key':key}:{})},body:body?JSON.stringify(body):undefined});return {status:response.status,...await response.json()};}
const record=(offset=0)=>({recordId:randomUUID(),origin,name:'Synthetic source workout',exerciseCode:'walking',startedAt:new Date(Date.parse('2026-11-29T01:00:00Z')+offset*3600000).toISOString(),endedAt:new Date(Date.parse('2026-11-29T01:20:00Z')+offset*3600000).toISOString(),sourceModifiedAt:'2026-11-29T10:00:00Z'});
async function connect(scopeId,user='alice'){assert.equal((await call('/health-connect/connection',{method:'PUT',user,body:{scopeId,permissionStatus:'GRANTED'}})).status,200);}
async function add(scopeId,r,user='alice'){return call('/health-connect/imports',{method:'POST',user,body:{scopeId,sourceUseConfirmed:true,records:[r]}});}
before(async()=>{store=await openTestStore();server=createApp({store,resolveUser:req=>({id:req.get('Authorization').slice(7)}),cursorSecret:'test',now:()=>now,approvedHealthOrigins:{[origin]:{storageAllowed:true,reportsAllowed:true,policyRef:'synthetic-fixture-policy'}}}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));url='http://127.0.0.1:'+server.address().port;});
after(async()=>{await new Promise(r=>server.close(r));await store.close();});
test('imports are scoped, deduplicated, source-version aware and cannot bypass source review',async()=>{
 const scopeId=randomUUID();await connect(scopeId);const r=record();const first=await add(scopeId,r);assert.equal(first.status,200);const id=first.data[0].id;
 assert.equal((await add(scopeId,r)).data[0].id,id);const updated={...r,name:'Changed source name',sourceModifiedAt:'2026-11-29T11:00:00Z'};
 assert.equal((await add(scopeId,updated)).data[0].id,id);assert.equal((await add(scopeId,r)).data[0].name,'Changed source name');
 assert.equal((await call('/health-connect/imports',{user:'bob'})).data.items.length,0);
 assert.equal((await call('/health-connect/imports/'+id,{method:'DELETE',user:'bob',revision:1})).status,404);
 assert.equal((await add(scopeId,{...record(),origin:'unreviewed.source'})).status,422);
 const wrong={...record(),distance:1000};assert.equal((await add(scopeId,wrong)).status,422);
});
test('duplicate review excludes extra count, decision is version checked, and source deletion is explicit',async()=>{
 const scopeId=randomUUID();await connect(scopeId);const r=record(2),first=(await add(scopeId,r)).data[0],duplicate=(await add(scopeId,{...r,recordId:randomUUID()})).data[0];
 assert.equal(duplicate.status,'POSSIBLE_DUPLICATE');assert.equal(duplicate.reportEligible,false);
 assert.equal((await call('/health-connect/imports/'+duplicate.id+'/decision',{method:'PUT',revision:9,body:{decision:'KEEP_SEPARATE'}})).status,409);
 const kept=await call('/health-connect/imports/'+duplicate.id+'/decision',{method:'PUT',revision:duplicate.revision,body:{decision:'KEEP_SEPARATE'}});assert.equal(kept.data.reportEligible,true);
 const before=(await call('/reports/workouts/combined?weekStart=2026-11-23')).data.externalWorkoutCount;
 await call('/health-connect/sync',{method:'POST',body:{scopeId,updates:[],deletedRecordIds:[r.recordId]}});
 const listed=(await call('/health-connect/imports?scopeId='+scopeId)).data.items;const deleted=listed.find(x=>x.id===first.id);assert.equal(deleted.status,'SOURCE_DELETED');assert.equal(deleted.name,'');
 assert.equal((await call('/reports/workouts/combined?weekStart=2026-11-23')).data.externalWorkoutCount,before-1);
});
test('revoking permission stops sync without asserting deletion; deleting copy cannot be undone by delayed import',async()=>{
 const scopeId=randomUUID();await connect(scopeId);const r=record(4);const first=(await add(scopeId,r)).data[0];
 await call('/health-connect/connection',{method:'PUT',body:{scopeId,permissionStatus:'REVOKED'}});assert.equal((await add(scopeId,r)).status,409);
 assert.equal((await call('/health-connect/imports?scopeId='+scopeId)).data.items[0].status,'ELIGIBLE');
 await connect(scopeId);await call('/health-connect/imports/'+first.id,{method:'DELETE',revision:first.revision});
 const replay=(await add(scopeId,r)).data[0];assert.equal(replay.status,'COPY_DELETED');assert.equal(replay.recordedDurationSeconds,0);
 await call('/health-connect/connection',{method:'PUT',body:{scopeId,permissionStatus:'GRANTED',stopReceiving:true}});await connect(scopeId);assert.equal((await add(scopeId,record(5))).status,409);
});
test('missing/expired change history marks unknown rows stale, never treats absence as source deletion',async()=>{
 const scopeId=randomUUID();await connect(scopeId);const r=record(6);const first=(await add(scopeId,r)).data[0];
 await call('/health-connect/connection',{method:'PUT',body:{scopeId,permissionStatus:'GRANTED',unverified:true}});
 const stale=(await call('/health-connect/imports?scopeId='+scopeId)).data.items[0];assert.equal(stale.status,'STALE');assert.equal(stale.reportEligible,false);
 const excluded=await call('/health-connect/imports/'+stale.id+'/decision',{method:'PUT',revision:stale.revision,body:{decision:'EXCLUDE'}});
 const kept=await call('/health-connect/imports/'+stale.id+'/decision',{method:'PUT',revision:excluded.data.revision,body:{decision:'KEEP_SEPARATE'}});assert.equal(kept.data.status,'STALE');assert.equal(kept.data.reportEligible,false);
 await call('/health-connect/sync',{method:'POST',body:{scopeId,updates:[r],deletedRecordIds:[]}});
 const fresh=(await call('/health-connect/imports?scopeId='+scopeId)).data.items[0];assert.equal(fresh.id,first.id);assert.equal(fresh.status,'ELIGIBLE');
});
test('a later internal workout quarantines the imported overlap; deleting internal does not silently restore it',async()=>{
 const scopeId=randomUUID();await connect(scopeId);const r=record(8);const imported=(await add(scopeId,r)).data[0];assert.equal(imported.status,'ELIGIBLE');
 const w=await call('/workouts',{method:'POST',key:randomUUID(),body:{name:'Internal after source',startedAt:r.startedAt,recordedDurationSeconds:1200,items:[{exerciseTypeId:'walking',continuousDurationSeconds:1200,sets:[]}]}});assert.equal(w.status,201);
 const quarantined=(await call('/health-connect/imports?scopeId='+scopeId)).data.items[0];assert.equal(quarantined.status,'POSSIBLE_DUPLICATE');
 await call('/workouts/'+w.data.id,{method:'DELETE',key:randomUUID(),revision:1});assert.equal((await call('/health-connect/imports?scopeId='+scopeId)).data.items[0].status,'POSSIBLE_DUPLICATE');
});
