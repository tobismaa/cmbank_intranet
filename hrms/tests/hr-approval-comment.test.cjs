const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
test('HR pages and approval dialog parse',()=>{
 for(const name of ['hr/hr-approvals.html','hr/hr-appraisal.html'])for(const script of read(name).matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g))new vm.Script(script[1]);
 new vm.Script(read('js/hr-appraisal-approval.js'));
});
test('approval saves the entered HR comment and cancellation writes nothing',async()=>{
 const source=read('hr/hr-approvals.html');
 const fn=source.slice(source.indexOf('        async function reviewAppraisal('),source.indexOf('        async function handleApprovalAction('));
 let saved=null;
 const context=vm.createContext({window:{requestHrApprovalComment:async()=> 'Strong performance; approved.'},currentHrStaff:{id:'hr1'},loadPerformanceConfig:async()=>{},getQuarterFromDateValue:()=>({key:'Q1'}),loadStaffKpisForAppraisal:async()=>[],loadStaffTrainingsForAppraisal:async()=>[],averageScoreFromRows:()=>4,getComponentScores:()=>({}),calculateTrainingScore:()=>0,calculateAppraisalScore:()=>80,showPageAlert:()=>{},supabaseClient:{from:()=>({update(payload){saved=payload;return {eq(){return this;},select:async()=>({data:[{id:'a1'}]})};}})}});
 vm.runInContext(fn,context);
 const row={raw:{id:'a1',staff_id:'s1'}};
 assert.equal(await context.reviewAppraisal(row,true),true);
 assert.equal(saved.hr_comments,'Strong performance; approved.');assert.equal(saved.status,'completed');
 saved=null;context.window.requestHrApprovalComment=async()=>null;
 assert.equal(await context.reviewAppraisal(row,true),false);assert.equal(saved,null);
});
