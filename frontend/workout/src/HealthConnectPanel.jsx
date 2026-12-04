import { DateField, ChoiceField, confirmAction } from "../../web/src/nutri-controls";
import React,{useEffect,useRef,useState} from 'react';
import {request} from './api.js';
import {formatDate,formatDuration,nextDate} from './workout.js';
const statuses={ELIGIBLE:'Đủ điều kiện',POSSIBLE_DUPLICATE:'Nghi trùng',EXCLUDED:'Đã loại',STALE:'Cần xác minh lại nguồn',SOURCE_DELETED:'Nguồn đã xóa',COPY_DELETED:'Đã xóa bản sao'};
export function HealthConnectPanel({token}){
 const params=new URLSearchParams(location.hash.split('?')[1]||'');
 const [rows,setRows]=useState([]),[connections,setConnections]=useState([]),[cursor,setCursor]=useState(null),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
 const [from,setFrom]=useState(params.get('from')||''),[to,setTo]=useState(params.get('to')||''),[query,setQuery]=useState({from:params.get('from')||'',to:params.get('to')||''});
 const alive=useRef(true),generation=useRef(0);
 async function load(after=null){const g=++generation.current;setBusy(true);setError('');try{
  const search=new URLSearchParams({...query.from?{from:query.from}:{},...query.to?{to:nextDate(query.to)}:{},...after?{after}:{}});
  const [page,c]=await Promise.all([request(token,'/health-connect/imports?'+search),request(token,'/health-connect/connections')]);
  if(!Array.isArray(page.items)||!Array.isArray(c))throw Error('Danh sách bản nhập chưa đúng cấu trúc.');
  if(alive.current&&g===generation.current){setRows(old=>after?[...old,...page.items]:page.items);setCursor(page.nextCursor);setConnections(c);}
 }catch(e){if(alive.current&&g===generation.current)setError(e.message);}finally{if(alive.current&&g===generation.current)setBusy(false);}}
 useEffect(()=>{alive.current=true;load();return()=>{alive.current=false;generation.current++;};},[query]);
 async function mutate(path,options,message){if(busy)return;setBusy(true);setError('');try{await request(token,path,options);if(alive.current){setNotice(message);await load();}}catch(e){if(alive.current)setError(e.message);}finally{if(alive.current)setBusy(false);}}
 return <>
  <h1>Buổi từ Health Connect</h1>
  <p>Mở Android để cấp quyền, xem trước/chọn nhập và kiểm tra thay đổi nguồn. Web xem bản sao đã được phép lưu. Không gửi dữ liệu này sang trợ lý AI.</p>
  <p className="muted">Dừng nhận bản sao khác với thu hồi quyền trên điện thoại. Xóa bản sao không xóa buổi nguồn. Bản nghi trùng/cần xác minh chưa tăng tổng chính.</p>
  <div className="row"><label>Từ ngày<DateField aria-label="Từ ngày" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>Đến ngày<DateField aria-label="Đến ngày" value={to} onChange={e=>setTo(e.target.value)}/></label><button disabled={busy} onClick={()=>{if(Boolean(from)!==Boolean(to)||from&&from>to){setError('Chọn đủ hai ngày và ngày đầu không sau ngày cuối.');return;}setQuery({from,to});}}>Lọc bản nhập</button><button disabled={busy} onClick={()=>load()}>Tải lại bản nhập</button></div>
  {error&&<p role="alert" className="error">{error}</p>}{notice&&<p role="status">{notice}</p>}
  {connections.map(c=><section className="panel" key={c.scopeId}><strong>Kho thiết bị {c.scopeId.slice(0,8)}</strong><p>Quyền lần kiểm tra cuối: {c.permissionStatus} · {formatDate(c.checkedAt)}</p><p>{c.accepting?'Đang cho phép nhận bản sao':'Đã dừng nhận; bật lại từ Android khi bạn muốn'}</p>{!!c.accepting&&<button disabled={busy} onClick={async ()=>{if(await confirmAction('Dừng nhận bản sao từ kho thiết bị này? Bản đã nhập vẫn còn.', { action: 'Dừng nhận' }))mutate('/health-connect/connection',{method:'PUT',payload:{scopeId:c.scopeId,permissionStatus:c.permissionStatus,stopReceiving:true}},'Đã dừng nhận. Quản lý quyền hệ điều hành trên Android.');}}>Dừng nhận từ thiết bị này</button>}</section>)}
  {!busy&&!rows.length&&<p>Chưa có bản nhập trong phạm vi này. Khi có ứng dụng nguồn, mở Android để chọn buổi.</p>}
  {rows.map(r=>{const deleted=['COPY_DELETED','SOURCE_DELETED'].includes(r.status);return <details className="panel" key={r.id} id={'health-'+r.id}>
   <summary>{r.name||'Bản đã xóa'} · {statuses[r.status]||r.status}</summary>
   <p>Qua Health Connect — ứng dụng nguồn: {r.origin}</p>
   {!deleted&&<><p>{formatDate(r.startedAt)} → {formatDate(r.endedAt)}</p><p>Khoảng thời gian nguồn: {formatDuration(r.recordedDurationSeconds)}. Chưa quy đổi thành thời lượng chủ động giống buổi nội bộ.</p><p>{r.reportEligible?'Được tính báo cáo số buổi':'Chưa tính thêm vào báo cáo'} · quyền lần kiểm tra cuối: {r.permissionStatus}</p><p className="muted">Nguồn sửa: {formatDate(r.sourceModifiedAt)} · Bản sao cập nhật: {formatDate(r.updatedAt)}</p></>}
   {deleted?<p>Nội dung bản sao đã được xóa khỏi tổng hợp; chỉ giữ dấu xử lý để lần gửi cũ không tạo lại.</p>:<div className="row">
    {['POSSIBLE_DUPLICATE','EXCLUDED'].includes(r.status)&&<button disabled={busy} onClick={async ()=>{if(await confirmAction('Tính riêng bản này? Chỉ xác nhận nếu đây là buổi khác, tránh cộng trùng.', { action: 'Tính riêng' }))mutate('/health-connect/imports/'+r.id+'/decision',{method:'PUT',revision:r.revision,payload:{decision:'KEEP_SEPARATE'}},'Đã ghi quyết định tính riêng.');}}>Tính riêng bản này</button>}
    <button disabled={busy} onClick={()=>mutate('/health-connect/imports/'+r.id+'/decision',{method:'PUT',revision:r.revision,payload:{decision:'EXCLUDE'}},'Đã loại khỏi báo cáo.')}>Loại khỏi báo cáo</button>
    <button className="danger" disabled={busy} onClick={async ()=>{if(await confirmAction('Xóa bản sao trên NutriMate? Không xóa dữ liệu nguồn.', { action: 'Xóa bản sao', danger: true }))mutate('/health-connect/imports/'+r.id,{method:'DELETE',revision:r.revision},'Đã xóa bản sao.');}}>Xóa bản sao</button>
   </div>}
  </details>;})}
  {cursor&&<button disabled={busy} onClick={()=>load(cursor)}>Tải thêm bản nhập</button>}
 </>;
}

