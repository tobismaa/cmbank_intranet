const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('hrms/staff/staff-sidebar.js','utf8');
function extract(name){const start=source.indexOf('    '+(name==='performanceSafeUpdate'?'async ':'')+'function '+name+'(');const end=source.indexOf('\n    function ',start+20);return source.slice(start,end);}
(async()=>{
const context={};vm.createContext(context);vm.runInContext(extract('performanceCanSelfAssess'),context);
for(const status of ['submitted','supervisor_completed','completed','approved'])assert.equal(context.performanceCanSelfAssess({status}),false);
assert.equal(context.performanceCanSelfAssess({status:'pending'}),true);
assert.equal(context.performanceCanSelfAssess({status:'draft',kpi_self_rating:[{rating:4}]}),false);
assert.equal(context.performanceCanSelfAssess({status:'pending',submitted_at:'2026-10-18'}),false);
for(const result of [{data:null,error:null},{data:{id:'a',status:'pending'},error:null},{data:null,error:{message:'column status missing'}}]){
 let calls=0;context.ensureSupabaseClient=async()=>({from:()=>({update:()=>({eq:()=>({select:()=>({single:async()=>{calls++;return result;}})})})})});
 vm.runInContext(extract('performanceSafeUpdate'),context);
 await assert.rejects(()=>context.performanceSafeUpdate('a',{status:'submitted'}));assert.equal(calls,1);
}
context.ensureSupabaseClient=async()=>({from:()=>({update:()=>({eq:()=>({select:()=>({single:async()=>({data:{id:'a',status:'submitted'},error:null})})})})})});
await context.performanceSafeUpdate('a',{status:'submitted'});
console.log('Submission state and save confirmation checks passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
