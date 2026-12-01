import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {openStore} from '../src/store.js';
import {normalizeWorkout} from '../src/validation.js';
const evidence=()=>({captureId:randomUUID(),exerciseCode:'walking',activeDurationMs:5000,startedAt:'2026-11-29T00:00:00Z',endedAt:'2026-11-29T00:00:10Z'});
const body=t=>({startedAt:'2026-11-29T00:00:00Z',recordedDurationSeconds:600,items:[{exerciseTypeId:'walking',continuousDurationSeconds:6,timer:t,sets:[]}]});
test('timer source is immutable while confirmed duration remains editable',()=>{const s=openStore(':memory:');try{const t=evidence();const w=s.create('alice',randomUUID(),'create',normalizeWorkout(body(t),s.catalog(),Date.now())).data;assert.equal(w.source,'INTERNAL');assert.equal(w.items[0].timer.activeDurationMs,5000);const b=body(t);b.items[0].id=w.items[0].id;b.items[0].continuousDurationSeconds=7;const changed=s.update('alice',w.id,1,randomUUID(),'update',normalizeWorkout(b,s.catalog(),Date.now(),true)).data;assert.equal(changed.items[0].continuousDurationSeconds,7);assert.equal(changed.items[0].timer.activeDurationMs,5000);b.items[0].timer.activeDurationMs=6000;assert.throws(()=>s.update('alice',w.id,2,randomUUID(),'bad',normalizeWorkout(b,s.catalog(),Date.now(),true)));assert.equal(s.detail('alice',w.id).revision,2);}finally{s.close();}});
test('invalid timer cannot attach to a strength exercise or exceed its own wall interval',()=>{const s=openStore(':memory:');try{const b=body(evidence());b.items[0].timer.exerciseCode='squat';assert.throws(()=>normalizeWorkout(b,s.catalog(),Date.now()));b.items[0].timer=evidence();b.items[0].timer.activeDurationMs=20000;assert.throws(()=>normalizeWorkout(b,s.catalog(),Date.now()));}finally{s.close();}});