export function CombinedReport({token,week,onInternalDay,onExternalDay}){
 const [data,setData]=useState(null),[error,setError]=useState(''),[source,setSource]=useState('ALL');
 useEffect(()=>{let alive=true;setData(null);setError('');request(token,'/reports/workouts/combined?weekStart='+week).then(d=>{
  if(!d||!Array.isArray(d.days)||d.days.length!==7||d.workoutCount!==d.internalWorkoutCount+d.externalWorkoutCount||d.days.reduce((n,x)=>n+x.internalCount+x.externalCount,0)!==d.workoutCount)throw Error('Báo cáo mọi nguồn chưa đúng cấu trúc.');if(alive)setData(d);
 }).catch(e=>{if(alive)setError(e.message);});return()=>{alive=false;};},[token,week]);
 if(error)return <p className="error" role="alert">{error}</p>;
 if(!data)return <p>Đang tổng hợp các nguồn đủ điều kiện…</p>;
 const count=source==='INTERNAL'?data.internalWorkoutCount:source==='HEALTH_CONNECT'?data.externalWorkoutCount:data.workoutCount;
 return <section className="panel"><h2>{count} buổi · {source==='ALL'?'mọi nguồn đủ điều kiện':source==='INTERNAL'?'nội bộ':'Health Connect'}</h2>
  <label>Nguồn báo cáo<ChoiceField aria-label="Nguồn báo cáo" value={source} onChange={e=>setSource(e.target.value)}><option value="ALL">Mọi nguồn đủ điều kiện</option><option value="INTERNAL">Nội bộ</option><option value="HEALTH_CONNECT">Health Connect</option></ChoiceField></label>
  {source!=='HEALTH_CONNECT'&&<p>Thời lượng nội bộ: {formatDuration(data.internalRecordedSeconds)}</p>}
  {source!=='INTERNAL'&&<p>Khoảng thời gian nguồn: {formatDuration(data.sourceIntervalSeconds)}. Hai định nghĩa thời lượng được trình bày riêng.</p>}
  {data.days.map(d=><div className="result-row" key={d.date}><span>{d.date}</span><span>{source==='ALL'?d.internalCount+d.externalCount:source==='INTERNAL'?d.internalCount:d.externalCount} buổi</span><div>{source!=='HEALTH_CONNECT'&&d.internalCount>0&&<button className="quiet" onClick={()=>onInternalDay(d.date)}>Xem nội bộ</button>}{source!=='INTERNAL'&&d.externalCount>0&&<button className="quiet" onClick={()=>onExternalDay(d.date)}>Xem buổi nguồn</button>}</div></div>)}
  <p className="muted">Không cộng bản nghi trùng, bản chưa xác minh lại, đã loại hoặc đã xóa. Dữ liệu nguồn là bản cập nhật chủ động gần nhất trên Android.</p>
 </section>;
}
