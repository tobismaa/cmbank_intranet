const fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium}=require('C:/Users/USER/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright-core');
const html=fs.readFileSync('e_voucher/dashboard.html','utf8');
const from=html.indexOf('    function debitFirstVoucher('),to=html.indexOf('    window.addCc =',from);
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage();
  await page.route('**/*',route=>route.abort());
  await page.setContent(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'').replace(/<link\b[^>]*>/g,''));
  await page.addStyleTag({content:fs.readFileSync('e_voucher/voucher-entry.css','utf8')});
  await page.addScriptTag({content:`let currentUser={role:'operations',uid:'op1'},currentVoucher=null,ccList=[],selectedFiles=[],allUsers=[{id:'f1',name:'Finance Control',role:'fincon',email:'finance@example.com'}];function escapeHtml(v){return String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}function formatMoneyValue(v){return v||'';}function renderCcTags(){}function renderFileGrid(){} ${html.slice(from,to)}`});
  for(const type of ['cash_advance','expense']){
   await page.evaluate(type=>openCreateModal(false,type),type);
   assert.equal(await page.locator('#createDebitCode').count(),1);
   assert.equal(await page.locator('#createTo').count(),0);
   assert.equal(await page.locator('#modalBody').getByText('Send to',{exact:true}).count(),0);
   assert.equal(await page.locator('#createCreditCode').inputValue(),'');
   assert.equal(await page.locator('#createCreditCode').isDisabled(),false);
   assert.equal(await page.locator('#createDebitCode').getAttribute('role'),'combobox');
   assert.equal(await page.locator('#createCreditCode').getAttribute('role'),'combobox');
   for(const width of [1440,768,390,320]){
    await page.setViewportSize({width,height:950});
    const sizes=await page.locator('#universalModal .modal-box').evaluate(el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,width:innerWidth,scroll:el.scrollWidth,client:el.clientWidth};});
    assert.ok(sizes.left>=0&&sizes.right<=width+1,JSON.stringify({type,width,...sizes}));
    assert.ok(sizes.scroll<=sizes.client+1,JSON.stringify({type,width,...sizes}));
   }
  }
  await page.evaluate(()=>openCreateModal(false,'cash_advance'));
  for(const width of [1440,390]){
   await page.setViewportSize({width,height:844});
   for(const id of ['createDebitCode','createCreditCode']){
    const visible=await page.locator('#'+id).evaluate(el=>{const r=el.getBoundingClientRect(),body=document.getElementById('modalBody').getBoundingClientRect();return r.top>=body.top&&r.bottom<=body.bottom;});
    assert.equal(visible,true,`${id} is above the fold at ${width}px`);
   }
  }
  await page.setViewportSize({width:1440,height:1000});await page.screenshot({path:'.tmp/voucher-entry-desktop.png'});
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:'.tmp/voucher-entry-mobile.png'});
  await page.evaluate(()=>{currentUser.role='initiator';openCreateModal(false,'expense');});
  assert.equal(await page.locator('#createDebitCode,#createCreditCode').count(),0);
  console.log('PASS: Operations sees both account searches for both voucher types; requester fields unchanged; responsive at 1440,768,390,320px.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
