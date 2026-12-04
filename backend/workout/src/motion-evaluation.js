/** Offline measurement from manually counted, held-out trials. No invented ground truth. */
import {CAMERA_PROFILES} from './exercise-profiles.js';
export function evaluateMotionTrials(trials) {
  if (!Array.isArray(trials) || !trials.length) throw new Error('Cần ít nhất một lượt thử có số đếm đối chiếu.');
  const ids=new Set(),groups=new Map();
  for(const t of trials){
    if(typeof t.trialId!=='string'||!t.trialId||ids.has(t.trialId)||t.partition!=='evaluation'||!Number.isSafeInteger(t.expectedReps)||t.expectedReps<0||CAMERA_PROFILES[t.analysis?.exerciseCode]?.mode!=='REPS'||typeof t.analysis.modelId!=='string'||typeof t.analysis.algorithmVersion!=='string'||!Number.isSafeInteger(t.analysis.machineReps)||t.analysis.machineReps<0)throw new Error('Lượt thử thiếu nhãn, trùng ID, sai số đếm hoặc không thuộc bài đếm lần/tập đánh giá độc lập.');
    ids.add(t.trialId);
    const key=[t.analysis.exerciseCode,t.analysis.modelId,t.analysis.algorithmVersion].join('/');
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push({trialId:t.trialId,expected:t.expectedReps,machine:t.analysis.machineReps,absoluteError:Math.abs(t.expectedReps-t.analysis.machineReps)});
  }
  return {kind:'MANUALLY_LABELED_REPETITION_COUNTS',independence:'partition declared by evaluator; not automatically verified',feedbackAccuracy:'NOT_MEASURED',groups:[...groups].map(([configuration,rows])=>({configuration,trials:rows.length,meanAbsoluteError:rows.reduce((n,r)=>n+r.absoluteError,0)/rows.length,exactCountTrials:rows.filter(r=>r.absoluteError===0).length,withinOneTrials:rows.filter(r=>r.absoluteError<=1).length,expectedTotal:rows.reduce((n,r)=>n+r.expected,0),machineTotal:rows.reduce((n,r)=>n+r.machine,0),rows}))};
}
