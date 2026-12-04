import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
const base = process.env.UI_BASE_URL ?? 'http://127.0.0.1:5178';
const fixed = process.env.EXPECT_FIXED === 'true';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const context = await browser.newContext();
const page = await context.newPage();
const errors = [];
page.on('pageerror', error => errors.push(error.message));
async function api(path, method = 'GET', data) {
  const response = await context.request.fetch(base + '/api/v1' + path, { method, ...(data === undefined ? {} : {data}) });
  if (response.status() === 204) return;
  const body = await response.json();
  assert.ok(response.ok(), JSON.stringify({status:response.status(), body}));
  return body;
}
const shift = (date, n) => {const d = new Date(date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate()+n); return d.toISOString().slice(0,10);};
async function prepare(week) {
  let snapshot = await api('/weekly-plans?week='+week);
  if (!snapshot.plan) {
    const preview = await api('/weekly-plan-previews','POST',{weekStart:week});
    await api('/weekly-plans','POST',{weekStart:week,requestId:crypto.randomUUID(),sourceToken:preview.sourceToken,
      items:preview.items.map(({date,mealType,recipeVersionId,portions})=>({date,mealType,recipeVersionId,portions}))});
    snapshot = await api('/weekly-plans?week='+week);
  }
  const list = await api(`/weekly-plans/${snapshot.plan.id}/shopping-list/refresh`,'POST',{expectedPlanRevision:snapshot.plan.revision});
  return {snapshot,list};
}
const row = () => page.locator('article').filter({has:page.getByRole('heading',{name:'Trứng gà',exact:true})});
async function loaded() {await row().getByLabel('Lượng chỉnh').waitFor({state:'visible'}); await page.waitForLoadState('networkidle');}
try {
  await api('/dev/session','POST',{account:'demo1'});
  const current = await api('/weekly-plans');
  const week = current.weekStart;
  const next = shift(week,7);
  const a = await prepare(week); const b = await prepare(next);
  if(fixed) {
    await page.goto(base+`/weekly-plans/${a.snapshot.plan.id}/shopping-list`);
    await page.waitForURL('**/recipes');
    console.log('R08 old web route redirects to recipes; current documented route is /shopping?week=...');
  }
  const pending = page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/weekly-plans');
  await page.goto(base+'/shopping');
  const initial = await pending;
  console.log(`R01 default shopping weekly-plan HTTP=${initial.status()}`);
  if(fixed) assert.equal(initial.status(),200);
  await page.goto(base+'/shopping?week='+week); await loaded();
  await row().getByLabel('Lượng chỉnh').fill('1000000000000');
  const invalid = page.waitForResponse(r=>r.request().method()==='PATCH');
  await row().getByRole('button',{name:'Lưu lượng',exact:true}).click();
  assert.equal((await invalid).status(),422);
  await loaded();
  const retained = await row().getByLabel('Lượng chỉnh').inputValue();
  console.log(`R04 draft after 422=${JSON.stringify(retained)}`);
  if(fixed) assert.equal(retained,'1000000000000');
  for (const [entry,quantity] of [[a,'111'],[b,'222']]) {
    const fresh = await api(`/weekly-plans/${entry.snapshot.plan.id}/shopping-list`);
    const egg = fresh.items.find(i=>i.name==='Trứng gà');
    await api('/shopping-items/'+egg.id,'PATCH',{expectedListRevision:fresh.revision,overrideQty:quantity,status:'PENDING'});
  }
  for(const kind of ['refresh','update']) {
    await page.goto(base+'/shopping?week='+week); await loaded();
    let release, arrived;
    const gate = new Promise(resolve=>{release=resolve;});
    const ready = new Promise(resolve=>{arrived=resolve;});
    const pattern = kind==='refresh' ? '**/shopping-list/refresh' : '**/shopping-items/*';
    await page.route(pattern,async route=>{
      const response = await route.fetch(); arrived(); await gate; await route.fulfill({response});
    });
    if(kind==='refresh') await page.getByRole('button',{name:'Làm mới từ thực đơn',exact:true}).click();
    else await row().getByRole('button',{name:'Đánh dấu đã mua',exact:true}).click();
    await ready;
    await page.evaluate(nextWeek=>{history.pushState({},'', '/shopping?week='+nextWeek); dispatchEvent(new PopStateEvent('popstate'));},next);
    await loaded();
    assert.match(await row().getByLabel('Lượng chỉnh').inputValue(),/^222(?:\.0+)?$/);
    const delivered = page.waitForResponse(r=>kind==='refresh' ? r.url().endsWith('/shopping-list/refresh') : r.request().method()==='PATCH');
    release(); await delivered; await page.waitForTimeout(150); await page.waitForLoadState('networkidle');
    const value = await row().getByLabel('Lượng chỉnh').inputValue();
    console.log(`R05 ${kind} response from old week, visible new-week quantity=${value}`);
    if(fixed) assert.match(value,/^222(?:\.0+)?$/);
    await page.unroute(pattern);
  }
  if(fixed) {
    let archiveWeek = shift(week,364);
    while((await api('/weekly-plans?week='+archiveWeek)).plan) archiveWeek = shift(archiveWeek,7);
    const foods = await api('/recipe-foods?q='+encodeURIComponent('Cơm trắng'));
    const recipe = await api('/recipes','POST',{title:'Runtime archive snapshot',servings:'1',mealTypes:[],state:'ACTIVE',requestId:crypto.randomUUID(),
      ingredients:[{foodId:foods.items[0].id,amount:'100',unit:'g'}]});
    const created = await api('/weekly-plans','POST',{weekStart:archiveWeek,requestId:crypto.randomUUID(),
      items:[{date:archiveWeek,mealType:'LUNCH',recipeVersionId:recipe.published.id,portions:'1'}]});
    const listPath = `/weekly-plans/${created.plan.id}/shopping-list`;
    const list = await api(listPath+'/refresh','POST',{expectedPlanRevision:1});
    await api('/shopping-items/'+list.items[0].id,'PATCH',{expectedListRevision:list.revision,status:'PURCHASED',overrideQty:'125.123456'});
    await api('/plan-items/'+created.items[0].id+'?expectedPlanRevision=1','DELETE');
    await api(listPath+'/refresh','POST',{expectedPlanRevision:2});
    await page.goto(base+'/shopping?week='+archiveWeek);
    await page.getByLabel('Lọc danh sách').selectOption('ARCHIVED');
    await page.getByText('Trước lưu trữ: Đã mua · Lượng mua 125,123456 g',{exact:true}).waitFor();
    await page.getByText('Đóng góp từ 1 món',{exact:true}).click();
    await page.getByText('Runtime archive snapshot: 100 g',{exact:true}).waitFor();
    console.log('R03 archived UI retains PURCHASED, 6-decimal purchase quantity and recipe contribution');
  }
  assert.deepEqual(errors,[]);
  if (process.env.UI_SCREENSHOT) await page.screenshot({path:process.env.UI_SCREENSHOT,fullPage:true});
  console.log(fixed?'PASS shopping regression checks against API/MySQL (response delay only; no mock payloads)':'BASELINE observations captured');
} finally {await browser.close();}
