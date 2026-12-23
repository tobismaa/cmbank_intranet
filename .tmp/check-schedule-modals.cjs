const fs=require('fs'),assert=require('assert');
const {chromium}=require('C:/Users/USER/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright-core');
const html=fs.readFileSync('e_voucher/dashboard.html','utf8');
const code=html.slice(html.indexOf('    let schedEntries ='),html.indexOf('    window.loadScheduleList ='));
(async()=>{
const browser=await chromium.launch({headless:true});const page=await browser.newPage();await page.route('**/*',r=>r.abort());
await page.setContent(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'').replace(/<link\b[^>]*>/g,''));
await page.addScriptTag({content:`let currentUser={role:'operations',name:'Test',uid:'test'};function escapeHtml(v){return String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;')} function filterGL(){} function showLoading(){} function hideLoading(){} function loadScheduleList(){} let uploaded=0,saved=null;async function processGitHubUploads(files){uploaded+=files.length;return files.map(f=>({name:f.file.name,url:'test'}))}const firebase={firestore:{FieldValue:{arrayUnion:v=>[v],serverTimestamp:()=>123}}};const db={collection:()=>({add:async data=>{saved=data},doc:()=>({update:async data=>{saved=data}})})};${code}`});
page.on('dialog',d=>d.accept());
await page.evaluate(()=>openScheduleComposer());
await page.locator('#schedTitle').fill('October Schedule');await page.evaluate(()=>addSchedEntry());
assert(await page.locator('#scheduleEntryDialog').isVisible());
await page.evaluate(()=>saveScheduleEntry());assert.equal(await page.evaluate(()=>schedEntries.length),0);
await page.locator('#sDate0').fill('2026-10-06');await page.locator('#sNarr0').fill('Office supplies');await page.locator('#sAmt0').fill('1200');
await page.evaluate(()=>{for(const [id,val] of Object.entries({sDrCode0:'100',sDrName0:'Expense',sCrCode0:'200',sCrName0:'Bank'}))document.getElementById(id).value=val});
await page.locator('#sFile0').setInputFiles({name:'receipt.pdf',mimeType:'application/pdf',buffer:Buffer.from('sample')});
await page.evaluate(()=>saveScheduleEntry());assert.equal(await page.evaluate(()=>schedEntries.length),1);assert.equal(await page.locator('#schedTitle').inputValue(),'October Schedule');
await page.evaluate(()=>editSchedEntry(0));await page.locator('#sAmt0').fill('999');await page.evaluate(()=>closeScheduleEntry());assert.equal(await page.evaluate(()=>schedEntries[0].amount),'1200');
await page.waitForTimeout(100);await page.evaluate(()=>addSchedEntry());await page.waitForTimeout(100);await page.keyboard.press('Escape');await page.waitForTimeout(100);assert.equal(await page.evaluate(()=>schedEntries.length),1);
assert(await page.locator('#scheduleComposer').isVisible());
for(const width of [1440,390,320]){await page.setViewportSize({width,height:800});const r=await page.locator('#scheduleComposer').boundingBox();assert(r.x>=0&&r.x+r.width<=width);}
await page.evaluate(()=>submitSchedule());assert.equal(await page.evaluate(()=>saved.totalAmount),1200);assert.equal(await page.evaluate(()=>saved.entries[0].attachments.length),1);assert.equal(await page.evaluate(()=>uploaded),1);assert.equal(await page.evaluate(()=>schedEntries.length),0);assert.equal(await page.evaluate(()=>scheduleSubmitting),false);assert.equal(await page.locator('#scheduleComposer').isVisible(),false);
console.log('PASS nested dialogs, validation, draft cancellation, documents, title preservation, mobile sizing and mocked schedule submission.');await browser.close();
})().catch(e=>{console.error(e);process.exitCode=1});
