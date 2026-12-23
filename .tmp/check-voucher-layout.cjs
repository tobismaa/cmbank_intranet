const fs = require('fs');
const assert = require('assert');
const { chromium } = require('C:/Users/USER/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright-core');
const html = fs.readFileSync('e_voucher/dashboard.html', 'utf8');
const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map(m=>m[1]).join('\n');
new (require('vm').Script)(scripts);
const stats = scripts.slice(scripts.indexOf('    function summarizeRequesterVouchers('), scripts.indexOf('    window.scrollToTable ='));
const render = scripts.slice(scripts.indexOf('    function renderCards()'), scripts.indexOf('    function summarizeRequesterVouchers('));
(async()=>{
 const browser=await chromium.launch({headless:true});
 const page=await browser.newPage();
 await page.route('**/*',route=>route.abort());
 await page.setContent(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'').replace(/<link\b[^>]*>/g,''));
 await page.addScriptTag({content:`let currentView='dashboard'; let currentUser={role:'initiator',uid:'test'}; ${stats} ${render}`});
 await page.evaluate(()=>{
   renderCards();
   const records=[...Array(60)].map(()=>({status:'pending_operations'}));
   records.push({status:'completed'},{status:'settled'},{status:'sent_back'}, {status:'pending_settlement',voucherType:'cash_advance',settlementStatus:'pending'});
   const summary=summarizeRequesterVouchers(records);
   if(JSON.stringify(summary)!==JSON.stringify({total:64,inProgress:61,settlement:1,completed:2})) throw Error(JSON.stringify(summary));
   if(summarizeRequesterVouchers([]).total!==0)throw Error('Empty counts failed');
   renderRequesterStats(summary);
   document.getElementById('tableBody').innerHTML='<tr><td>'+ 'Long requester name '.repeat(10)+'</td><td>Requester</td><td>NGN 1,200,000.00</td><td>cash_advance</td><td>Pending settlement</td><td>06 Oct 2026</td><td><button>View & Act</button></td></tr>';
 });
 for(const width of [1440,1024,768,390,320]){
   await page.setViewportSize({width,height:900});
   await page.emulateMedia({reducedMotion:'reduce'});
   const layout=await page.evaluate(()=>{
     const main=document.querySelector('.main-content').getBoundingClientRect();
     const content=document.querySelector('.dashboard-content').getBoundingClientRect();
     const table=document.getElementById('activeTabContent').getBoundingClientRect();
     return {pageWidth:document.documentElement.scrollWidth,viewport:innerWidth,mainRight:main.right,contentLeft:content.left,contentRight:content.right,tableRight:table.right,cards:document.querySelectorAll('.stat-card').length};
   });
   assert(layout.pageWidth<=width,JSON.stringify({width,...layout}));
   assert(layout.contentRight<=width && layout.tableRight<=layout.contentRight+1,JSON.stringify(layout));
   assert.equal(layout.cards,4);
   console.log(`PASS ${width}px: content contained; four stat cards rendered`);
 }
 await page.evaluate(()=>{renderRequesterStats(null,true)});
 assert.equal(await page.getByText('Unable to load statistics').count(),4);
 for (const view of ['myvouchers','settlement']) {
   await page.evaluate(view=>{
     currentView=view;
     document.body.classList.add('ev-list-page');
     document.getElementById('voucherPageIntro').hidden=false;
     document.getElementById('voucherPageHeading').textContent=view==='settlement'?'Pending Settlement':'My Vouchers';
     document.getElementById('settlementTip').hidden=view!=='settlement';
     document.getElementById('voucherPageCreate').hidden=view==='settlement';
     renderRequesterStats({total:64,inProgress:61,settlement:1,completed:2,outstandingAmount:1250000,settledAdvances:2});
   },view);
   for(const width of [1440,768,390,320]){
     await page.setViewportSize({width,height:900});
     const result=await page.evaluate(()=>({width:document.documentElement.scrollWidth,cards:document.querySelectorAll('#voucherPageStats .stat-card').length,top:document.getElementById('voucherPageIntro').getBoundingClientRect().bottom,table:document.getElementById('voucherListSection').getBoundingClientRect().top}));
     assert(result.width<=width,JSON.stringify({view,width,...result}));
     assert.equal(result.cards,view==='settlement'?3:4);
     assert(result.top<=result.table);
   }
   if(view==='settlement') assert((await page.locator('#voucherPageStats').innerText()).includes('1,250,000'));
   console.log(`PASS ${view}: summary cards above table and contained at desktop/mobile widths`);
 }
 await page.addScriptTag({content:`function parseDate(v){return new Date(v)} function formatDate(v){return new Date(v).toLocaleDateString()} let ccList=[],selectedFiles=[],allUsers=[],currentVoucher=null; function renderCcTags(){} function renderFileGrid(){} ${scripts.slice(scripts.indexOf('    window.openCreateModal ='),scripts.indexOf('    window.addCc ='))}`});
 await page.evaluate(()=>{
   currentView='dashboard'; document.body.classList.remove('ev-list-page'); document.body.classList.add('ev-overview-page');
   document.getElementById('voucherPageIntro').hidden=true; document.getElementById('dashboardOverview').hidden=false;
   renderDashboardOverview([{id:'sample123',status:'pending_operations',currentStep:'operations',amount:25000,createdAt:'2026-10-06'}]);
 });
 for(const width of [1440,768,390,320]){
   await page.setViewportSize({width,height:900});
   assert.equal(await page.locator('#voucherListSection').isVisible(),false);
   assert(await page.locator('#dashboardOverview').isVisible());
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 }
 await page.evaluate(()=>renderDashboardOverview([]));
 assert(await page.getByText('Create your first voucher').isVisible());
 await page.evaluate(()=>openCreateModal());
 for(const width of [1440,768,390,320]){
   await page.setViewportSize({width,height:700});
   const box=await page.locator('#universalModal .modal-box').boundingBox();
   assert(box.width<=660 && box.x>=0 && box.x+box.width<=width);
   assert(box.height<=631);
   assert(await page.locator('#createAmount').isVisible());
   assert(await page.getByRole('button',{name:'Submit Voucher',exact:true}).isVisible());
 }
 console.log('PASS dashboard has no table, populated and empty overview, compact create form across viewport sizes');
 await browser.close();
 console.log('PASS JavaScript syntax, counts beyond 50 rows, empty data, and failed-statistics state');
})().catch(e=>{console.error(e);process.exitCode=1});
