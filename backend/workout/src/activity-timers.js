import {invalid,ApiError} from './errors.js';
import {CONTINUOUS_CODES} from './exercise-profiles.js';
export function normalizeTimer(t,code,path='timer'){
 if(t==null)return null;
 if(!t||typeof t!=='object'||Array.isArray(t)||Object.keys(t).some(k=>!['captureId','exerciseCode','activeDurationMs','startedAt','endedAt'].includes(k))||!CONTINUOUS_CODES.includes(code)||t.exerciseCode!==code||typeof t.captureId!=='string'||!/^[a-f0-9-]{36}$/i.test(t.captureId))throw invalid(path,'Dữ liệu đồng hồ không phù hợp hoạt động.');
 const start=Date.parse(t.startedAt),end=Date.parse(t.endedAt);
 if(!Number.isSafeInteger(t.activeDurationMs)||t.activeDurationMs<1||t.activeDurationMs>86400000||!Number.isFinite(start)||!Number.isFinite(end)||end<=start||t.activeDurationMs>end-start+1000||end>Date.now()+300000)throw invalid(path,'Khoảng đồng hồ không hợp lệ.');
 return {captureId:t.captureId,exerciseCode:code,activeDurationMs:t.activeDurationMs,startedAt:new Date(start).toISOString(),endedAt:new Date(end).toISOString()};
}
export async function readTimer(db,id){const r=await db.prepare('SELECT data_json FROM activity_timers WHERE workout_exercise_id=?').get(id);return r?JSON.parse(r.data_json):null;}
export async function attachTimer(db, userId, entryId, timer) {
  if (!timer) return;
  const data = JSON.stringify(timer);
  const conflict = () => new ApiError(409, "TIMER_IMMUTABLE", "Giữ kết quả đồng hồ gốc; chỉ sửa thời lượng xác nhận.");
  const rows = await db.prepare("SELECT * FROM activity_timers WHERE capture_id=? OR workout_exercise_id=?")
    .all(timer.captureId, entryId);
  if (rows.length) {
    const [row] = rows;
    if (rows.length !== 1 || row.user_id !== userId || row.workout_exercise_id !== entryId || row.data_json !== data) throw conflict();
    return;
  }
  try {
    await db.prepare("INSERT INTO activity_timers VALUES(?,?,?,?)").run(timer.captureId, userId, entryId, data);
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") throw conflict();
    throw error;
  }
}
