import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recordToDraft,toPayload} from '../src/workout.js';
test('editing camera confirmation preserves analysis identity and machine result',()=>{
 const analysis={captureId:'original',machineReps:10,algorithmVersion:'nm-motion-1'};
 const record={name:'Camera',startedAt:'2020-01-01T00:00:00Z',recordedDurationSeconds:600,notes:null,endedAt:null,
 items:[{id:'entry',exerciseTypeId:'squat',continuousDurationSeconds:null,sets:[{id:'set',confirmedReps:9,recordedDurationSeconds:30,endedEarly:false,analysis}]}]};
 const draft=recordToDraft(record);draft.items[0].sets[0].reps='11';
 const payload=toPayload(draft,[{id:'squat',measurementMode:'REPS'}]);
 assert.equal(payload.items[0].sets[0].confirmedReps,11);
 assert.equal(payload.items[0].sets[0].analysis.machineReps,10);
 assert.equal(payload.items[0].sets[0].analysis.captureId,'original');
});
