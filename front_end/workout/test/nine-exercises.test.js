import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recordToDraft,toPayload} from '../src/workout.js';
test('editing continuous duration preserves original timer evidence and entry identity',()=>{
 const timer={captureId:'original',exerciseCode:'walking',activeDurationMs:5000,startedAt:'2020-01-01T00:00:00Z',endedAt:'2020-01-01T00:00:10Z'};
 const record={name:'Timer',startedAt:'2020-01-01T00:00:00Z',endedAt:null,recordedDurationSeconds:600,notes:null,items:[{id:'entry',exerciseTypeId:'walking',continuousDurationSeconds:6,notes:null,sets:[],timer}]};
 const draft=recordToDraft(record);draft.items[0].continuousSeconds='7';const p=toPayload(draft,[{id:'walking',measurementMode:'CONTINUOUS_DURATION'}]);assert.equal(p.items[0].continuousDurationSeconds,7);assert.equal(p.items[0].timer.activeDurationMs,5000);assert.equal(p.items[0].id,'entry');
});
test('unfinished timer cannot silently become a manually completed activity',()=>{
 const draft={name:'',date:'2020-01-01',time:'07:00',minutes:'30',notes:'',items:[{exerciseTypeId:'walking',continuousSeconds:'600',sets:[],timerState:{phase:'RUNNING',elapsedMs:1000}}]};
 assert.throws(()=>toPayload(draft,[{id:'walking',measurementMode:'CONTINUOUS_DURATION'}]),/đồng hồ/);
});
