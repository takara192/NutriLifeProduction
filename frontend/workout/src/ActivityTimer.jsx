import { confirmAction } from "../../web/src/nutri-controls";
import React, {useState,useRef,useEffect} from 'react';
import {request} from './api.js';
export function ActivityTimer({item,code,token,meta,disabled,onChange}){
  const [state,setState]=useState(()=>({...item.timerState,elapsedMs:item.timerState?.elapsedMs??0,phase:item.timerState?.phase==='RUNNING'?'PAUSED':item.timerState?.phase??'READY'}));
  const [error,setError]=useState(''),[busy,setBusy]=useState(false),[confirmed,setConfirmed]=useState('');
  const current=useRef(state),runAt=useRef(null),lease=useRef(null),heartbeat=useRef(null),mounted=useRef(true),change=useRef(onChange);
  change.current=onChange;current.current=state;
  const elapsed=()=>current.current.elapsedMs+(runAt.current===null?0:Math.max(0,performance.now()-runAt.current));
  function publish(next){current.current=next;setState(next);change.current({timerState:next});}
  async function release(){clearInterval(heartbeat.current);const old=lease.current;lease.current=null;if(old)try{await request(token,'/motion-leases/'+old.captureId,{method:'DELETE',lease:old.leaseToken});}catch{/* TTL preserves safe recovery if release is interrupted. */}}
  function pause(){if(current.current.phase==='RUNNING'){const ms=Math.round(elapsed());runAt.current=null;publish({...current.current,elapsedMs:ms,phase:'PAUSED'});}release();}
  useEffect(()=>{
    mounted.current=true;
    const tick=setInterval(()=>{if(current.current.phase==='RUNNING'){const ms=Math.round(elapsed());runAt.current=performance.now();publish({...current.current,elapsedMs:ms});}},500);
    const hidden=()=>{if(document.hidden)pause();};document.addEventListener('visibilitychange',hidden);
    return()=>{mounted.current=false;clearInterval(tick);document.removeEventListener('visibilitychange',hidden);release();};
  },[]);
  async function start(){if(busy||disabled)return;setBusy(true);setError('');const id=current.current.captureId??crypto.randomUUID(),controllerId=current.current.controllerId??crypto.randomUUID();
    try{
      const result=await request(token,'/motion-leases',{payload:{captureId:id,controllerId,...(meta.draftId?{draftId:meta.draftId,draftRevision:meta.draftRevision}:{})}});
      lease.current=result;if(!mounted.current||document.hidden){await release();return;}
      runAt.current=performance.now();publish({...current.current,captureId:id,controllerId,startedAt:current.current.startedAt??new Date().toISOString(),phase:'RUNNING'});
      clearInterval(heartbeat.current);heartbeat.current=setInterval(async()=>{const old=lease.current;if(!old)return;try{lease.current=await request(token,'/motion-leases/'+old.captureId,{method:'PUT',lease:old.leaseToken});}catch{if(mounted.current){pause();setError('Đã tạm dừng vì không giữ được quyền điều khiển.');}}},20000);
    }catch(e){if(mounted.current)setError(e.message);}finally{if(mounted.current)setBusy(false);}
  }
  function finish(){const ms=Math.round(elapsed());if(ms<1)return;runAt.current=null;publish({...current.current,elapsedMs:ms,endedAt:new Date(Math.max(Date.now(),Date.parse(current.current.startedAt)+ms)).toISOString(),phase:'REVIEW'});setConfirmed(String(Math.ceil(ms/1000)));release();}
  function confirmTimer(){const seconds=Number(confirmed||Math.ceil(state.elapsedMs/1000));if(!Number.isSafeInteger(seconds)||seconds<1){setError('Nhập số giây xác nhận là số nguyên dương.');return;}
    onChange({continuousSeconds:String(seconds),timer:{captureId:state.captureId,exerciseCode:code,activeDurationMs:state.elapsedMs,startedAt:state.startedAt,endedAt:state.endedAt},timerState:undefined});
  }
  if(item.timer)return <p className="muted">Đồng hồ gốc: {Math.ceil(item.timer.activeDurationMs/1000)} giây; giá trị xác nhận có thể chỉnh ở trên.</p>;
  return <div className="panel">
    <p><strong>Đồng hồ: {Math.floor(state.elapsedMs/1000)} giây</strong> · {state.phase==='RUNNING'?'Đang chạy':state.phase==='REVIEW'?'Chờ xác nhận':'Chưa chạy / đã tạm dừng'}</p>
    <p className="muted">Ghi thời gian bạn chủ động bắt đầu; không tự nhận biết hoạt động, chưa đo GPS/quãng đường. Chuyển tab sẽ tạm dừng.</p>
    {state.phase==='REVIEW'?<><label>Số giây xác nhận<input aria-label="Số giây xác nhận đồng hồ" type="number" min="1" value={confirmed||String(Math.ceil(state.elapsedMs/1000))} onChange={e=>setConfirmed(e.target.value)}/></label><button disabled={disabled} onClick={confirmTimer}>Dùng thời gian này</button></>:<>
      <button disabled={disabled||busy||state.phase==='RUNNING'} onClick={start}>Bắt đầu / Tiếp tục đồng hồ</button>
      <button disabled={disabled||state.phase!=='RUNNING'} onClick={pause}>Tạm dừng đồng hồ</button>
      <button disabled={disabled||state.elapsedMs<1} onClick={finish}>Kết thúc đồng hồ</button>
    </>}
    {error&&<p role="alert">{error}</p>}
    <button className="quiet" disabled={disabled||busy} onClick={async ()=>{if(await confirmAction('Bỏ phần đồng hồ chưa xác nhận?', { action: 'Bỏ phần ghi', danger: true })){runAt.current=null;release();const empty={elapsedMs:0,phase:'READY'};current.current=empty;setState(empty);onChange({timerState:undefined});}}}>Bỏ phần đồng hồ đang dở</button>
  </div>;
}
