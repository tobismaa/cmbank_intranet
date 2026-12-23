const fs=require('fs'),assert=require('assert'),vm=require('vm');
const {chromium}=require('C:/Users/USER/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright-core');
const html=fs.readFileSync('e_voucher/dashboard.html','latin1');
const scripts=[...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map(m=>m[1]).join('\n');new vm.Script(scripts);
(async()=>{const browser=await chromium.launch({headless:true});try{const page=await browser.newPage();await page.route('**/*',r=>r.abort());await page.setContent(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'').replace(/<link\b[^>]*>/g,''));await page.addStyleTag({content:fs.readFileSync('e_voucher/operations-dashboard.css','utf8')});
await page.addScriptTag({content:"let currentUser={role:'operations'},currentView='dashboard';function parseDate(v){return new Date(v)}function formatDate(v){return '13 Oct 2026'}"+scripts.slice(scripts.indexOf('    function renderCards()'),scripts.indexOf('    function renderOperationsStats('))+scripts.slice(scripts.indexOf('    function renderDashboardOverview('),scripts.indexOf('    window.scrollToTable ='))});
await page.evaluate(()=>{document.body.classList.add('ev-overview-page','operations-home');document.getElementById('dashboardOverview').hidden=false;document.getElementById('dashboardGreeting').textContent='Welcome back, Adesuyi';document.getElementById('heroRoleDisplay').textContent='Operations';renderCards();renderDashboardOverview([{id:'EVS-2026-00001',amount:150000,status:'pending_operations',currentStep:'operations',voucherType:'cash_advance',createdAt:'2026-10-13'}])});
for(const width of [1440,1024,390]){await page.setViewportSize({width,height:900});await page.waitForTimeout(400);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Page overflows at '+width);assert.equal(await page.locator('.operations-action-card').count(),4);}
await page.setViewportSize({width:1440,height:900});await page.waitForTimeout(400);await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:'.tmp/operations-dashboard.png',fullPage:true});console.log('PASS syntax and Operations dashboard containment at 1440, 1024, and 390px');}finally{await browser.close()}})().catch(e=>{console.error(e);process.exit(1)});




