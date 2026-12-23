const fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium}=require('C:/Users/USER/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright-core');
const html=fs.readFileSync('e_voucher/dashboard.html','utf8');
const cut=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)));
(async()=>{const browser=await chromium.launch({headless:true});try{
 const page=await browser.newPage();await page.route('**/*',r=>r.abort());await page.setContent(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'').replace(/<link\b[^>]*>/g,''));await page.addStyleTag({content:fs.readFileSync('e_voucher/voucher-entry.css','utf8')});
 await page.addScriptTag({content:`let currentGlModalSource='inline',currentVoucher={voucherType:'cash_advance'};${cut('    function debitFirstVoucher(','    function selectedGlAccount(')}${cut('    window.openGlEntryModal =','    window.closeGlEntryModal =')}`});
 for(const type of ['cash_advance','expense']){
  await page.evaluate(type=>{currentVoucher={voucherType:type};openGlEntryModal();},type);
  assert.equal(await page.locator('#operationsEntryTitle').textContent(),'Raise debit entry');assert.equal(await page.locator('#glModalCreditCode').inputValue(),'');assert.equal(await page.locator('#glModalCreditCode').isDisabled(),true);
  for(const width of [1440,768,390,320]){await page.setViewportSize({width,height:900});const r=await page.locator('#glEntryModal .modal-box').evaluate(el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,scroll:el.scrollWidth,client:el.clientWidth};});assert.ok(r.left>=0&&r.right<=width+1,JSON.stringify(r));assert.ok(r.scroll<=r.client+1,JSON.stringify(r));}
 }
 await page.setViewportSize({width:1440,height:950});await page.screenshot({path:'.tmp/operations-received-entry-desktop.png'});await page.setViewportSize({width:390,height:844});await page.screenshot({path:'.tmp/operations-received-entry-mobile.png'});
 console.log('PASS: received Cash Advance and Direct Expense allocation is debit-only; desktop/mobile modal fits at 1440,768,390,320px.');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
