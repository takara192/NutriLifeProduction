const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const fs=require('node:fs');
(async()=>{
 const {openTestStore}=await import('../../../backend/workout/test/mysql-fixture.js');const {createApp}=await import('../../../backend/workout/src/app.js');
 const store=await openTestStore();const app=createApp({store,cursorSecret:'isolated-smoke',resolveUser:req=>req.get('Authorization')==='Bearer dev-alice-token'?{id:'alice'}:req.get('Authorization')==='Bearer dev-bob-token'?{id:'bob'}:null,approvedHealthOrigins:{'org.nutrimate.fixture':{storageAllowed:true,reportsAllowed:true,policyRef:'synthetic-smoke-fixture'}}});
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const origin='http://127.0.0.1:'+server.address().port;
 async function api(path,{method='GET',body,key,revision}={}){const r=await fetch(origin+'/api/v1'+path,{method,headers:{Authorization:'Bearer dev-alice-token',...(body?{'Content-Type':'application/json'}:{}),...(key?{'Idempotency-Key':key}:{}),...(revision?{'If-Match':'"'+revision+'"'}:{})},body:body?JSON.stringify(body):undefined});const result=await r.json();assert.ok(r.ok,JSON.stringify(result));return result.data;}
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const scopeId=randomUUID();await api('/health-connect/connection',{method:'PUT',body:{scopeId,permissionStatus:'GRANTED'}});
  const source={recordId:randomUUID(),origin:'org.nutrimate.fixture',sourceModifiedAt:'2026-11-29T00:00:00Z',name:'Synthetic HC primary',exerciseCode:'walking',startedAt:'2020-01-06T00:00:00Z',endedAt:'2020-01-06T00:20:00Z'};
  await api('/health-connect/imports',{method:'POST',body:{scopeId,sourceUseConfirmed:true,records:[source,{...source,recordId:randomUUID(),name:'Synthetic HC duplicate'}]}});
  await api('/workouts',{method:'POST',key:randomUUID(),body:{name:'Synthetic internal report',startedAt:'2020-01-07T00:00:00Z',recordedDurationSeconds:600,items:[{exerciseTypeId:'walking',continuousDurationSeconds:600,sets:[]}]}});
  const context=await browser.newContext({viewport:{width:1100,height:1000}});await context.route('**/api/v1/**',async route=>{const u=new URL(route.request().url());const response=await route.fetch({url:origin+u.pathname+u.search});await route.fulfill({response});});
  const page=await context.newPage();page.on('dialog',d=>d.accept());const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.addInitScript(()=>sessionStorage.setItem('nutrimate-dev-token','dev-alice-token'));
  await page.goto('http://127.0.0.1:5173/#/health');await page.getByRole('heading',{name:'Buổi từ Health Connect',exact:true}).waitFor();assert.equal(await page.locator('details.panel summary').count(),2);
  await page.locator('details.panel').filter({hasText:'Synthetic HC duplicate'}).locator('summary').click();await page.locator('details.panel').filter({hasText:'Synthetic HC duplicate'}).getByRole('button',{name:'Tính riêng bản này',exact:true}).click();await page.getByRole('status').waitFor();
  assert.equal((await api('/reports/workouts/combined?weekStart=2020-01-06')).workoutCount,3);
  const duplicate=page.locator('details.panel').filter({hasText:'Synthetic HC duplicate'});if(!await duplicate.getByRole('button',{name:'Loại khỏi báo cáo',exact:true}).isVisible())await duplicate.locator('summary').click();await duplicate.getByRole('button',{name:'Loại khỏi báo cáo',exact:true}).click();await page.getByText('Đã loại khỏi báo cáo.',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Tiến độ tuần',exact:true}).click();await page.getByLabel('Chọn ngày trong tuần').fill('2020-01-06');await page.getByRole('heading',{name:'2 buổi · mọi nguồn đủ điều kiện',exact:true}).waitFor();
  await page.getByLabel('Nguồn báo cáo').selectOption('HEALTH_CONNECT');await page.getByRole('heading',{name:'1 buổi · Health Connect',exact:true}).waitFor();await page.getByRole('button',{name:'Xem buổi nguồn',exact:true}).click();await page.getByRole('heading',{name:'Buổi từ Health Connect',exact:true}).waitFor();
  fs.mkdirSync('test-results',{recursive:true});await page.screenshot({path:'test-results/nine-health-web.png',fullPage:true});
  await page.getByRole('button',{name:'Ghi buổi đã tập',exact:true}).click();await page.getByLabel('Tên buổi · không bắt buộc').fill('Web timer smoke');await page.getByRole('button',{name:'+ Thêm bài tập',exact:true}).click();await page.getByRole('button',{name:/^Đi bộ/}).click();
  await page.getByRole('button',{name:'Bắt đầu / Tiếp tục đồng hồ',exact:true}).click();await page.getByText(/Đồng hồ: 1 giây/).waitFor();await page.getByRole('button',{name:'Tạm dừng đồng hồ',exact:true}).click();
  await page.reload();await page.getByRole('button',{name:'Khôi phục nội dung',exact:true}).click();await page.getByRole('button',{name:'Kết thúc đồng hồ',exact:true}).click();await page.getByLabel('Số giây xác nhận đồng hồ',{exact:true}).fill('3');await page.getByRole('button',{name:'Dùng thời gian này',exact:true}).click();await page.getByRole('button',{name:'Xem tổng kết →',exact:true}).click();await page.getByRole('button',{name:'Xác nhận lưu',exact:true}).click();await page.waitForURL(/#\/workouts\//);
  const id=locationSafeId(page.url());const saved=await api('/workouts/'+id);assert.ok(saved.items[0].timer.activeDurationMs>=1000);assert.equal(saved.items[0].continuousDurationSeconds,3);
  await page.getByRole('button',{name:'Sửa buổi tập',exact:true}).click();await page.getByLabel('Thời lượng hoạt động (giây)',{exact:true}).fill('4');await page.getByRole('button',{name:'Xem tổng kết →',exact:true}).click();await page.getByRole('button',{name:'Xác nhận lưu',exact:true}).click();await page.getByRole('heading',{name:'Web timer smoke',exact:true}).waitFor();assert.equal((await api('/workouts/'+id)).items[0].timer.activeDurationMs,saved.items[0].timer.activeDurationMs);
  await page.getByRole('button',{name:'Health Connect',exact:true}).click();for(const width of [360,768,1280]){await page.setViewportSize({width,height:1000});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow at '+width);}
  assert.deepEqual(errors,[]);console.log(JSON.stringify({result:'PASS',fixture:'isolated in-memory API; synthetic HC data, no real provider',checked:['source copy UI','duplicate decision','combined report source filter and drilldown','timer pause/recovery/confirmation','immutable timer after edit','responsive layout']}));
 }finally{await browser.close();await new Promise(r=>server.close(r));await store.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
function locationSafeId(url){return decodeURIComponent(new URL(url).hash.split('/').at(-1));}
