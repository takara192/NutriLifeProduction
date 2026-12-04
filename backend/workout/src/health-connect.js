import {randomUUID,createHash} from 'node:crypto';
import {ApiError,invalid} from './errors.js';
import {onlyKeys,weekQuery,listQuery} from './validation.js';

export function registerHealthConnect(app,store,now,approvedOrigins={}){
 const db=store.db;
 const scope=v=>{if(typeof v!=='string'||!/^[a-f0-9-]{36}$/i.test(v))throw invalid('scopeId','Cần phạm vi kho trên thiết bị.');return v;};
 const text=(v,p,max=200)=>{if(typeof v!=='string'||!v.trim()||v.length>max)throw invalid(p,'Giá trị nguồn không hợp lệ.');return v;};
 const stamp=(v,p)=>{if(typeof v!=='string'||!Number.isFinite(Date.parse(v)))throw invalid(p,'Thời điểm nguồn không hợp lệ.');return new Date(v).toISOString();};
 const policy=origin=>{const p=Object.hasOwn(approvedOrigins,origin)?approvedOrigins[origin]:null;return p?.storageAllowed===true&&typeof p.policyRef==='string'&&p.policyRef.length?p:null;};
 const connection=async (user,id)=>(await db.prepare('SELECT * FROM hc_connections WHERE user_id=? AND scope_id=?').get(user,id));
 const canSync=async (user,id)=>{const c=await connection(user,id);if(!c||c.permission_status!=='GRANTED'||!c.accepting)throw new ApiError(409,'HC_CONNECTION_PAUSED','Kết nối chưa có quyền hoặc đã dừng nhận bản sao. Mở Android để kiểm tra và chủ động bật lại.');};
 const owned=async (user,id)=>{const row=await db.prepare('SELECT * FROM hc_imports WHERE user_id=? AND id=?').get(user,id);if(!row)throw new ApiError(404,'HC_IMPORT_NOT_FOUND','Không tìm thấy bản nhập của bạn.');return row;};
 const view=async r=>{const linked=await connection(r.user_id,r.scope_id);return {id:r.id,scopeId:r.scope_id,recordId:r.record_id,origin:r.origin,name:r.name,exerciseCode:r.exercise_code,startedAt:r.started_at,endedAt:r.ended_at,recordedDurationSeconds:r.duration_seconds,durationBasis:'SOURCE_INTERVAL',source:'HEALTH_CONNECT',status:r.status,revision:r.revision,sourceModifiedAt:r.source_modified_at,updatedAt:r.updated_at,decision:r.decision,reportEligible:r.status==='ELIGIBLE'&&policy(r.origin)?.reportsAllowed===true,permissionStatus:linked?.permission_status??'UNKNOWN',accepting:linked?.accepting===1};};
 function normalize(raw, codes){
  onlyKeys(raw,['recordId','origin','sourceModifiedAt','name','exerciseCode','startedAt','endedAt'],'record');
  const recordId=text(raw.recordId,'recordId',128),origin=text(raw.origin,'origin');
  if(!policy(origin))throw new ApiError(422,'HC_SOURCE_REVIEW_REQUIRED','Nguồn này chưa có cấu hình cho phép lưu sau rà soát điều kiện sử dụng; chỉ xem trước trên Android.');
  const exerciseCode=text(raw.exerciseCode,'exerciseCode',50);if(!codes.has(exerciseCode))throw invalid('exerciseCode','Loại hoạt động không hỗ trợ.');
  const startedAt=stamp(raw.startedAt,'startedAt'),endedAt=stamp(raw.endedAt,'endedAt'),sourceModifiedAt=stamp(raw.sourceModifiedAt,'sourceModifiedAt');
  const duration=Math.ceil((Date.parse(endedAt)-Date.parse(startedAt))/1000);
  if(duration<1||duration>604800||Date.parse(endedAt)>now()+300000||Date.parse(sourceModifiedAt)>now()+300000)throw invalid('endedAt','Khoảng buổi nguồn không hợp lệ.');
  return {recordId,origin,sourceModifiedAt,name:raw.name?text(raw.name,'name',120):'Buổi '+exerciseCode,exerciseCode,startedAt,endedAt,duration};
 }
 async function duplicate(user,r,id){
  const start=Date.parse(r.startedAt),end=Date.parse(r.endedAt);
  const overlap=(s,e)=>Math.max(0,Math.min(end,e)-Math.max(start,s))>=Math.min(end-start,e-s)*.5;
  const internals=await db.prepare('SELECT DISTINCT w.started_at,w.duration_seconds FROM workouts w JOIN workout_exercises e ON e.workout_id=w.id WHERE w.user_id=? AND w.deleted_at IS NULL AND e.code_snapshot=?').all(user,r.exerciseCode);
  if(internals.some(w=>overlap(Date.parse(w.started_at),Date.parse(w.started_at)+w.duration_seconds*1000)))return true;
  return (await db.prepare("SELECT id,started_at,ended_at FROM hc_imports WHERE user_id=? AND id!=? AND exercise_code=? AND status NOT IN ('COPY_DELETED','SOURCE_DELETED','EXCLUDED')").all(user,id??'',r.exerciseCode)).some(w=>overlap(Date.parse(w.started_at),Date.parse(w.ended_at)));
 }
 async function upsert(user,scopeId,r,existingOnly=false){
  const old=await db.prepare('SELECT * FROM hc_imports WHERE user_id=? AND scope_id=? AND origin=? AND record_id=?').get(user,scopeId,r.origin,r.recordId);
  if(existingOnly&&!old)return null;
  if(old&&(old.status==='COPY_DELETED'||old.status==='SOURCE_DELETED'||r.sourceModifiedAt<old.source_modified_at))return await view(old);
  const id=old?.id??randomUUID(),hash=createHash('sha256').update(JSON.stringify({...r,sourceModifiedAt:undefined})).digest('hex');
  const sameInterval=old&&old.started_at===r.startedAt&&old.ended_at===r.endedAt&&old.exercise_code===r.exerciseCode;
  const decision=old?.decision==='EXCLUDE'?'EXCLUDE':sameInterval?old?.decision:null;
  const status=decision==='EXCLUDE'?'EXCLUDED':decision==='KEEP_SEPARATE'?'ELIGIBLE':(await duplicate(user,r,id))?'POSSIBLE_DUPLICATE':'ELIGIBLE';
  if(old?.source_hash===hash&&old.status===status){await db.prepare('UPDATE hc_imports SET source_modified_at=?,updated_at=? WHERE id=?').run(r.sourceModifiedAt,new Date(now()).toISOString(),id);return await view(await owned(user,id));}
  const at=new Date(now()).toISOString();
  await db.prepare('INSERT INTO hc_imports(id,user_id,scope_id,record_id,origin,source_modified_at,name,exercise_code,started_at,ended_at,duration_seconds,status,revision,source_hash,created_at,updated_at,decision) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) AS incoming ON DUPLICATE KEY UPDATE source_modified_at=incoming.source_modified_at,name=incoming.name,exercise_code=incoming.exercise_code,started_at=incoming.started_at,ended_at=incoming.ended_at,duration_seconds=incoming.duration_seconds,status=incoming.status,revision=hc_imports.revision+1,source_hash=incoming.source_hash,updated_at=incoming.updated_at,decision=incoming.decision').run(id,user,scopeId,r.recordId,r.origin,r.sourceModifiedAt,r.name,r.exerciseCode,r.startedAt,r.endedAt,r.duration,status,1,hash,old?.created_at??at,at,decision??null);
  return await view(await owned(user,id));
 }
 async function scrub(user,id,status){const at=new Date(now()).toISOString();await db.prepare("UPDATE hc_imports SET status=?,name='',exercise_code='',started_at='1970-01-01T00:00:00.000Z',ended_at='1970-01-01T00:00:00.000Z',duration_seconds=0,source_hash='',revision=revision+1,deleted_at=?,updated_at=? WHERE user_id=? AND id=?").run(status,at,at,user,id);}
 app.get('/api/v1/health-connect/sources',(_req,res)=>res.json({data:Object.keys(approvedOrigins).filter(o=>policy(o)).map(origin=>({origin,...policy(origin)}))}));
 app.get('/api/v1/health-connect/connections',async (req,res)=>res.json({data:await db.prepare('SELECT scope_id scopeId,permission_status permissionStatus,checked_at checkedAt,accepting FROM hc_connections WHERE user_id=?').all(req.userId)}));
 app.put('/api/v1/health-connect/connection',async (req,res)=>{
  onlyKeys(req.body,['scopeId','permissionStatus','stopReceiving','resumeReceiving','unverified'],'connection');const id=scope(req.body.scopeId);
  if(!['GRANTED','REVOKED','UNAVAILABLE'].includes(req.body.permissionStatus))throw invalid('permissionStatus','Trạng thái quyền không hợp lệ.');
  const accepting=await db.write(req.userId, async()=>{const old=await connection(req.userId,id);await db.prepare('INSERT INTO hc_connections VALUES(?,?,?,?,?) AS incoming ON DUPLICATE KEY UPDATE permission_status=incoming.permission_status,checked_at=incoming.checked_at,accepting=incoming.accepting').run(req.userId,id,req.body.permissionStatus,new Date(now()).toISOString(),req.body.stopReceiving===true?0:req.body.resumeReceiving===true?1:old?.accepting??1);
   if(req.body.unverified===true)await db.prepare("UPDATE hc_imports SET status='STALE',revision=revision+1 WHERE user_id=? AND scope_id=? AND status IN ('ELIGIBLE','POSSIBLE_DUPLICATE','EXCLUDED')").run(req.userId,id);
  return (await connection(req.userId,id)).accepting===1;});res.json({data:{scopeId:id,permissionStatus:req.body.permissionStatus,accepting}});
 });
 app.get('/api/v1/health-connect/imports',async (req,res)=>{
  onlyKeys(req.query,['scopeId','after','from','to'],'query');const clauses=['user_id=?'],args=[req.userId];
  if(req.query.scopeId){clauses.push('scope_id=?');args.push(scope(req.query.scopeId));}if(req.query.after){clauses.push('id>?');args.push(text(req.query.after,'after',128));}
  const range=listQuery({...req.query.from?{from:req.query.from}:{},...req.query.to?{to:req.query.to}:{}});
  if(range.from){clauses.push('started_at>=? AND started_at<?');args.push(range.from,range.to);}
  const rows=await db.prepare('SELECT * FROM hc_imports WHERE '+clauses.join(' AND ')+' ORDER BY id LIMIT 101').all(...args);res.json({data:{items:await Promise.all(rows.slice(0,100).map(view)),nextCursor:rows.length>100?rows[99].id:null}});
 });
 app.post('/api/v1/health-connect/imports',async (req,res)=>{
  onlyKeys(req.body,['scopeId','sourceUseConfirmed','records'],'import');const id=scope(req.body.scopeId);
  if(req.body.sourceUseConfirmed!==true||!Array.isArray(req.body.records)||req.body.records.length<1||req.body.records.length>400)throw invalid('records','Chọn 1–400 buổi và xác nhận quyền lưu bản sao.');
  const codes=new Set([...(await store.catalog()).map(e=>e.code),'other']);
  const records=req.body.records.map(record=>normalize(record,codes));
  const data=await db.write(req.userId, async()=>{
   await canSync(req.userId,id);
   const result=[];
   for(const record of records)result.push(await upsert(req.userId,id,record));
   return result;
  });
  res.json({data});
 });
 app.post('/api/v1/health-connect/sync',async (req,res)=>{
  onlyKeys(req.body,['scopeId','updates','deletedRecordIds'],'sync');const id=scope(req.body.scopeId);
  if(!Array.isArray(req.body.updates)||req.body.updates.length>400||!Array.isArray(req.body.deletedRecordIds)||req.body.deletedRecordIds.length>400)throw invalid('sync','Lô thay đổi quá lớn.');
  const codes=new Set([...(await store.catalog()).map(e=>e.code),'other']);
  const records=req.body.updates.map(record=>normalize(record,codes)),deleted=req.body.deletedRecordIds.map(v=>text(v,'recordId',128));
  const result=await db.write(req.userId, async()=>{
   await canSync(req.userId,id);
   const updated=[];
   for(const record of records){const row=await upsert(req.userId,id,record,true);if(row)updated.push(row);}
   for(const recordId of deleted)for(const row of (await db.prepare("SELECT id FROM hc_imports WHERE user_id=? AND scope_id=? AND record_id=? AND status NOT IN ('COPY_DELETED','SOURCE_DELETED')").all(req.userId,id,recordId)))await scrub(req.userId,row.id,'SOURCE_DELETED');return {updated,deleted:deleted.length};});res.json({data:result});
 });
 function revision(req,row){const expected=Number(req.get('If-Match')?.match(/^"(\d+)"$/)?.[1]);if(expected!==row.revision)throw new ApiError(409,'REVISION_CONFLICT','Bản nhập đã thay đổi, tải lại trước khi quyết định.');}
 app.put('/api/v1/health-connect/imports/:id/decision',async (req,res)=>{onlyKeys(req.body,['decision'],'decision');const data=await db.write(req.userId,async()=>{const row=await owned(req.userId,req.params.id);revision(req,row);if(!['KEEP_SEPARATE','EXCLUDE'].includes(req.body.decision)||['SOURCE_DELETED','COPY_DELETED'].includes(row.status))throw invalid('decision','Không áp dụng quyết định này cho bản nhập.');await db.prepare('UPDATE hc_imports SET decision=?,status=?,revision=revision+1,updated_at=? WHERE id=?').run(req.body.decision,row.status==='STALE'?'STALE':req.body.decision==='EXCLUDE'?'EXCLUDED':'ELIGIBLE',new Date(now()).toISOString(),row.id);return await view(await owned(req.userId,row.id));});res.json({data});});
 app.delete('/api/v1/health-connect/imports/:id',async (req,res)=>{const data=await db.write(req.userId,async()=>{const row=await owned(req.userId,req.params.id);if(row.status!=='COPY_DELETED'){revision(req,row);await scrub(req.userId,row.id,'COPY_DELETED');}return {id:row.id,deleted:true};});res.json({data});});
 app.get('/api/v1/reports/workouts/combined',async (req,res)=>{
  const week=weekQuery(req.query),internal=await store.weekly(req.userId,week),first=Date.parse(week+'T00:00:00+07:00'),last=first+7*86400000;
  const rows=(await db.prepare("SELECT * FROM hc_imports WHERE user_id=? AND status='ELIGIBLE' AND started_at>=? AND started_at<?").all(req.userId,new Date(first).toISOString(),new Date(last).toISOString())).filter(r=>policy(r.origin)?.reportsAllowed===true);
  const days=internal.days.map(d=>{const external=rows.filter(r=>new Date(Date.parse(r.started_at)+7*3600000).toISOString().slice(0,10)===d.date);return {date:d.date,internalCount:d.workoutCount,externalCount:external.length,sourceIntervalSeconds:external.reduce((n,r)=>n+r.duration_seconds,0)};});
  res.json({data:{weekStart:week,timeZone:'Asia/Ho_Chi_Minh',workoutCount:internal.workoutCount+rows.length,internalWorkoutCount:internal.workoutCount,externalWorkoutCount:rows.length,internalRecordedSeconds:internal.recordedDurationSeconds,sourceIntervalSeconds:rows.reduce((n,r)=>n+r.duration_seconds,0),durationBasis:'SEPARATE_BASES',days}});
 });
}
