const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const fs=require('node:fs');
const modelHash='59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a';
async function api(path,{method='GET',body,key,revision}={}){const r=await fetch('http://127.0.0.1:3000/api/v1'+path,{method,headers:{Authorization:'Bearer dev-alice-token',...(body?{'Content-Type':'application/json'}:{}),...(key?{'Idempotency-Key':key}:{}),...(revision?{'If-Match':'"'+revision+'"'}:{})},body:body?JSON.stringify(body):undefined});const v=await r.json();assert.ok(r.ok,JSON.stringify(v));return v.data;}
const analysis=code=>({captureId:randomUUID(),exerciseCode:code,algorithmVersion:'nm-motion-1',modelId:'pose_lite_v1',modelSha256:modelHash,cameraFacing:'BACK',startedAt:'2026-11-29T00:00:00Z',endedAt:'2026-11-29T00:00:10Z',activeDurationMs:10000,machineReps:1,meetsCriteriaReps:1,needsAdjustmentReps:0,unassessedReps:0,totalFrames:100,observedFrames:95,observationGaps:1,meanInferenceMs:25.5,observationIssues:{NEED_SIDE_VIEW:3,LOW_CONFIDENCE:2},repetitions:[{index:1,status:'MEETS_CRITERIA',startedOffsetMs:1000,endedOffsetMs:4000,minJointAngle:85,feedbackCodes:[]}]});
(async()=>{
 const w=await api('/workouts',{method:'POST',key:randomUUID(),body:{name:'Synthetic camera web test '+Date.now(),startedAt:'2026-11-29T00:00:00Z',recordedDurationSeconds:600,items:['squat','push_up'].map(code=>({exerciseTypeId:code,sets:[{confirmedReps:2,recordedDurationSeconds:10,analysis:analysis(code)},{confirmedReps:5}]}))}});
 const browser=await chromium.launch({channel:'msedge',headless:true});let revision=1;
 try{
 const page=await browser.newPage({viewport:{width:1024,height:1000}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>sessionStorage.setItem('nutrimate-dev-token','dev-alice-token'));
 await page.goto('http://127.0.0.1:5173/#/workouts/'+w.id);
 await page.getByRole('heading',{name:w.name,exact:true}).waitFor();
 assert.equal(await page.locator('summary').filter({hasText:'Camera: máy đếm 1 · Bạn xác nhận 2 lần'}).count(),2);
 await page.locator('details.panel summary').first().click();
 await page.getByText(/Khung chưa dùng được:.*góc máy chưa phù hợp 3/).first().waitFor();
 fs.mkdirSync('test-results',{recursive:true});await page.screenshot({path:'test-results/motion-web-detail.png',fullPage:true});
 await page.getByRole('button',{name:'Sửa buổi tập',exact:true}).click();
 const inputs=page.locator('.set-row input[type=number]');await inputs.first().fill('3');assert.equal(await inputs.nth(1).isDisabled(),true);
 await page.getByRole('button',{name:/Xem tổng kết/}).click();await page.getByRole('button',{name:'Xác nhận lưu',exact:true}).click();
 await page.getByRole('heading',{name:w.name,exact:true}).waitFor();await page.locator('summary').filter({hasText:'Camera: máy đếm 1 · Bạn xác nhận 3 lần'}).waitFor();
 const changed=await api('/workouts/'+w.id);revision=changed.revision;assert.equal(changed.items[0].sets[0].analysis.machineReps,1);assert.equal(changed.items[0].sets[0].confirmedReps,3);
 for(const width of [360,768,1280]){await page.setViewportSize({width,height:1000});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+width);}
 assert.deepEqual(errors,[]);console.log(JSON.stringify({result:'PASS',checked:['camera detail','multiple sets and exercises','editable confirmation','immutable original','responsive web'],fixture:'synthetic, not human accuracy'}));
 }finally{await browser.close();await api('/workouts/'+w.id,{method:'DELETE',key:randomUUID(),revision});}
})().catch(e=>{console.error(e);process.exitCode=1;});
