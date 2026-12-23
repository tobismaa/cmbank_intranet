const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {chromium}=require('C:/Users/USER/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright-core');
const backend=fs.readFileSync('hrms/firebase-functions/index.js','utf8');
const ctx=vm.createContext({PUBLIC_APP_BASE_URL:'https://app.cmbankrsa.com/',escapeHtml:value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))});
vm.runInContext(backend.slice(backend.indexOf('function notificationTemplate('),backend.indexOf('async function sendWithResend(')),ctx);
const mail=ctx.notificationTemplate('appraisal_cycle_started',{recipient_name:'John',cycle_label:'Q4 2026',start_date:'20 Oct 2026',submission_deadline:'3 Nov 2026'});
fs.writeFileSync('.tmp/appraisal-cycle-email-preview.html',mail.html);
(async()=>{const browser=await chromium.launch({headless:true});try{
 const page=await browser.newPage();await page.route('**/*',r=>r.abort());await page.setContent(mail.html);assert.equal(await page.getByText('Dear John,',{exact:true}).count(),1);assert.ok((await page.locator('body').innerText()).includes('3 Nov 2026'));await page.setViewportSize({width:850,height:1150});await page.screenshot({path:'.tmp/appraisal-cycle-email-preview.png'});
 const html=fs.readFileSync('hrms/hr/hr-appraisal.html','utf8');await page.setContent(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'').replace(/<link\b[^>]*>/g,''));await page.evaluate(()=>{document.getElementById('cycleModal').style.display='block';});
 for(const width of [1280,390]){await page.setViewportSize({width,height:900});for(const id of ['cycleSubmissionStart','cycleSubmissionDeadline']){await page.locator('#'+id).fill(id.endsWith('Start')?'2026-10-20':'2026-11-03');assert.equal(await page.locator('#'+id).isVisible(),true);const r=await page.locator('#'+id).evaluate(el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right};});assert.ok(r.left>=0&&r.right<=width+1,JSON.stringify({width,id,...r}));}}
 console.log('PASS: personalized deadline email preview and submission date controls on desktop/mobile.');
}finally{await browser.close();}})().catch(error=>{console.error(error);process.exitCode=1;});
