import {test} from 'node:test';
import assert from 'node:assert/strict';
import {evaluateMotionTrials} from '../src/motion-evaluation.js';
const trial=(id,expected,machine,code='squat')=>({trialId:id,partition:'evaluation',expectedReps:expected,analysis:{exerciseCode:code,modelId:'pose_lite_v1',algorithmVersion:'nm-motion-1',machineReps:machine}});
test('evaluation uses per-trial absolute errors so overcounts cannot cancel misses',()=>{
 const r=evaluateMotionTrials([trial('a',5,4),trial('b',5,6),trial('c',5,5),trial('d',0,2),trial('e',5,5,'push_up')]);
 assert.equal(r.groups[0].meanAbsoluteError,1);assert.equal(r.groups[0].exactCountTrials,1);assert.equal(r.groups[0].withinOneTrials,3);
 assert.equal(r.groups.length,2);assert.equal(r.feedbackAccuracy,'NOT_MEASURED');
});
test('evaluation rejects empty, duplicate and tuning trials instead of reporting artificial accuracy',()=>{
 assert.throws(()=>evaluateMotionTrials([]));assert.throws(()=>evaluateMotionTrials([trial('a',5,4),trial('a',5,4)]));
 assert.throws(()=>evaluateMotionTrials([{...trial('a',5,5),partition:'tuning'}]));assert.throws(()=>evaluateMotionTrials([trial('a',-1,5)]));
});
test('new repetition profiles can be compared, but plank duration is not interpreted as repetitions',()=>{
 const r=evaluateMotionTrials(['jumping_jack','lunge','glute_bridge'].map((code,index)=>trial(String(index),5,4,code)));assert.equal(r.groups.length,3);assert.ok(r.groups.every(g=>g.meanAbsoluteError===1));assert.throws(()=>evaluateMotionTrials([trial('hold',5,4,'plank')]));
});
