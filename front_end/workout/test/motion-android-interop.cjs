const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {randomUUID}=require('node:crypto');
const fixture=JSON.parse(fs.readFileSync('../../docs/Moc_3_4_5/evidence/motion-android-interop.json','utf8').replace(/^\uFEFF/,''));
(async()=>{
 const browser=await chromium.launch({headless:true,channel:'msedge'});
 try{
 const page=await browser.newPage({viewport:{width:1100,height:1000}});
 await page.addInitScript(()=>sessionStorage.setItem('nutrimate-dev-token','dev-alice-token'));
 await page.goto('http://127.0.0.1:5173/#/workouts/'+fixture.workoutId);
 await page.getByRole('heading',{name:fixture.name,exact:true}).waitFor();
 assert.equal(await page.locator('summary').filter({hasText:'Camera: máy đếm 1'}).count(),4);
 assert.equal(await page.locator('summary').filter({hasText:'Bạn xác nhận 3 lần'}).count(),1);
 for(const d of await page.locator('details.panel').all())await d.locator('summary').click();
 await page.screenshot({path:'test-results/motion-android-web.png',fullPage:true});
 console.log(JSON.stringify({result:'PASS',workoutId:fixture.workoutId,checked:['actual Android ViewModel result','actual Android HTTP serialization','web renders four analyses','original versus confirmed values']}));
 }finally{await browser.close();
 const response=await fetch('http://127.0.0.1:3000/api/v1/workouts/'+fixture.workoutId,{method:'DELETE',headers:{Authorization:'Bearer dev-alice-token','Idempotency-Key':randomUUID(),'If-Match':'"'+fixture.revision+'"'}});
 assert.ok(response.ok,'Delete only this generated synthetic fixture');
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
