const fs=require('fs'),path=require('path'),assert=require('assert');const {chromium}=require('C:/Users/USER/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright-core');
const approvals=fs.readFileSync('hrms/staff/staff-approvals.js','utf8');
const styleStart=approvals.indexOf('function ensureReviewStyles()');
const reviewStyles=approvals.slice(styleStart,approvals.indexOf('\nfunction ',styleStart+20));
const sidebar=fs.readFileSync('hrms/staff/staff-sidebar.js','utf8');
function extract(name){let a=sidebar.indexOf('    function '+name+'(');let b=sidebar.indexOf('\n    function ',a+10),c=sidebar.indexOf('\n    async function ',a+10);return sidebar.slice(a,Math.min(...[b,c].filter(x=>x>0)));}
(async()=>{const browser=await chromium.launch({headless:true});const page=await browser.newPage();await page.route('**/*',route=>{const url=new URL(route.request().url());const file=path.join(process.cwd(),decodeURIComponent(url.pathname));if(!fs.existsSync(file)||!fs.statSync(file).isFile())return route.abort();let body=fs.readFileSync(file);if(file.endsWith('.html'))body=body.toString().replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'');if(file.endsWith('.js'))return route.abort();return route.fulfill({body,contentType:file.endsWith('.html')?'text/html':file.endsWith('.css')?'text/css':file.endsWith('.svg')?'image/svg+xml':undefined});});
for(const width of [320,375,430,768]){
 await page.setViewportSize({width,height:812});await page.goto('http://local/hrms/staff/staff-dashboard.html');await page.addStyleTag({content:'*,*::before,*::after{animation:none!important;transition:none!important}'});
 await page.addScriptTag({content:'function bindSimpleModalClose(){};function bindLeaveApplyForm(){};'+['ensurePerformanceOverviewModal','ensureLeaveApplyModal','ensureSupervisorReviewModal','ensureProfileModal','ensurePayslipOverviewModal','ensurePayslipDetailModal','ensurePerformanceDetailModal','ensureLeaveOverviewModal','ensureSupervisorApprovalsModal'].map(extract).join('\n')});
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Dashboard overflows '+width);
 const cards=await page.locator('.quick-actions-row > a').evaluateAll(es=>es.map(e=>e.getBoundingClientRect().width));assert(cards.every(w=>w>120),'Actions squeezed '+width);
 if(width===375)await page.screenshot({path:'.tmp/staff-mobile-after.png',fullPage:true});
 await page.addScriptTag({content:reviewStyles+';ensureReviewStyles();'});
 for(const [fn,id] of [['ensurePerformanceOverviewModal','performanceOverviewModal'],['ensureLeaveApplyModal','leaveApplyModal'],['ensureSupervisorReviewModal','reviewModal'],['ensureProfileModal','profileModal'],['ensurePayslipOverviewModal','payslipOverviewModal'],['ensurePayslipDetailModal','payslipDetailModal'],['ensurePerformanceDetailModal','performanceDetailModal'],['ensureLeaveOverviewModal','leaveOverviewModal'],['ensureSupervisorApprovalsModal','supervisorApprovalsModal']]) {
  await page.evaluate(({fn,id})=>{window[fn]();let m=document.getElementById(id);m.style.display='flex';m.classList.add('is-open');if(id==='reviewModal'){m.querySelector('#supervisorReviewLayout').innerHTML='<div class="persp-layout"><nav class="persp-nav"><button class="persp-nav-item">Core function</button><button class="persp-nav-item">Customer service</button></nav><div class="persp-content"><div class="persp-pane active"><section class="review-param"><div class="rp-body"><p>Self assessment: Good - 2</p><div><select><option>Very Good - 3</option></select><textarea>Supervisor comments</textarea></div></div></section></div></div></div>';}}, {fn,id});
  const result=await page.evaluate(id=>{let m=document.getElementById(id),c=m.querySelector('.modal-content'),r=c.getBoundingClientRect();return {left:r.left,right:r.right,height:r.height,view:innerHeight,overflow:c.scrollWidth>c.clientWidth+1,fields:[...m.querySelectorAll('input,select,textarea')].filter(e=>e.getBoundingClientRect().width).every(e=>e.getBoundingClientRect().right<=innerWidth)};},id);
  assert(result.left>=0&&result.right<=width+1&&result.height<=result.view&&result.fields,JSON.stringify({width,id,...result}));
  if(width===375&&id==='leaveApplyModal')await page.screenshot({path:'.tmp/staff-leave-mobile.png'});
  await page.evaluate(id=>{let m=document.getElementById(id);m.style.display='none';m.classList.remove('is-open');},id);
 }
 console.log(width+'px: dashboard and nine modal layouts fit.');
}await browser.close();})();
