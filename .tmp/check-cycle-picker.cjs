const fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium}=require('C:/Users/USER/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright-core');
const html=fs.readFileSync('hrms/hr/hr-appraisal.html','utf8'),from=html.indexOf('        async function startNewCycle()'),to=html.indexOf('        function syncCycleStaffSelect()',from);
(async()=>{const browser=await chromium.launch({headless:true});try{
 const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>r.abort());await page.setContent(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'').replace(/<link\b[^>]*>/g,''));
 await page.addScriptTag({content:fs.readFileSync('hrms/js/appraisal-cycle-cancel.js','utf8')});await page.addScriptTag({content:fs.readFileSync('hrms/js/appraisal-submission-window.js','utf8')});
 await page.addScriptTag({content:`
 let currentOrg='org',cycleStaffRows=[],cycleExcludedStaffRows=[],selectedCycleStaffIds;
 const year=new Date().getFullYear();
 window.uiBusyButton={start(){},stop(){}};
 window.firebaseDb={collection(){return {where(){return {get:async()=>({docs:[['Q1','ended'],['Q2','ending'],['Q3','cancelled']].map(([q,status])=>({data:()=>({cycle_key:year+'-'+q,status})}))})};}};}};
 window.alert=message=>{throw Error(message);};
 function renderCycleStaffSummary(){}
 function escapeHtml(value){return String(value);}
 function quarterPeriodForYear(year,q){return {start:year+'-'+String((q-1)*3+1).padStart(2,'0')+'-01',end:new Date(Date.UTC(year,q*3,0)).toISOString().slice(0,10)}}
 function getAppraisalQuarter(row){const key=HRAppraisalCycleCancel.quarterKey(row);return key?{key}:null;}
 const supabaseClient={from(table){return {select(){return this;},eq(){return this;},in(){return this;},then(resolve){return Promise.resolve(resolve({data:table==='staff'?[{id:'s1',status:'active',supervisor_id:'boss'}]:[{cycle_key:year+'-Q4'}],error:null}));}};}};
 ${html.slice(from,to)}`});
 if(errors.length)throw Error(errors.join('\n'));
 await page.evaluate(()=>startNewCycle());
 const state=await page.evaluate(()=>{const select=document.getElementById('cycleName');return {value:select.value,options:Array.from(select.options,o=>({value:o.value,disabled:o.disabled,text:o.textContent})),readonly:document.getElementById('cycleStart').readOnly};});
 const year=new Date().getFullYear();assert.equal(state.value,year+'-Q3');assert.equal(state.options.find(o=>o.value===year+'-Q1').disabled,true);assert.match(state.options.find(o=>o.value===year+'-Q1').text,/Ended/);assert.equal(state.options.find(o=>o.value===year+'-Q2').disabled,true);assert.equal(state.readonly,true);
 await page.selectOption('#cycleYear',String(year+1));assert.equal(await page.locator('#cycleName').inputValue(),(year+1)+'-Q1');assert.equal(await page.locator('#cycleStart').inputValue(),(year+1)+'-01-01');assert.deepEqual(errors,[]);
 console.log('PASS: ended/closing quarters disabled; cancelled quarter available; selecting a new year opens an independent quarter; assessment dates fixed to selection.');
}finally{await browser.close();}})().catch(error=>{console.error(error);process.exitCode=1;});
