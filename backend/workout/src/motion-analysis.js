import {invalid,ApiError} from './errors.js';
import {CAMERA_PROFILES} from './exercise-profiles.js';
export const MOTION_ALGORITHM='nm-motion-1';
export const COACH_ALGORITHM = 'nm-motion-3';
const COACH_EXERCISES = ['squat', 'push_up'];
export const MOTION_MODELS={
  pose_lite_v1:{asset:'pose_landmarker_lite.task',sha256:'59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a'},
  pose_full_v1:{asset:'pose_landmarker_full.task',sha256:'5134a3aad27a58b93da0088d431f366da362b44e3ccfbe3462b3827a839011b1'},
};
const statuses=['MEETS_CRITERIA','NEEDS_ADJUSTMENT','INSUFFICIENT_DATA'];
const legacyFeedback=['SHALLOW_RANGE','BODY_ALIGNMENT','FAST_REPETITION','OBSERVATION_GAP'];
function keys(value,allowed,path){if(!value||typeof value!=='object'||Array.isArray(value))throw invalid(path,'Cần dữ liệu phân tích dạng đối tượng.');for(const key of Object.keys(value))if(!allowed.includes(key))throw invalid(path+'.'+key,'Trường phân tích không được hỗ trợ.');}
function number(value,path,min=0,max=Number.MAX_SAFE_INTEGER,integer=true){if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max||integer&&!Number.isSafeInteger(value))throw invalid(path,'Giá trị phân tích ngoài phạm vi hợp lệ.');return value;}
export function normalizeAnalysis(raw,exerciseCode,path='analysis'){
 if(raw==null)return null;
 keys(raw,['captureId','exerciseCode','algorithmVersion','modelId','modelSha256','cameraFacing','startedAt','endedAt','activeDurationMs','machineReps','meetsCriteriaReps','needsAdjustmentReps','unassessedReps','totalFrames','observedFrames','observationGaps','meanInferenceMs','repetitions','observationIssues','measurement','profileVersion','hold'],path);
 if(typeof raw.captureId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(raw.captureId))throw invalid(path+'.captureId','Cần mã lần ghi camera hợp lệ.');
 const profile=CAMERA_PROFILES[exerciseCode];
 if(!profile||raw.exerciseCode!==exerciseCode)throw invalid(path+'.exerciseCode','Kết quả camera không thuộc bài này.');
 const coaching = raw.algorithmVersion === COACH_ALGORITHM;
 const versionedProfile = raw.algorithmVersion === 'nm-motion-2' || coaching;
 if ((coaching || !versionedProfile) && !COACH_EXERCISES.includes(exerciseCode) ||
     versionedProfile && (raw.measurement !== profile.mode || raw.profileVersion !== profile.version))
  throw invalid(path+'.profileVersion','Cấu hình bài không khớp phiên bản phân tích.');
 if(!versionedProfile&&(raw.measurement!=null||raw.profileVersion!=null||raw.hold!=null))throw invalid(path+'.measurement','Phiên bản cũ không có cấu hình mới.');
 const feedback = coaching ? ['SHALLOW_RANGE', 'OBSERVATION_GAP', 'INCOMPLETE_EXTENSION',
  ...(exerciseCode === 'push_up' ? ['HIP_DROPPED', 'HIP_RAISED'] : [])] : legacyFeedback;
 const model=MOTION_MODELS[raw.modelId];
 if(typeof raw.modelId!=='string'||!model||![MOTION_ALGORITHM,'nm-motion-2',COACH_ALGORITHM].includes(raw.algorithmVersion)||typeof raw.modelSha256!=='string'||!model.sha256||raw.modelSha256!==model.sha256)throw invalid(path+'.modelId','Mô hình/phiên bản phân tích không được hỗ trợ.');
 if(!['FRONT','BACK'].includes(raw.cameraFacing))throw invalid(path+'.cameraFacing','Cần hướng camera.');
 const start=Date.parse(raw.startedAt),end=Date.parse(raw.endedAt);
 if(typeof raw.startedAt!=='string'||typeof raw.endedAt!=='string'||!raw.startedAt.endsWith('Z')||!raw.endedAt.endsWith('Z')||!Number.isFinite(start)||!Number.isFinite(end)||end<=start||end>Date.now()+300000)throw invalid(path+'.startedAt','Khoảng ghi camera không hợp lệ.');
 const activeDurationMs=number(raw.activeDurationMs,path+'.activeDurationMs',1,86400000);
 if(activeDurationMs>end-start+1000)throw invalid(path+'.activeDurationMs','Thời lượng thực hiện không khớp khoảng ghi.');
 const machineReps=number(raw.machineReps,path+'.machineReps',0,500),meetsCriteriaReps=number(raw.meetsCriteriaReps,path+'.meetsCriteriaReps',0,500),needsAdjustmentReps=number(raw.needsAdjustmentReps,path+'.needsAdjustmentReps',0,500),unassessedReps=number(raw.unassessedReps,path+'.unassessedReps',0,500);
 if(meetsCriteriaReps+needsAdjustmentReps+unassessedReps!==machineReps)throw invalid(path+'.machineReps','Tổng phân loại phải khớp số lần máy đếm.');
 const totalFrames=number(raw.totalFrames,path+'.totalFrames',1,10000000),observedFrames=number(raw.observedFrames,path+'.observedFrames',1,totalFrames),observationGaps=number(raw.observationGaps,path+'.observationGaps',0,totalFrames);
 const meanInferenceMs=number(raw.meanInferenceMs,path+'.meanInferenceMs',0,60000,false);
 if(!Array.isArray(raw.repetitions)||raw.repetitions.length!==machineReps)throw invalid(path+'.repetitions','Thiếu kết quả từng lần máy đếm.');
 let previousEnd=-1;
 const repetitions=raw.repetitions.map((r,index)=>{
  const p=`${path}.repetitions[${index}]`;keys(r,['index','status','startedOffsetMs','endedOffsetMs','minJointAngle','feedbackCodes'],p);
  if(r.index!==index+1||!statuses.includes(r.status))throw invalid(p,'Thứ tự hoặc phân loại không hợp lệ.');
  const startedOffsetMs=number(r.startedOffsetMs,p+'.startedOffsetMs',0,activeDurationMs),endedOffsetMs=number(r.endedOffsetMs,p+'.endedOffsetMs',startedOffsetMs+1,activeDurationMs);
  if(startedOffsetMs<previousEnd)throw invalid(p,'Các lần lặp không được chồng thời gian.');previousEnd=endedOffsetMs;
  const minJointAngle=number(r.minJointAngle,p+'.minJointAngle',0,180,false);
  if(!Array.isArray(r.feedbackCodes)||r.feedbackCodes.some(c=>!feedback.includes(c))||new Set(r.feedbackCodes).size!==r.feedbackCodes.length||r.status==='MEETS_CRITERIA'&&r.feedbackCodes.length>0||r.status==='NEEDS_ADJUSTMENT'&&r.feedbackCodes.length===0)throw invalid(p+'.feedbackCodes','Mã phản hồi không khớp phân loại.');
  if (coaching && (r.status === 'INSUFFICIENT_DATA' ? r.feedbackCodes.length !== 1 || r.feedbackCodes[0] !== 'OBSERVATION_GAP' :
   r.feedbackCodes.includes('OBSERVATION_GAP') || endedOffsetMs - startedOffsetMs < 300 || endedOffsetMs - startedOffsetMs > 15000))
   throw invalid(p+'.feedbackCodes','Kết quả quan sát hoặc thời lượng lần tập không hợp lệ.');
  return {index:r.index,status:r.status,startedOffsetMs,endedOffsetMs,minJointAngle,feedbackCodes:r.feedbackCodes.slice().sort()};
 });
 if(repetitions.filter(r=>r.status==='MEETS_CRITERIA').length!==meetsCriteriaReps||repetitions.filter(r=>r.status==='NEEDS_ADJUSTMENT').length!==needsAdjustmentReps||repetitions.filter(r=>r.status==='INSUFFICIENT_DATA').length!==unassessedReps)throw invalid(path+'.repetitions','Phân loại từng lần không khớp tổng.');
 let observationIssues;
 if(raw.observationIssues!=null){
  keys(raw.observationIssues,['NO_PERSON','MULTIPLE_PEOPLE','MISSING_JOINTS','LOW_CONFIDENCE','OUT_OF_FRAME','NEED_SIDE_VIEW','FRAME_GAP'],path+'.observationIssues');
  observationIssues=Object.fromEntries(Object.entries(raw.observationIssues).sort(([a],[b])=>a.localeCompare(b)).map(([key,value])=>[key,number(value,path+'.observationIssues.'+key,1,totalFrames)]));
  if(Object.values(observationIssues).reduce((n,v)=>n+v,0)>totalFrames)throw invalid(path+'.observationIssues','Tổng khung có vấn đề vượt số khung đã xử lý.');
 }
 let hold;
 if(profile.mode==='HOLD'){
  keys(raw.hold,['qualifiedMs','needsAdjustmentMs','unobservedMs'],path+'.hold');
  hold=Object.fromEntries(['qualifiedMs','needsAdjustmentMs','unobservedMs'].map(k=>[k,number(raw.hold[k],path+'.hold.'+k,0,activeDurationMs)]));
  if(machineReps!==0||Object.values(hold).reduce((n,v)=>n+v,0)!==activeDurationMs)throw invalid(path+'.hold','Thời gian giữ phải khớp thời gian chủ động; plank không có số lần.');
 }else if(raw.hold!=null)throw invalid(path+'.hold','Bài đếm lần không có kết quả giữ tư thế.');
 return {captureId:raw.captureId,exerciseCode,algorithmVersion:raw.algorithmVersion,modelId:raw.modelId,modelSha256:raw.modelSha256,cameraFacing:raw.cameraFacing,startedAt:new Date(start).toISOString(),endedAt:new Date(end).toISOString(),activeDurationMs,machineReps,meetsCriteriaReps,needsAdjustmentReps,unassessedReps,totalFrames,observedFrames,observationGaps,meanInferenceMs,repetitions,...(observationIssues?{observationIssues}:{}),...(versionedProfile?{measurement:raw.measurement,profileVersion:profile.version}:{}),...(hold?{hold}:{})};
}
export async function readAnalysis(db,setId){const row=await db.prepare('SELECT data_json FROM workout_set_analyses WHERE workout_set_id=?').get(setId);return row?JSON.parse(row.data_json):null;}
export async function attachAnalysis(db, userId, setId, analysis) {
  if (!analysis) return;
  const data = JSON.stringify(analysis);
  const conflict = () => new ApiError(409, "ANALYSIS_IMMUTABLE",
    "Kết quả máy đã lưu được giữ nguyên; chỉ chỉnh số lần xác nhận hoặc tạo hiệp mới.");
  const previous = await db.prepare("SELECT * FROM workout_set_analyses WHERE capture_id=? OR workout_set_id=?")
    .all(analysis.captureId, setId);
  if (previous.length) {
    const [row] = previous;
    if (previous.length !== 1 || row.user_id !== userId || row.workout_set_id !== setId || row.data_json !== data) throw conflict();
    return;
  }
  try {
    await db.prepare("INSERT INTO workout_set_analyses(capture_id,user_id,workout_set_id,data_json) VALUES(?,?,?,?)")
      .run(analysis.captureId, userId, setId, data);
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") throw conflict();
    throw error;
  }
}
