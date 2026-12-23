const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const dates=require('../js/appraisal-submission-window');
const backend=fs.readFileSync(path.join(__dirname,'../firebase-functions/index.js'),'utf8');
const templateSource=backend.slice(backend.indexOf('function notificationTemplate('),backend.indexOf('exports.sendNotificationEmail ='));
const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function emailContext(){const batches=[];const context=vm.createContext({PUBLIC_APP_BASE_URL:'https://app.example/',escapeHtml,resendApiKey:{value:()=> 'test-key'},resendFromEmail:{value:()=> 'hr@example.com'},HttpsError:Error,fetch:async(url,options)=>{batches.push(JSON.parse(options.body));return {ok:true};}});vm.runInContext(templateSource,context);return {context,batches};}
test('submission dates use inclusive Nigeria time and reject invalid/reversed dates',()=>{
 const window=dates.create('2099-01-10','2099-01-20');
 assert.equal(window.submission_opens_at,'2099-01-09T23:00:00.000Z');assert.equal(window.submission_closes_at,'2099-01-20T22:59:59.999Z');
 assert.throws(()=>dates.assertOpen(window,'2099-01-09T22:59:59Z'),/open on/);dates.assertOpen(window,'2099-01-20T22:59:59.999Z');assert.throws(()=>dates.assertOpen(window,'2099-01-20T23:00:00Z'),/deadline has passed/);
 dates.assertOpen({},new Date());assert.throws(()=>dates.create('2099-02-30','2099-03-03'),/valid submission dates/);assert.throws(()=>dates.create('2099-01-21','2099-01-20'),/on or after/);
 assert.equal(dates.today(new Date('2026-10-19T23:30:00Z')),'2026-10-20');
});
test('cycle email addresses the person by name and includes closing date in HTML and plain text',()=>{
 const {context}=emailContext(),mail=context.notificationTemplate('appraisal_cycle_started',{recipient_name:'John',cycle_label:'Q4 2026',submission_deadline:'3 Nov 2026',start_date:'20 Oct 2026'});
 for(const body of [mail.text,mail.html]){assert.match(body,/Dear John,/);assert.match(body,/3 Nov 2026/);assert.match(body,/11:59 pm WAT/);}
 const unsafe=context.notificationTemplate('appraisal_cycle_started',{recipient_name:'<John>',submission_deadline:'3 Nov 2026'});assert.ok(unsafe.html.includes('Dear &lt;John&gt;,'));assert.ok(!unsafe.html.includes('Dear <John>,'));
});
test('bulk mail personalizes every recipient and retains 100-email batching and deduplication',async()=>{
 const {context,batches}=emailContext();const recipients=Array.from({length:205},(_,i)=>({email:`person${i}@example.com`,name:`Name${i}`}));recipients.push(recipients[0]);
 const result=await context.sendWithResend({recipients,templateKey:'appraisal_cycle_started',payload:{submission_deadline:'3 Nov 2026'}});
 assert.equal(result.sent,205);assert.equal(batches.length,3);assert.deepEqual(batches.map(b=>b.length),[100,100,5]);
 batches.flat().forEach((mail,i)=>{assert.deepEqual(mail.to,[`person${i}@example.com`]);assert.ok(mail.text.startsWith(`Dear Name${i},`));});
 const legacy=emailContext();await legacy.context.sendWithResend({recipients:['USER@example.com','user@example.com'],templateKey:'leave_approved',payload:{}});assert.equal(legacy.batches[0].length,1);assert.deepEqual(legacy.batches[0][0].to,['user@example.com']);
});
test('cycle callable gets each active recipient name from their own record and enforces org scope',async()=>{
 const {context,batches}=emailContext();
 const staff=[{email:'john@example.com',surname:'Smith',other_names:'John Paul',status:'active',organization_id:'org'},{email:'mary@example.com',first_name:'Mary',status:'active',organization_id:'org'},{email:'inactive@example.com',status:'inactive',organization_id:'org'},{email:'foreign@example.com',status:'active',organization_id:'other'}];
 Object.assign(context, {
  exports:{}, onCall:(_,fn)=>fn,
  requireProfile:async()=>({user_type:'hr',organization_id:'org'}), requireRole(){},
  db:{ collection() { return { where(key,op,value) { return { get:async()=>({docs:staff.filter(row=>row[key]===value).map(row=>({data:()=>row}))}) }; } }; } }
 });
 vm.runInContext(backend.slice(backend.indexOf('exports.notifyAppraisalCycle ='),backend.indexOf('exports.sendStaffWelcomeEmail =')),context);
 const result=await context.exports.notifyAppraisalCycle({data:{organizationId:'other',cycleLabel:'Q4 2026',submissionStart:'2099-01-10',submissionDeadline:'2099-01-20'}});
 assert.equal(result.sent,2);assert.match(batches[0][0].text,/Dear John,/);assert.match(batches[0][1].text,/Dear Mary,/);assert.match(batches[0][0].text,/20 Jan 2099/);
 const count=batches.length;await assert.rejects(context.exports.notifyAppraisalCycle({data:{submissionStart:'2099-01-21',submissionDeadline:'2099-01-20'}}));assert.equal(batches.length,count);
});
test('opening a cycle saves the timeline on every appraisal and passes it to notification delivery',async()=>{
 const html=fs.readFileSync(path.join(__dirname,'../hr/hr-appraisal.html'),'utf8');
 const fields={startCycleSubmitBtn:{setAttribute(){},removeAttribute(){}},cycleStaff:{options:[{selected:true,value:'s1'},{selected:true,value:'s2'}]},cycleName:{options:[{textContent:'Q1 2099',value:'2099-Q1',disabled:false}],selectedIndex:0},cycleStart:{value:'2099-01-01'},cycleEnd:{value:'2099-03-31'},cycleSubmissionStart:{value:'2099-01-10'},cycleSubmissionDeadline:{value:'2099-01-20'},cycleModal:{style:{}}};
 let submit,saved,delivery;
 fields.cycleForm={addEventListener:(_,fn)=>{submit=fn;}};
 const context=vm.createContext({document:{getElementById:id=>fields[id]},cycleStaffRows:[{id:'s1'},{id:'s2'}],syncCycleStaffSelect(){},currentOrg:'org',getAppraisalQuarter:()=>({key:'2099-Q1'}),alert:message=>{throw Error(message);},showNotification(){},loadAppraisals:async()=>{},loadStats:async()=>{},console,window:{HRSubmissionWindow:dates,firebaseDb:{collection:()=>({doc:()=>({get:async()=>({data:()=>null})})})},HRAppraisalCycleCancel:{startBlockReason:require('../js/appraisal-cycle-cancel').startBlockReason,cancellationId:()=> 'cycle',createCycle:async options=>{saved=options.rows;}},HRNotify:{getAppLink:()=> 'https://app.example/',sendBulk:async()=>{}}},supabaseClient:{from:()=>({select(){return this;},eq(){return this;},then:resolve=>resolve({data:[{email:'john@example.com'}]})}),functions:{invoke:async(name,{body})=>{delivery=body;return {data:{ok:true,sent:2}};}}}});
 const start=html.indexOf("        document.getElementById('cycleForm').addEventListener('submit'");const end=html.indexOf("        document.getElementById('searchStaff').addEventListener",start);vm.runInContext(html.slice(start,end),context);
 await submit({preventDefault(){}});assert.equal(saved.length,2);for(const row of saved){assert.equal(row.submission_deadline,'2099-01-20');assert.equal(row.period_end,'2099-03-31');assert.equal(row.submission_closes_at,'2099-01-20T22:59:59.999Z');}assert.equal(delivery.submissionDeadline,'2099-01-20');assert.equal(delivery.submissionStart,'2099-01-10');
});
